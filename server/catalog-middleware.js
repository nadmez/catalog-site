import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import {
  ADMIN_COOKIE_NAME,
  clearSessionCookie,
  createSessionToken,
  getAdminPassword,
  parseCookies,
  passwordsMatch,
  sessionCookie,
  verifySessionToken,
} from "./auth.js";
import {
  MAX_IMAGE_BYTES,
  catalogMutations,
  ensureCatalogFile,
  mutateCatalog,
  readCatalog,
  removeProductAssetDir,
  resetCatalog,
  resolveImageFormat,
  saveCatalog,
  saveUploadedImage,
} from "./catalog-store.js";
import { toKebabSlug } from "../src/utils/slugify.js";

const FILE_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error("İstek çok büyük.");
        error.status = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const buffer = await readBody(req, 32 * 1024 * 1024);
  if (buffer.length === 0) return {};
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    const error = new Error("Geçersiz JSON.");
    error.status = 400;
    throw error;
  }
}

export function parseMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
  if (!match) {
    const error = new Error("Geçersiz form verisi.");
    error.status = 400;
    throw error;
  }
  const boundary = Buffer.from(`--${match[1] || match[2]}`);
  const fields = {};
  const files = [];
  const parts = [];
  let cursor = 0;
  let found = buffer.indexOf(boundary, cursor);
  while (found !== -1) {
    if (found > cursor) parts.push(buffer.subarray(cursor, found));
    cursor = found + boundary.length;
    found = buffer.indexOf(boundary, cursor);
  }
  if (cursor < buffer.length) parts.push(buffer.subarray(cursor));

  for (const part of parts) {
    let chunk = part;
    if (chunk.length >= 2 && chunk[0] === 13 && chunk[1] === 10) {
      chunk = chunk.subarray(2);
    }
    if (chunk.length === 0 || chunk[0] === 45) continue;
    const separator = Buffer.from("\r\n\r\n");
    const headerEnd = chunk.indexOf(separator);
    if (headerEnd === -1) continue;
    const headerText = chunk.subarray(0, headerEnd).toString("utf8");
    let body = chunk.subarray(headerEnd + separator.length);
    if (
      body.length >= 2 &&
      body[body.length - 2] === 13 &&
      body[body.length - 1] === 10
    ) {
      body = body.subarray(0, body.length - 2);
    }
    const nameMatch = /name="([^"]+)"/i.exec(headerText);
    if (!nameMatch) continue;
    const filenameMatch = /filename="([^"]*)"/i.exec(headerText);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(headerText);
    if (filenameMatch) {
      files.push({
        field: nameMatch[1],
        filename: filenameMatch[1],
        mime: (typeMatch?.[1] || "").trim().toLowerCase(),
        buffer: Buffer.from(body),
      });
    } else {
      fields[nameMatch[1]] = body.toString("utf8");
    }
  }
  return { fields, files };
}

function isAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[ADMIN_COOKIE_NAME]);
}

function requireAuth(req) {
  if (!isAuthenticated(req)) {
    const error = new Error("Oturum açmanız gerekiyor.");
    error.status = 401;
    throw error;
  }
}

function contentTypeFor(filePath) {
  return (
    FILE_TYPES[path.extname(filePath).toLowerCase()] ||
    "application/octet-stream"
  );
}

function safeResolve(rootDir, requestPath) {
  const root = path.resolve(rootDir);
  const target = path.resolve(root, requestPath);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null;
  return target;
}

