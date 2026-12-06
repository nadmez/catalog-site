import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createSampleCatalog } from "../src/data/sample-catalog.js";
import {
  addAttribute,
  addCategory,
  addProduct,
  isUninitializedCatalogText,
  removeAttribute,
  removeCategory,
  removeProduct,
  replaceSiteSettings,
  updateAttribute,
  updateCategory,
  updateProduct,
  validateAndNormalizeCatalog,
  createEmptyCatalog,
} from "../src/data/catalog-validation.js";
import { toKebabSlug } from "../src/utils/slugify.js";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const NORMALIZED_IMAGE_MIMES = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
};

export function resolveImageFormat(mime, originalName = "") {
  const normalizedMime =
    NORMALIZED_IMAGE_MIMES[
      String(mime || "")
        .split(";")[0]
        .trim()
        .toLowerCase()
    ];
  if (!normalizedMime) return null;
  if (normalizedMime === "image/webp") {
    return { mime: "image/webp", extension: ".webp" };
  }
  if (normalizedMime === "image/png") {
    return { mime: "image/png", extension: ".png" };
  }
  const isJpegExt = /\.jpeg$/i.test(String(originalName || "").trim());
  return {
    mime: "image/jpeg",
    extension: isJpegExt ? ".jpeg" : ".jpg",
  };
}

let writeQueue = Promise.resolve();

export function withCatalogLock(task) {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function atomicWriteCatalog(catalogPath, catalog) {
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  const temporaryPath = `${catalogPath}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(catalog, null, 2)}\n`);
  fs.renameSync(temporaryPath, catalogPath);
}

export function readCatalog(catalogPath) {
  return JSON.parse(fs.readFileSync(catalogPath, "utf8"));
}

export function ensureCatalogFile(catalogPath) {
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  if (!fs.existsSync(catalogPath) || fs.statSync(catalogPath).size === 0) {
    atomicWriteCatalog(catalogPath, createSampleCatalog());
    return;
  }
  if (fs.statSync(catalogPath).size < 4096) {
    const raw = fs.readFileSync(catalogPath, "utf8");
    if (isUninitializedCatalogText(raw)) {
      atomicWriteCatalog(catalogPath, createSampleCatalog());
    }
  }
}

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function mutateCatalog(catalogPath, mutator) {
  return withCatalogLock(() => {
    ensureCatalogFile(catalogPath);
    const current = readCatalog(catalogPath);
    const result = mutator(current);
    if (!result?.ok) {
      throw httpError(result?.errors?.[0] || "Katalog kaydedilemedi", 400);
    }
    result.catalog.version = new Date().toISOString();
    atomicWriteCatalog(catalogPath, result.catalog);
    return result.catalog;
  });
}

export function saveCatalog(catalogPath, catalog) {
  return mutateCatalog(catalogPath, () => validateAndNormalizeCatalog(catalog));
}

export function resetCatalog(catalogPath, mode) {
  return withCatalogLock(() => {
    const next =
      mode === "sample" ? createSampleCatalog() : createEmptyCatalog();
    next.version = new Date().toISOString();
    atomicWriteCatalog(catalogPath, next);
    return next;
  });
}

export const catalogMutations = {
  addCategory,
  updateCategory,
  removeCategory,
  addAttribute,
  updateAttribute,
  removeAttribute,
  addProduct,
  updateProduct,
  removeProduct,
  replaceSiteSettings,
};

export function saveUploadedImage({
  assetsDir,
  productSlug,
  originalName,
  mime,
  buffer,
}) {
  const format = resolveImageFormat(mime, originalName);
  if (!format) {
    throw httpError("Desteklenmeyen dosya türü.");
  }
  if (!buffer || buffer.length === 0) {
    throw httpError("Dosya boş.");
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw httpError("Dosya 10 MB sınırını aşıyor.");
  }
  const slug = toKebabSlug(productSlug);
  if (!slug) {
    throw httpError("Geçersiz ürün klasörü.");
  }
  const directory = path.join(assetsDir, slug);
  fs.mkdirSync(directory, { recursive: true });
  const rawBase =
    String(originalName || "")
      .split(/[\\/]/)
      .pop() || "";
  const stem = toKebabSlug(path.posix.parse(rawBase).name) || "gorsel";
  let filename = "";
  do {
    const suffix = crypto.randomBytes(4).toString("hex");
    filename = `${stem}-${suffix}${format.extension}`;
  } while (fs.existsSync(path.join(directory, filename)));
  fs.writeFileSync(path.join(directory, filename), buffer);
  return `${slug}/${filename}`;
}

export function removeProductAssetDir(assetsDir, productSlug) {
  const slug = toKebabSlug(productSlug);
  if (!slug) return;
  const directory = path.join(assetsDir, slug);
  const root = path.resolve(assetsDir);
  const target = path.resolve(directory);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return;
  fs.rmSync(target, { recursive: true, force: true });
}
