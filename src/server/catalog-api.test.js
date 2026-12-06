import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCatalogMiddleware } from "../../server/catalog-middleware.js";
import {
  ensureCatalogFile,
  readCatalog,
  saveUploadedImage,
} from "../../server/catalog-store.js";
import { createEmptyCatalog } from "@/data/catalog-validation";

function listen(middleware) {
  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 404;
      res.end("missing");
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function listenFixture(handler) {
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function request(
  baseUrl,
  pathname,
  { method = "GET", body, cookie, headers = {} } = {}
) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { response, json };
}

async function loginAsAdmin(baseUrl) {
  const login = await request(baseUrl, "/api/admin/login", {
    method: "POST",
    body: { password: "test-pass" },
  });
  return login.response.headers.get("set-cookie");
}

async function uploadMultipart(
  baseUrl,
  { cookie, productSlug, filename, contentType, content }
) {
  const boundary = "----catalogSiteBoundary";
  const chunks = [];
  if (productSlug !== undefined) {
    chunks.push(
      Buffer.from(
        [
          `--${boundary}`,
          'Content-Disposition: form-data; name="productSlug"',
          "",
          productSlug,
          "",
        ].join("\r\n"),
        "utf8"
      )
    );
  }
  const fileBytes = Buffer.isBuffer(content)
    ? content
    : Buffer.from(content, "utf8");
  chunks.push(
    Buffer.from(
      [
        `--${boundary}`,
        `Content-Disposition: form-data; name="file"; filename="${filename}"`,
        `Content-Type: ${contentType}`,
        "",
        "",
      ].join("\r\n"),
      "utf8"
    ),
    fileBytes,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")
  );
  const response = await fetch(`${baseUrl}/api/admin/upload`, {
    method: "POST",
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      ...(cookie ? { cookie } : {}),
    },
    body: Buffer.concat(chunks),
  });
  const json = await response.json();
  return { response, json };
}