function sendFile(req, res, filePath, headers = {}) {
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    "Content-Type": contentTypeFor(filePath),
    "Content-Length": stat.size,
    ...headers,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function redirectTarget(location, targetUrl) {
  let nextUrl;
  try {
    nextUrl = new URL(location, targetUrl);
  } catch {
    return { error: httpError("Geçerli bir görsel bağlantısı girin.", 400) };
  }
  if (
    (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") ||
    !nextUrl.hostname
  ) {
    return {
      error: httpError(
        "Yalnızca http veya https bağlantıları desteklenir.",
        400
      ),
    };
  }
  return { url: nextUrl };
}

function remoteImageTooLarge(totalBytes) {
  return Number(totalBytes) > MAX_IMAGE_BYTES;
}

function buildRemoteImage(chunks, format, decodedSegment) {
  const stem = toKebabSlug(path.posix.parse(decodedSegment).name) || "gorsel";
  return {
    buffer: Buffer.concat(chunks),
    mime: format.mime,
    filename: `${stem}${format.extension}`,
  };
}

function requestRemoteImage(targetUrl, originalPathname, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const client = targetUrl.protocol === "https:" ? https : http;
    const req = client.get(
      targetUrl,
      {
        headers: {
          "User-Agent": "CatalogSiteAdminImageProxy/1.0",
          Accept: "image/webp,image/png,image/jpeg,*/*;q=0.1",
        },
      },
      (upstream) => {
        upstream.on("error", () => {
          fail(httpError("Görsel indirilirken bağlantı kesildi.", 502));
        });

        const status = upstream.statusCode || 0;
        if (
          status >= 300 &&
          status < 400 &&
          upstream.headers.location &&
          redirectCount < 5
        ) {
          upstream.resume();
          const redirect = redirectTarget(upstream.headers.location, targetUrl);
          if (redirect.error) {
            fail(redirect.error);
            return;
          }
          settled = true;
          resolve(
            requestRemoteImage(
              redirect.url,
              originalPathname,
              redirectCount + 1
            )
          );
          return;
        }

        if (status < 200 || status >= 300) {
          upstream.resume();
          fail(httpError("Uzak sunucudan görsel alınamadı.", 502));
          return;
        }

        const rawSegment =
          originalPathname.split("/").filter(Boolean).pop() || "";
        let decodedSegment = rawSegment;
        try {
          decodedSegment = decodeURIComponent(rawSegment);
        } catch {
          decodedSegment = rawSegment;
        }

        const format = resolveImageFormat(
          upstream.headers["content-type"],
          decodedSegment
        );
        if (!format) {
          fail(httpError("Desteklenmeyen dosya türü.", 400));
          upstream.destroy();
          req.destroy();
          return;
        }

        const contentLengthHeader = upstream.headers["content-length"];
        if (
          contentLengthHeader !== undefined &&
          remoteImageTooLarge(contentLengthHeader)
        ) {
          fail(httpError("Dosya 10 MB sınırını aşıyor.", 400));
          upstream.destroy();
          req.destroy();
          return;
        }

        const chunks = [];
        let totalBytes = 0;

        upstream.on("data", (chunk) => {
          if (settled) return;
          totalBytes += chunk.length;
          if (remoteImageTooLarge(totalBytes)) {
            fail(httpError("Dosya 10 MB sınırını aşıyor.", 400));
            upstream.destroy();
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });

        upstream.on("aborted", () => {
          fail(httpError("Görsel indirilirken bağlantı kesildi.", 502));
        });

        upstream.on("end", () => {
          if (settled) return;
          if (!upstream.complete) {
            fail(httpError("Görsel indirilirken bağlantı kesildi.", 502));
            return;
          }
          if (totalBytes === 0) {
            fail(httpError("Dosya boş.", 400));
            return;
          }
          succeed(buildRemoteImage(chunks, format, decodedSegment));
        });
      }
    );

    req.setTimeout(15_000, () => {
      fail(httpError("Görsel bağlantısı zaman aşımına uğradı.", 502));
      req.destroy();
    });

    req.on("error", () => {
      fail(httpError("Görsel bağlantısına ulaşılamadı.", 502));
    });
  });
}

async function fetchRemoteImage(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    throw httpError("Geçerli bir görsel bağlantısı girin.", 400);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw httpError("Geçerli bir görsel bağlantısı girin.", 400);
  }
  if (
    (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") ||
    !parsedUrl.hostname
  ) {
    throw httpError("Yalnızca http veya https bağlantıları desteklenir.", 400);
  }

  return requestRemoteImage(parsedUrl, parsedUrl.pathname);
}

async function handleSession(req, res) {
  sendJson(res, 200, { authenticated: isAuthenticated(req) });
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const password = getAdminPassword();
  if (!password) {
    sendJson(res, 503, { error: "Yönetici parolası yapılandırılmamış." });
    return;
  }
  if (!passwordsMatch(body.password, password)) {
    sendJson(res, 401, { error: "Parola hatalı." });
    return;
  }
  sendJson(
    res,
    200,
    { ok: true },
    { "Set-Cookie": sessionCookie(createSessionToken()) }
  );
}

async function handleLogout(req, res) {
  sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie() });
}

async function handleGetCatalog(req, res, { catalogPath }) {
  ensureCatalogFile(catalogPath);
  sendJson(res, 200, readCatalog(catalogPath));
}

async function handlePutCatalog(req, res, { catalogPath }) {
  const body = await readJson(req);
  sendJson(res, 200, await saveCatalog(catalogPath, body));
}

async function handleSiteSettings(req, res, { catalogPath }) {
  const body = await readJson(req);
  const catalog = await mutateCatalog(catalogPath, (current) =>
    catalogMutations.replaceSiteSettings(current, body)
  );
  sendJson(res, 200, catalog);
}

async function handleResetCatalog(req, res, { catalogPath }) {
  const body = await readJson(req);
  const mode = body.mode === "sample" ? "sample" : "empty";
  sendJson(res, 200, await resetCatalog(catalogPath, mode));
}

async function handleAddCategory(req, res, { catalogPath }) {
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.addCategory(current, body)
    )
  );
}

async function handleAddAttribute(req, res, { catalogPath }) {
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.addAttribute(current, body)
    )
  );
}

async function handleAddProduct(req, res, { catalogPath }) {
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.addProduct(current, body)
    )
  );
}

async function handleUpload(req, res, { assetsDir }) {
  const buffer = await readBody(req, 12 * 1024 * 1024);
  const parsed = parseMultipart(buffer, req.headers["content-type"]);
  const file =
    parsed.files.find((item) => item.field === "file") || parsed.files[0];
  if (!file) {
    sendJson(res, 400, { error: "Dosya gerekli." });
    return;
  }
  const storedPath = saveUploadedImage({
    assetsDir,
    productSlug: parsed.fields.productSlug,
    originalName: file.filename,
    mime: file.mime,
    buffer: file.buffer,
  });
  sendJson(res, 200, { path: storedPath });
}

async function handleImageFromUrl(req, res) {
  const body = await readJson(req);
  const image = await fetchRemoteImage(body?.url);
  res.writeHead(200, {
    "Content-Type": image.mime,
    "Content-Length": image.buffer.length,
    "Cache-Control": "no-store",
    "X-Image-Filename": image.filename,
  });
  res.end(image.buffer);
}

const publicAdminRoutes = [
  { method: "GET", path: "/api/admin/session", handle: handleSession },
  { method: "POST", path: "/api/admin/login", handle: handleLogin },
  { method: "POST", path: "/api/admin/logout", handle: handleLogout },
];

const authedAdminRoutes = [
  { method: "GET", path: "/api/admin/catalog", handle: handleGetCatalog },
  { method: "PUT", path: "/api/admin/catalog", handle: handlePutCatalog },
  {
    method: "PUT",
    path: "/api/admin/site-settings",
    handle: handleSiteSettings,
  },
  { method: "POST", path: "/api/admin/reset", handle: handleResetCatalog },
  {
    method: "POST",
    path: "/api/admin/categories",
    handle: handleAddCategory,
  },
  {
    method: "POST",
    path: "/api/admin/attributes",
    handle: handleAddAttribute,
  },
  { method: "POST", path: "/api/admin/products", handle: handleAddProduct },
  { method: "POST", path: "/api/admin/upload", handle: handleUpload },
  {
    method: "POST",
    path: "/api/admin/image-from-url",
    handle: handleImageFromUrl,
  },
];

function findAdminRoute(routes, method, pathname) {
  return routes.find(
    (route) => route.method === method && route.path === pathname
  );
}

async function handleCategoryById(req, res, { catalogPath, pathname }) {
  const match = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
  if (!match || (req.method !== "PUT" && req.method !== "DELETE")) return false;
  const id = Number(match[1]);
  if (req.method === "DELETE") {
    sendJson(
      res,
      200,
      await mutateCatalog(catalogPath, (current) =>
        catalogMutations.removeCategory(current, id)
      )
    );
    return true;
  }
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.updateCategory(current, id, body)
    )
  );
  return true;
}

async function handleAttributeBySlug(req, res, { catalogPath, pathname }) {
  const match = pathname.match(/^\/api\/admin\/attributes\/([^/]+)$/);
  if (!match || (req.method !== "PUT" && req.method !== "DELETE")) return false;
  const slug = decodeURIComponent(match[1]);
  if (req.method === "DELETE") {
    sendJson(
      res,
      200,
      await mutateCatalog(catalogPath, (current) =>
        catalogMutations.removeAttribute(current, slug)
      )
    );
    return true;
  }
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.updateAttribute(current, slug, body)
    )
  );
  return true;
}