async function expectSaveError(fn, expectedMessage, expectedStatus = 400) {
  let caught = null;
  try {
    await fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect(caught.message).toBe(expectedMessage);
  expect(caught.status).toBe(expectedStatus);
}

describe("catalog server", () => {
  let directory;
  let catalogPath;
  let assetsDir;
  let server;
  let baseUrl;
  let fixtureServers;
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.ADMIN_SESSION_SECRET;
  const originalCorsOrigin = process.env.CORS_ORIGIN;

  beforeEach(async () => {
    fixtureServers = [];
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-site-"));
    catalogPath = path.join(directory, "catalog.json");
    assetsDir = path.join(directory, "assets");
    fs.mkdirSync(assetsDir);
    process.env.ADMIN_PASSWORD = "test-pass";
    process.env.ADMIN_SESSION_SECRET = "test-secret";
    server = await listen(
      createCatalogMiddleware({
        catalogPath,
        assetsDir,
        serveStatic: true,
        distDir: directory,
      })
    );
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    process.env.ADMIN_PASSWORD = originalPassword;
    process.env.ADMIN_SESSION_SECRET = originalSecret;
    if (originalCorsOrigin === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = originalCorsOrigin;
    }
    for (const fixtureServer of fixtureServers) {
      await new Promise((resolve) => fixtureServer.close(() => resolve()));
    }
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("creates the sample catalog when the file is missing and preserves an empty catalog", async () => {
    ensureCatalogFile(catalogPath);
    const sample = readCatalog(catalogPath);
    expect(sample.products).toHaveLength(3);
    expect(sample.products[0].images[0]).toMatch(
      /^https:\/\/picsum\.photos\/seed\/catalog-sample-1a\//
    );

    const emptyPath = path.join(directory, "empty.json");
    fs.writeFileSync(emptyPath, JSON.stringify(createEmptyCatalog()));
    ensureCatalogFile(emptyPath);
    expect(readCatalog(emptyPath).products).toEqual([]);

    fs.writeFileSync(path.join(directory, "blank.json"), " {} ");
    ensureCatalogFile(path.join(directory, "blank.json"));
    expect(
      readCatalog(path.join(directory, "blank.json")).products
    ).toHaveLength(3);
  });

  it("requires the admin password and then updates the catalog", async () => {
    const denied = await request(baseUrl, "/api/admin/categories", {
      method: "POST",
      body: { name: "Masa" },
    });
    expect(denied.response.status).toBe(401);

    const wrong = await request(baseUrl, "/api/admin/login", {
      method: "POST",
      body: { password: "nope" },
    });
    expect(wrong.response.status).toBe(401);

    const login = await request(baseUrl, "/api/admin/login", {
      method: "POST",
      body: { password: "test-pass" },
    });
    expect(login.response.status).toBe(200);
    const cookie = login.response.headers.get("set-cookie");
    expect(cookie).toMatch(/catalog_site_admin_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);

    const created = await request(baseUrl, "/api/admin/categories", {
      method: "POST",
      cookie,
      body: { name: "Oturma", slug: "oturma" },
    });
    expect(created.response.status).toBe(200);
    const parent = created.json.categories.find(
      (category) => category.slug === "oturma"
    );
    const child = await request(baseUrl, "/api/admin/categories", {
      method: "POST",
      cookie,
      body: { name: "Sandalye", slug: "sandalye", parentId: parent.id },
    });
    const childId = child.json.categories.find(
      (category) => category.slug === "sandalye"
    ).id;
    const removed = await request(
      baseUrl,
      `/api/admin/categories/${parent.id}`,
      {
        method: "DELETE",
        cookie,
      }
    );
    expect(
      removed.json.categories.find((category) => category.id === childId)
        .parentId
    ).toBeNull();

    const reset = await request(baseUrl, "/api/admin/reset", {
      method: "POST",
      cookie,
      body: { mode: "empty" },
    });
    expect(reset.json.products).toEqual([]);
    expect(reset.json.categories).toEqual([]);
    const reloaded = await request(baseUrl, "/data/catalog.json");
    expect(reloaded.json.products).toEqual([]);
  });

  it("stores an uploaded image under the product slug", async () => {
    const login = await request(baseUrl, "/api/admin/login", {
      method: "POST",
      body: { password: "test-pass" },
    });
    const cookie = login.response.headers.get("set-cookie");
    const boundary = "----catalogSiteBoundary";
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="productSlug"',
      "",
      "ornek urun",
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="Ana Görsel.png"',
      "Content-Type: image/png",
      "",
      "png-bytes",
      `--${boundary}--`,
      "",
    ].join("\r\n");
    const response = await fetch(`${baseUrl}/api/admin/upload`, {
      method: "POST",
      headers: {
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        cookie,
      },
      body: payload,
    });
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.path).toMatch(/^ornek-urun\/ana-gorsel-[a-z0-9]+\.png$/);
    expect(fs.readFileSync(path.join(assetsDir, json.path), "utf8")).toBe(
      "png-bytes"
    );
  });

  it("accepts webp, png, jpg, and jpeg uploads with unique collision-proof filenames", async () => {
    const cookie = await loginAsAdmin(baseUrl);

    const webpSaved = await saveUploadedImage({
      assetsDir,
      productSlug: "Banyo Dolabı",
      originalName: "Kapak Görsel.webp",
      mime: "image/webp",
      buffer: Buffer.from("webp-direct"),
    });
    expect(webpSaved).toMatch(/^banyo-dolabi\/kapak-gorsel-[a-z0-9]+\.webp$/);
    expect(fs.readFileSync(path.join(assetsDir, webpSaved), "utf8")).toBe(
      "webp-direct"
    );

    const pngSaved = await saveUploadedImage({
      assetsDir,
      productSlug: "banyo-dolabi",
      originalName: "Detay.PNG",
      mime: "image/png",
      buffer: Buffer.from("png-direct"),
    });
    expect(pngSaved).toMatch(/^banyo-dolabi\/detay-[a-z0-9]+\.png$/);
    expect(fs.readFileSync(path.join(assetsDir, pngSaved), "utf8")).toBe(
      "png-direct"
    );

    const jpgFromJpegMime = await saveUploadedImage({
      assetsDir,
      productSlug: "banyo-dolabi",
      originalName: "vitrin.jpg",
      mime: "image/jpeg",
      buffer: Buffer.from("jpg-direct"),
    });
    expect(jpgFromJpegMime).toMatch(/^banyo-dolabi\/vitrin-[a-z0-9]+\.jpg$/);

    const jpegUpperFromJpegMime = await saveUploadedImage({
      assetsDir,
      productSlug: "banyo-dolabi",
      originalName: "vitrin.JPEG",
      mime: "image/jpeg",
      buffer: Buffer.from("jpeg-upper-direct"),
    });
    expect(jpegUpperFromJpegMime).toMatch(
      /^banyo-dolabi\/vitrin-[a-z0-9]+\.jpeg$/
    );

    const jpegFromJpgMime = await saveUploadedImage({
      assetsDir,
      productSlug: "banyo-dolabi",
      originalName: "sahne.jpeg",
      mime: "image/jpg",
      buffer: Buffer.from("jpeg-lower-direct"),
    });
    expect(jpegFromJpgMime).toMatch(/^banyo-dolabi\/sahne-[a-z0-9]+\.jpeg$/);

    const jpgDefaultFromJpgMime = await saveUploadedImage({
      assetsDir,
      productSlug: "banyo-dolabi",
      originalName: "sahne",
      mime: "image/jpg",
      buffer: Buffer.from("jpg-noext-direct"),
    });
    expect(jpgDefaultFromJpgMime).toMatch(
      /^banyo-dolabi\/sahne-[a-z0-9]+\.jpg$/
    );

    const firstWebp = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "ayni-gorsel.webp",
      contentType: "image/webp",
      content: "birinci-webp",
    });
    const secondWebp = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "ayni-gorsel.webp",
      contentType: "image/webp",
      content: "ikinci-webp",
    });
    expect(firstWebp.response.status).toBe(200);
    expect(secondWebp.response.status).toBe(200);
    expect(firstWebp.json.path).toMatch(
      /^ornek-urun\/ayni-gorsel-[a-z0-9]+\.webp$/
    );
    expect(secondWebp.json.path).toMatch(
      /^ornek-urun\/ayni-gorsel-[a-z0-9]+\.webp$/
    );
    expect(firstWebp.json.path).not.toBe(secondWebp.json.path);
    expect(
      fs.readFileSync(path.join(assetsDir, firstWebp.json.path), "utf8")
    ).toBe("birinci-webp");
    expect(
      fs.readFileSync(path.join(assetsDir, secondWebp.json.path), "utf8")
    ).toBe("ikinci-webp");

    const jpegHttp = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "Galeri.JPEG",
      contentType: "image/jpeg",
      content: "jpeg-http-bytes",
    });
    expect(jpegHttp.response.status).toBe(200);
    expect(jpegHttp.json.path).toMatch(/^ornek-urun\/galeri-[a-z0-9]+\.jpeg$/);
    expect(
      fs.readFileSync(path.join(assetsDir, jpegHttp.json.path), "utf8")
    ).toBe("jpeg-http-bytes");

    const jpgHttp = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "Galeri.jpg",
      contentType: "image/jpg",
      content: "jpg-http-bytes",
    });
    expect(jpgHttp.response.status).toBe(200);
    expect(jpgHttp.json.path).toMatch(/^ornek-urun\/galeri-[a-z0-9]+\.jpg$/);
    expect(
      fs.readFileSync(path.join(assetsDir, jpgHttp.json.path), "utf8")
    ).toBe("jpg-http-bytes");
  });

  it("derives the saved extension from the validated MIME type when originalName has a disallowed extension", async () => {
    const cookie = await loginAsAdmin(baseUrl);

    const pngFromGifName = await saveUploadedImage({
      assetsDir,
      productSlug: "ornek-urun",
      originalName: "anim.gif",
      mime: "image/png",
      buffer: Buffer.from("png-from-gif-name"),
    });
    expect(pngFromGifName).toMatch(/^ornek-urun\/anim-[a-z0-9]+\.png$/);

    const webpFromSvgName = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "vektor.svg",
      contentType: "image/webp",
      content: "webp-from-svg-name",
    });
    expect(webpFromSvgName.response.status).toBe(200);
    expect(webpFromSvgName.json.path).toMatch(
      /^ornek-urun\/vektor-[a-z0-9]+\.webp$/
    );

    const jpgFromPdfName = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "katalog.pdf",
      contentType: "image/jpeg",
      content: "jpg-from-pdf-name",
    });
    expect(jpgFromPdfName.response.status).toBe(200);
    expect(jpgFromPdfName.json.path).toMatch(
      /^ornek-urun\/katalog-[a-z0-9]+\.jpg$/
    );

    const writtenFiles = fs.readdirSync(path.join(assetsDir, "ornek-urun"));
    expect(
      writtenFiles.every((name) => /\.(webp|png|jpg|jpeg)$/.test(name))
    ).toBe(true);
  });

  it("rejects unsupported MIME types on saveUploadedImage and POST /api/admin/upload without writing files", async () => {
    const cookie = await loginAsAdmin(baseUrl);
    const disallowedMimes = [
      ["image/gif", "anim.gif"],
      ["image/avif", "modern.avif"],
      ["image/svg+xml", "ikon.svg"],
      ["application/pdf", "belge.pdf"],
    ];

    for (const [mime, filename] of disallowedMimes) {
      await expectSaveError(
        () =>
          saveUploadedImage({
            assetsDir,
            productSlug: "ornek-urun",
            originalName: filename,
            mime,
            buffer: Buffer.from("disallowed-bytes"),
          }),
        "Desteklenmeyen dosya türü."
      );

      const uploaded = await uploadMultipart(baseUrl, {
        cookie,
        productSlug: "ornek-urun",
        filename,
        contentType: mime,
        content: "disallowed-bytes",
      });
      expect(uploaded.response.status).toBe(400);
      expect(uploaded.json).toEqual({ error: "Desteklenmeyen dosya türü." });
    }

    expect(fs.readdirSync(assetsDir)).toEqual([]);
  });

  it("validates authentication, empty buffers, >10 MB buffers, and invalid product slugs on upload", async () => {
    const unauthenticated = await uploadMultipart(baseUrl, {
      productSlug: "ornek-urun",
      filename: "gorsel.png",
      contentType: "image/png",
      content: "png-bytes",
    });
    expect(unauthenticated.response.status).toBe(401);
    expect(unauthenticated.json).toEqual({
      error: "Oturum açmanız gerekiyor.",
    });

    const invalidCookie = await uploadMultipart(baseUrl, {
      cookie: "catalog_site_admin_session=invalid-token",
      productSlug: "ornek-urun",
      filename: "gorsel.png",
      contentType: "image/png",
      content: "png-bytes",
    });
    expect(invalidCookie.response.status).toBe(401);
    expect(invalidCookie.json).toEqual({
      error: "Oturum açmanız gerekiyor.",
    });

    const cookie = await loginAsAdmin(baseUrl);

    await expectSaveError(
      () =>
        saveUploadedImage({
          assetsDir,
          productSlug: "ornek-urun",
          originalName: "bos.png",
          mime: "image/png",
          buffer: Buffer.alloc(0),
        }),
      "Dosya boş."
    );
    const emptyUpload = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "bos.png",
      contentType: "image/png",
      content: Buffer.alloc(0),
    });
    expect(emptyUpload.response.status).toBe(400);
    expect(emptyUpload.json).toEqual({ error: "Dosya boş." });

    const oversizedBuffer = Buffer.alloc(10 * 1024 * 1024 + 1, 0x61);
    await expectSaveError(
      () =>
        saveUploadedImage({
          assetsDir,
          productSlug: "ornek-urun",
          originalName: "buyuk.webp",
          mime: "image/webp",
          buffer: oversizedBuffer,
        }),
      "Dosya 10 MB sınırını aşıyor."
    );
    const oversizedUpload = await uploadMultipart(baseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "buyuk.webp",
      contentType: "image/webp",
      content: oversizedBuffer,
    });
    expect(oversizedUpload.response.status).toBe(400);
    expect(oversizedUpload.json).toEqual({
      error: "Dosya 10 MB sınırını aşıyor.",
    });

    for (const badSlug of ["", "   ", "---!!!"]) {
      await expectSaveError(
        () =>
          saveUploadedImage({
            assetsDir,
            productSlug: badSlug,
            originalName: "gorsel.png",
            mime: "image/png",
            buffer: Buffer.from("png-bytes"),
          }),
        "Geçersiz ürün klasörü."
      );
      const invalidSlugUpload = await uploadMultipart(baseUrl, {
        cookie,
        productSlug: badSlug,
        filename: "gorsel.png",
        contentType: "image/png",
        content: "png-bytes",
      });
      expect(invalidSlugUpload.response.status).toBe(400);
      expect(invalidSlugUpload.json).toEqual({
        error: "Geçersiz ürün klasörü.",
      });
    }

    expect(fs.readdirSync(assetsDir)).toEqual([]);
  });

  it("proxies remote images via POST /api/admin/image-from-url with normalized MIME type and X-Image-Filename", async () => {
    const jpegBytes = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
    ]);
    const webpBytes = Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 ", "binary");
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    const remoteServer = await listenFixture((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/seed/ornek/800/800") {
        res.writeHead(200, { "Content-Type": "image/jpeg; charset=binary" });
        res.end(jpegBytes);
        return;
      }
      if (url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "image/webp" });
        res.end(webpBytes);
        return;
      }
      if (url.pathname === "/galeri/Urun_Foto.jpg") {
        res.writeHead(200, { "Content-Type": "IMAGE/JPG; quality=90" });
        res.end(jpegBytes);
        return;
      }
      if (url.pathname === "/gorseller/teknik-cizim.PNG") {
        res.writeHead(200, { "Content-Type": "image/png; charset=utf-8" });
        res.end(pngBytes);
        return;
      }
      if (url.pathname === "/gorseller/yanlis-uzanti.gif") {
        res.writeHead(200, { "Content-Type": "image/webp" });
        res.end(webpBytes);
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("missing");
    });
    fixtureServers.push(remoteServer);
    const remoteOrigin = `http://127.0.0.1:${remoteServer.address().port}`;

    const unauth = await request(baseUrl, "/api/admin/image-from-url", {
      method: "POST",
      body: { url: `${remoteOrigin}/seed/ornek/800/800` },
    });
    expect(unauth.response.status).toBe(401);
    expect(unauth.json).toEqual({ error: "Oturum açmanız gerekiyor." });

    const badCookie = await request(baseUrl, "/api/admin/image-from-url", {
      method: "POST",
      cookie: "catalog_site_admin_session=forged",
      body: { url: `${remoteOrigin}/seed/ornek/800/800` },
    });
    expect(badCookie.response.status).toBe(401);
    expect(badCookie.json).toEqual({ error: "Oturum açmanız gerekiyor." });

    const cookie = await loginAsAdmin(baseUrl);

    const extensionlessRes = await fetch(
      `${baseUrl}/api/admin/image-from-url`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({ url: `${remoteOrigin}/seed/ornek/800/800` }),
      }
    );
    expect(extensionlessRes.status).toBe(200);
    expect(extensionlessRes.headers.get("content-type")).toBe("image/jpeg");
    expect(extensionlessRes.headers.get("x-image-filename")).toBe("800.jpg");
    expect(Buffer.from(await extensionlessRes.arrayBuffer())).toEqual(
      jpegBytes
    );

    const rootWebpRes = await fetch(`${baseUrl}/api/admin/image-from-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({ url: `${remoteOrigin}/` }),
    });
    expect(rootWebpRes.status).toBe(200);
    expect(rootWebpRes.headers.get("content-type")).toBe("image/webp");
    expect(rootWebpRes.headers.get("x-image-filename")).toBe("gorsel.webp");
    expect(Buffer.from(await rootWebpRes.arrayBuffer())).toEqual(webpBytes);

    const jpgNormalizedRes = await fetch(
      `${baseUrl}/api/admin/image-from-url`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({
          url: `${remoteOrigin}/galeri/Urun_Foto.jpg?size=large`,
        }),
      }
    );
    expect(jpgNormalizedRes.status).toBe(200);
    expect(jpgNormalizedRes.headers.get("content-type")).toBe("image/jpeg");
    expect(jpgNormalizedRes.headers.get("x-image-filename")).toBe(
      "urun-foto.jpg"
    );
    expect(Buffer.from(await jpgNormalizedRes.arrayBuffer())).toEqual(
      jpegBytes
    );

    const pngRes = await fetch(`${baseUrl}/api/admin/image-from-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({
        url: `${remoteOrigin}/gorseller/teknik-cizim.PNG`,
      }),
    });
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    expect(pngRes.headers.get("x-image-filename")).toBe("teknik-cizim.png");
    expect(Buffer.from(await pngRes.arrayBuffer())).toEqual(pngBytes);

    const mismatchedExtRes = await fetch(
      `${baseUrl}/api/admin/image-from-url`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({
          url: `${remoteOrigin}/gorseller/yanlis-uzanti.gif`,
        }),
      }
    );
    expect(mismatchedExtRes.status).toBe(200);
    expect(mismatchedExtRes.headers.get("content-type")).toBe("image/webp");
    expect(mismatchedExtRes.headers.get("x-image-filename")).toBe(
      "yanlis-uzanti.webp"
    );
    expect(Buffer.from(await mismatchedExtRes.arrayBuffer())).toEqual(
      webpBytes
    );
  });

  it("rejects invalid URLs, upstream failures, disallowed remote MIME types, empty bodies, and >10 MB remote responses", async () => {
    let remoteHits = 0;
    const oversizedRemoteBuffer = Buffer.alloc(10 * 1024 * 1024 + 1, 0x62);

    const remoteServer = await listenFixture((req, res) => {
      remoteHits += 1;
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/not-found") {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
        return;
      }
      if (url.pathname === "/server-error") {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("boom");
        return;
      }
      if (url.pathname === "/drop") {
        req.socket.destroy();
        return;
      }
      if (url.pathname === "/anim.gif") {
        res.writeHead(200, { "Content-Type": "image/gif" });
        res.end(Buffer.from("GIF89a"));
        return;
      }
      if (url.pathname === "/ikon.svg") {
        res.writeHead(200, { "Content-Type": "image/svg+xml" });
        res.end("<svg></svg>");
        return;
      }
      if (url.pathname === "/sayfa") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<html></html>");
        return;
      }
      if (url.pathname === "/empty.png") {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end();
        return;
      }
      if (url.pathname === "/oversized-length.webp") {
        res.writeHead(200, {
          "Content-Type": "image/webp",
          "Content-Length": oversizedRemoteBuffer.length,
        });
        res.end(oversizedRemoteBuffer);
        return;
      }
      if (url.pathname === "/oversized-stream.png") {
        res.writeHead(200, { "Content-Type": "image/png" });
        const chunk = Buffer.alloc(1024 * 1024, 0x63);
        let sent = 0;
        const writeMore = () => {
          while (sent <= 10 * 1024 * 1024 && !res.destroyed) {
            sent += chunk.length;
            if (!res.write(chunk)) {
              res.once("drain", writeMore);
              return;
            }
          }
          if (!res.destroyed) {
            res.end();
          }
        };
        writeMore();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    fixtureServers.push(remoteServer);
    const remoteOrigin = `http://127.0.0.1:${remoteServer.address().port}`;

    const cookie = await loginAsAdmin(baseUrl);

    const invalidBodies = [
      {},
      { url: "" },
      { url: "   " },
      { url: "not-a-url" },
      { url: "file:///etc/passwd" },
      { url: "data:image/png;base64,iVBORw0KGgo=" },
    ];
    for (const body of invalidBodies) {
      const result = await request(baseUrl, "/api/admin/image-from-url", {
        method: "POST",
        cookie,
        body,
      });
      expect(result.response.status).toBe(400);
      expect(typeof result.json?.error).toBe("string");
      expect(result.json.error.trim().length).toBeGreaterThan(0);
      expect(result.json.error).not.toMatch(
        /^(invalid url|fetch failed|bad request|not found)$/i
      );
    }
    expect(remoteHits).toBe(0);

    for (const failingUrl of [
      `${remoteOrigin}/not-found`,
      `${remoteOrigin}/server-error`,
      `${remoteOrigin}/drop`,
    ]) {
      const failed = await request(baseUrl, "/api/admin/image-from-url", {
        method: "POST",
        cookie,
        body: { url: failingUrl },
      });
      expect([400, 502]).toContain(failed.response.status);
      expect(typeof failed.json?.error).toBe("string");
      expect(failed.json.error.trim().length).toBeGreaterThan(0);
      expect(failed.json.error).not.toMatch(
        /^(fetch failed|bad request|internal server error|not found)$/i
      );
    }

    for (const disallowedPath of ["/anim.gif", "/ikon.svg", "/sayfa"]) {
      const disallowed = await request(baseUrl, "/api/admin/image-from-url", {
        method: "POST",
        cookie,
        body: { url: `${remoteOrigin}${disallowedPath}` },
      });
      expect(disallowed.response.status).toBe(400);
      expect(disallowed.json).toEqual({
        error: "Desteklenmeyen dosya türü.",
      });
    }

    const emptyRemote = await request(baseUrl, "/api/admin/image-from-url", {
      method: "POST",
      cookie,
      body: { url: `${remoteOrigin}/empty.png` },
    });
    expect(emptyRemote.response.status).toBe(400);
    expect(emptyRemote.json).toEqual({ error: "Dosya boş." });

    const oversizedByLength = await request(
      baseUrl,
      "/api/admin/image-from-url",
      {
        method: "POST",
        cookie,
        body: { url: `${remoteOrigin}/oversized-length.webp` },
      }
    );
    expect(oversizedByLength.response.status).toBe(400);
    expect(oversizedByLength.json).toEqual({
      error: "Dosya 10 MB sınırını aşıyor.",
    });

    const oversizedByStream = await request(
      baseUrl,
      "/api/admin/image-from-url",
      {
        method: "POST",
        cookie,
        body: { url: `${remoteOrigin}/oversized-stream.png` },
      }
    );
    expect(oversizedByStream.response.status).toBe(400);
    expect(oversizedByStream.json).toEqual({
      error: "Dosya 10 MB sınırını aşıyor.",
    });
  });

  it("serves uploaded assets on GET and HEAD /assets/<path> even when serveStatic is false without exposing outside files", async () => {
    ensureCatalogFile(catalogPath);
    const catalogContents = fs.readFileSync(catalogPath, "utf8");
    const spaHtml = "<!doctype html><html><body>spa</body></html>";
    const nextCalls = [];

    const devMiddleware = createCatalogMiddleware({
      catalogPath,
      assetsDir,
      serveStatic: false,
    });
    const devServer = await new Promise((resolve) => {
      const srv = http.createServer((req, res) => {
        devMiddleware(req, res, () => {
          nextCalls.push(req.url);
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(spaHtml);
        });
      });
      srv.listen(0, "127.0.0.1", () => resolve(srv));
    });
    fixtureServers.push(devServer);
    const devPort = devServer.address().port;
    const devBaseUrl = `http://127.0.0.1:${devPort}`;

    const cookie = await loginAsAdmin(devBaseUrl);

    const jpegBytes = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff,
      0xd9,
    ]);
    const uploadedJpg = await uploadMultipart(devBaseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "yeni-gorsel.jpg",
      contentType: "image/jpeg",
      content: jpegBytes,
    });
    expect(uploadedJpg.response.status).toBe(200);
    expect(uploadedJpg.json.path).toMatch(
      /^ornek-urun\/yeni-gorsel-[a-z0-9]+\.jpg$/
    );

    const getJpgRes = await fetch(
      `${devBaseUrl}/assets/${uploadedJpg.json.path}`
    );
    expect(getJpgRes.status).toBe(200);
    expect(getJpgRes.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await getJpgRes.arrayBuffer())).toEqual(jpegBytes);

    const headJpgRes = await fetch(
      `${devBaseUrl}/assets/${uploadedJpg.json.path}`,
      { method: "HEAD" }
    );
    expect(headJpgRes.status).toBe(200);
    expect(headJpgRes.headers.get("content-type")).toBe("image/jpeg");
    expect(Number(headJpgRes.headers.get("content-length"))).toBe(
      jpegBytes.length
    );
    expect(Buffer.from(await headJpgRes.arrayBuffer()).length).toBe(0);

    const webpBytes = Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 ", "binary");
    const uploadedWebp = await uploadMultipart(devBaseUrl, {
      cookie,
      productSlug: "ornek-urun",
      filename: "ikinci-gorsel.webp",
      contentType: "image/webp",
      content: webpBytes,
    });
    expect(uploadedWebp.response.status).toBe(200);

    const getWebpRes = await fetch(
      `${devBaseUrl}/assets/${uploadedWebp.json.path}`
    );
    expect(getWebpRes.status).toBe(200);
    expect(getWebpRes.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await getWebpRes.arrayBuffer())).toEqual(webpBytes);

    expect(nextCalls).toEqual([]);

    const missingRes = await fetch(`${devBaseUrl}/assets/missing.jpg`);
    expect(nextCalls).toContain("/assets/missing.jpg");
    expect(missingRes.status).toBe(200);
    expect(missingRes.headers.get("content-type")).toBe("text/html");
    expect(await missingRes.text()).toBe(spaHtml);

    const rawGet = (rawPath) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port: devPort,
            method: "GET",
            path: rawPath,
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                statusCode: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString("utf8"),
              })
            );
          }
        );
        req.on("error", reject);
        req.end();
      });

    for (const traversalPath of [
      "/assets/../catalog.json",
      "/assets/..%2fcatalog.json",
    ]) {
      const traversalRes = await rawGet(traversalPath);
      expect(traversalRes.headers["content-type"] || "").not.toMatch(
        /application\/json/i
      );
      expect(traversalRes.body).not.toBe(catalogContents);
      expect(traversalRes.body).not.toContain('"products"');
    }
  });

  describe("CORS", () => {
    const allowlistedOrigin = "http://localhost:5173";

    function restoreCorsOrigin() {
      if (originalCorsOrigin === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = originalCorsOrigin;
      }
    }

    async function startCorsServer(corsOrigin) {
      if (corsOrigin === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = corsOrigin;
      }
      let corsServer;
      try {
        corsServer = await listen(
          createCatalogMiddleware({
            catalogPath,
            assetsDir,
            serveStatic: true,
            distDir: directory,
          })
        );
      } finally {
        restoreCorsOrigin();
      }
      fixtureServers.push(corsServer);
      return `http://127.0.0.1:${corsServer.address().port}`;
    }

    function expectCorsHeaders(response, origin) {
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-origin")).not.toBe("*");
      expect(response.headers.get("access-control-allow-credentials")).toBe(
        "true"
      );
      expect(response.headers.get("vary")).toBe("Origin");
      expect(response.headers.get("access-control-expose-headers")).toBe(
        "X-Image-Filename"
      );
    }

    function expectNoCorsHeaders(response) {
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(
        response.headers.get("access-control-allow-credentials")
      ).toBeNull();
      expect(response.headers.get("access-control-expose-headers")).toBeNull();
      expect(response.headers.get("vary")).toBeNull();
    }

    function expectPreflightHeaders(response, origin) {
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe(
        "true"
      );
      expect(response.headers.get("vary")).toBe("Origin");
      const methods = (
        response.headers.get("access-control-allow-methods") || ""
      )
        .split(",")
        .map((method) => method.trim());
      expect(methods).toEqual(
        expect.arrayContaining(["GET", "POST", "PUT", "DELETE", "OPTIONS"])
      );
      expect(
        (
          response.headers.get("access-control-allow-headers") || ""
        ).toLowerCase()
      ).toContain("content-type");
    }

    it("sets CORS headers for an allowlisted Origin on GET /data/catalog.json", async () => {
      const corsBaseUrl = await startCorsServer(undefined);

      const { response } = await request(corsBaseUrl, "/data/catalog.json", {
        headers: { Origin: allowlistedOrigin },
      });

      expect(response.status).toBe(200);
      expectCorsHeaders(response, allowlistedOrigin);
    });

    it("sets CORS headers on admin JSON success and 401 error responses", async () => {
      const corsBaseUrl = await startCorsServer(undefined);

      const session = await request(corsBaseUrl, "/api/admin/session", {
        headers: { Origin: allowlistedOrigin },
      });
      expect(session.response.status).toBe(200);
      expect(session.json).toEqual({ authenticated: false });
      expectCorsHeaders(session.response, allowlistedOrigin);

      const denied = await request(corsBaseUrl, "/api/admin/catalog", {
        headers: { Origin: allowlistedOrigin },
      });
      expect(denied.response.status).toBe(401);
      expect(denied.json).toEqual({ error: "Oturum açmanız gerekiyor." });
      expectCorsHeaders(denied.response, allowlistedOrigin);
    });

    it("answers OPTIONS preflight with 204 and an empty body before auth for an unknown /api/ path", async () => {
      const corsBaseUrl = await startCorsServer(undefined);

      const response = await fetch(`${corsBaseUrl}/api/admin/unknown`, {
        method: "OPTIONS",
        headers: { Origin: allowlistedOrigin },
      });

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expectPreflightHeaders(response, allowlistedOrigin);
    });

    it("answers OPTIONS preflight with 204 and an empty body for /data/catalog.json", async () => {
      const corsBaseUrl = await startCorsServer(undefined);

      const response = await fetch(`${corsBaseUrl}/data/catalog.json`, {
        method: "OPTIONS",
        headers: { Origin: allowlistedOrigin },
      });

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expectPreflightHeaders(response, allowlistedOrigin);
    });

    it("does not reflect a foreign origin and does not short-circuit its OPTIONS request", async () => {
      const corsBaseUrl = await startCorsServer(undefined);
      const foreignOrigin = "https://evil.example.com";

      const catalog = await request(corsBaseUrl, "/data/catalog.json", {
        headers: { Origin: foreignOrigin },
      });
      expect(catalog.response.status).toBe(200);
      expectNoCorsHeaders(catalog.response);

      const preflight = await fetch(`${corsBaseUrl}/api/admin/catalog`, {
        method: "OPTIONS",
        headers: { Origin: foreignOrigin },
      });
      expect(preflight.status).not.toBe(204);
      expect(preflight.status).toBe(401);
      await preflight.text();
      expectNoCorsHeaders(preflight);
    });

    it("leaves responses without an Origin header unchanged", async () => {
      const corsBaseUrl = await startCorsServer(undefined);

      const { response } = await request(corsBaseUrl, "/data/catalog.json");

      expect(response.status).toBe(200);
      expectNoCorsHeaders(response);
      expect(
        [...response.headers.keys()].filter((name) =>
          name.startsWith("access-control-")
        )
      ).toEqual([]);
    });

    it("reflects the second entry when CORS_ORIGIN lists multiple origins", async () => {
      const corsBaseUrl = await startCorsServer(
        " http://localhost:5173 , https://shop.example.com ,"
      );

      const { response } = await request(corsBaseUrl, "/data/catalog.json", {
        headers: { Origin: "https://shop.example.com" },
      });

      expect(response.status).toBe(200);
      expectCorsHeaders(response, "https://shop.example.com");
      expect(response.headers.get("access-control-allow-origin")).not.toBe(
        allowlistedOrigin
      );
    });

    it("uses a single CORS_ORIGIN value instead of the default origin", async () => {
      const corsBaseUrl = await startCorsServer("https://shop.example.com");

      const allowed = await request(corsBaseUrl, "/data/catalog.json", {
        headers: { Origin: "https://shop.example.com" },
      });
      expect(allowed.response.status).toBe(200);
      expectCorsHeaders(allowed.response, "https://shop.example.com");

      const defaultOrigin = await request(corsBaseUrl, "/data/catalog.json", {
        headers: { Origin: allowlistedOrigin },
      });
      expect(defaultOrigin.response.status).toBe(200);
      expectNoCorsHeaders(defaultOrigin.response);
    });
  });
});