async function handleProductById(
  req,
  res,
  { catalogPath, assetsDir, pathname }
) {
  const match = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
  if (!match || (req.method !== "PUT" && req.method !== "DELETE")) return false;
  const id = Number(match[1]);
  if (req.method === "DELETE") {
    ensureCatalogFile(catalogPath);
    const existing = readCatalog(catalogPath).products?.find(
      (product) => product.id === id
    );
    const catalog = await mutateCatalog(catalogPath, (current) =>
      catalogMutations.removeProduct(current, id)
    );
    if (existing?.slug) removeProductAssetDir(assetsDir, existing.slug);
    sendJson(res, 200, catalog);
    return true;
  }
  const body = await readJson(req);
  sendJson(
    res,
    200,
    await mutateCatalog(catalogPath, (current) =>
      catalogMutations.updateProduct(current, id, body)
    )
  );
  return true;
}

async function handleAdminRequest(req, res, ctx) {
  const publicRoute = findAdminRoute(
    publicAdminRoutes,
    req.method,
    ctx.pathname
  );
  if (publicRoute) {
    await publicRoute.handle(req, res, ctx);
    return;
  }

  requireAuth(req);

  const authedRoute = findAdminRoute(
    authedAdminRoutes,
    req.method,
    ctx.pathname
  );
  if (authedRoute) {
    await authedRoute.handle(req, res, ctx);
    return;
  }

  if (await handleCategoryById(req, res, ctx)) return;
  if (await handleAttributeBySlug(req, res, ctx)) return;
  if (await handleProductById(req, res, ctx)) return;

  sendJson(res, 404, { error: "Bulunamadı." });
}

export function createCatalogMiddleware(options) {
  const {
    catalogPath,
    assetsDir,
    serveStatic = false,
    distDir = null,
  } = options;

  const parsedCorsOrigins = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const corsOrigins =
    parsedCorsOrigins.length > 0
      ? parsedCorsOrigins
      : ["http://localhost:5173"];

  function corsHeaders(req) {
    const origin = req.headers.origin;
    if (!origin || !corsOrigins.includes(origin)) return {};
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin",
      "Access-Control-Expose-Headers": "X-Image-Filename",
    };
  }

  return function catalogMiddleware(req, res, next) {
    const requestUrl = new URL(req.url || "/", "http://localhost");
    const pathname = decodeURIComponent(requestUrl.pathname);

    if (pathname === "/data/catalog.json" || pathname.startsWith("/api/")) {
      const headers = corsHeaders(req);
      if (Object.keys(headers).length > 0) {
        for (const [name, value] of Object.entries(headers)) {
          res.setHeader(name, value);
        }
        if (req.method === "OPTIONS") {
          res.setHeader(
            "Access-Control-Allow-Methods",
            "GET, POST, PUT, DELETE, OPTIONS"
          );
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
          res.writeHead(204);
          res.end();
          return;
        }
      }
    }

    if (pathname === "/data/catalog.json" && req.method === "GET") {
      try {
        ensureCatalogFile(catalogPath);
      } catch (error) {
        sendJson(res, 500, {
          error: error.message || "Katalog oluşturulamadı.",
        });
        return;
      }
      if (!serveStatic) {
        next();
        return;
      }
      sendFile(req, res, catalogPath, { "Cache-Control": "no-cache" });
      return;
    }

    if (pathname.startsWith("/api/admin")) {
      handleAdminRequest(req, res, { catalogPath, assetsDir, pathname }).catch(
        (error) => {
          if (res.headersSent) return;
          sendJson(res, error.status || 500, {
            error: error.message || "Sunucu hatası.",
          });
        }
      );
      return;
    }

    if (
      (req.method === "GET" || req.method === "HEAD") &&
      pathname.startsWith("/assets/")
    ) {
      const relative = pathname.slice("/assets/".length);
      const publicFile = assetsDir ? safeResolve(assetsDir, relative) : null;
      if (
        publicFile &&
        fs.existsSync(publicFile) &&
        fs.statSync(publicFile).isFile()
      ) {
        sendFile(req, res, publicFile, { "Cache-Control": "no-cache" });
        return;
      }
      if (serveStatic) {
        if (distDir) {
          const distFile = safeResolve(distDir, pathname.slice(1));
          if (
            distFile &&
            fs.existsSync(distFile) &&
            fs.statSync(distFile).isFile()
          ) {
            sendFile(req, res, distFile);
            return;
          }
        }
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(req.method === "HEAD" ? undefined : "Not found");
        return;
      }
      next();
      return;
    }

    if (serveStatic && distDir && req.method === "GET") {
      const relative = pathname.replace(/^\/+/, "");
      if (relative) {
        const file = safeResolve(distDir, relative);
        if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
          sendFile(req, res, file);
          return;
        }
      }
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        sendFile(req, res, indexFile);
        return;
      }
    }

    next();
  };
}
