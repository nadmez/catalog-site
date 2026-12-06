# Admin Image Upload Validation, Unique Naming, and Remote URL Proxy API

## Summary

Restricts admin product image uploads to `.webp`, `.png`, `.jpg`, and `.jpeg`, saves every uploaded product image on disk with a unique collision-proof filename under `public/assets/<product-slug>/`, and adds an authenticated `POST /api/admin/image-from-url` proxy endpoint so remote URL images can be fetched same-origin, previewed, optionally cropped, and saved to disk.

## Scope

Covers server-side image storage and admin HTTP endpoints in `server/catalog-store.js` and `server/catalog-middleware.js`, exercised through Vitest integration tests in `src/server/catalog-api.test.js`. Split from Phase 12 alongside the product image modal UI spec in `specs/phase-12/admin-product-image-modal.md`.

## Acceptance criteria

- `saveUploadedImage` and `POST /api/admin/upload` must accept files with MIME type `image/webp` and save them with a `.webp` extension.
- `saveUploadedImage` and `POST /api/admin/upload` must accept files with MIME type `image/png` and save them with a `.png` extension.
- `saveUploadedImage` and `POST /api/admin/upload` must accept files with MIME type `image/jpeg` or `image/jpg` and save them with `.jpeg` when `originalName` ends with `.jpeg` (case-insensitive) or `.jpg` otherwise.
- `saveUploadedImage` must write the uploaded buffer under `<assetsDir>/<kebab-product-slug>/` using a unique filename formatted as `<kebab-stem>-<unique-suffix><extension>`, where `<unique-suffix>` is a non-empty lowercase alphanumeric token so two uploads with identical `originalName` and `productSlug` always produce distinct relative paths and distinct files on disk.
- `POST /api/admin/upload` must return HTTP `200` with JSON `{ path: "<product-slug>/<unique-filename>" }` matching the file written inside `assetsDir`.
- `createCatalogMiddleware` must serve existing files inside `assetsDir` on `GET /assets/<relative-path>` (and `HEAD /assets/<relative-path>`) with HTTP `200` and the matching image `Content-Type` even when `serveStatic` is `false` (Vite dev middleware mode), so newly uploaded images are immediately available at `/assets/<path>` without falling through to Vite's SPA HTML fallback before file watchers update.
- `POST /api/admin/image-from-url` must require an authenticated admin session and return HTTP `200` with the binary image body when given JSON `{ url }` pointing to a reachable `http:` or `https:` URL whose response `Content-Type` (ignoring parameters such as `; charset=...`) is `image/webp`, `image/png`, `image/jpeg`, or `image/jpg`.
- `POST /api/admin/image-from-url` must set its response `Content-Type` header to the normalized image MIME type (`image/webp`, `image/png`, or `image/jpeg`).
- `POST /api/admin/image-from-url` must accept valid image responses even when the source URL path has no file extension (for example `https://picsum.photos/seed/ornek/800/800` returning `Content-Type: image/jpeg`).
- `POST /api/admin/image-from-url` must include an `X-Image-Filename` response header containing a safe `<stem><extension>` filename derived from the URL path and normalized MIME type (for example `800.jpg` or `gorsel.webp`).

## Edge cases and error handling

- When `saveUploadedImage` or `POST /api/admin/upload` receives any MIME type other than `image/webp`, `image/png`, `image/jpeg`, or `image/jpg` (including `image/gif`, `image/avif`, `image/svg+xml`, or `application/pdf`), the system must reject the request with HTTP `400` and JSON `{ error: "Desteklenmeyen dosya türü." }` without writing a file to disk.
- When `saveUploadedImage` receives an accepted MIME type alongside an `originalName` whose file extension is explicitly a disallowed extension (such as `anim.gif` sent as `image/png`), the system must derive the saved extension from the validated MIME type (`.webp`, `.png`, `.jpg`, or `.jpeg`) so no disallowed extension is ever written to disk.
- When `saveUploadedImage` receives an empty buffer (`0` bytes), the system must reject the request with HTTP `400` and JSON `{ error: "Dosya boş." }`.
- When `saveUploadedImage` receives a buffer larger than `10 MB` (`10 * 1024 * 1024` bytes), the system must reject the request with HTTP `400` and JSON `{ error: "Dosya 10 MB sınırını aşıyor." }`.
- When `saveUploadedImage` receives an empty or non-slugifiable `productSlug`, the system must reject the request with HTTP `400` and JSON `{ error: "Geçersiz ürün klasörü." }`.
- When `POST /api/admin/upload` or `POST /api/admin/image-from-url` is called without a valid admin session cookie, the system must return HTTP `401` with JSON `{ error: "Oturum açmanız gerekiyor." }`.
- When `POST /api/admin/image-from-url` receives a missing, empty, malformed, or non-`http(s)` `url` (such as `""`, `"not-a-url"`, `"file:///etc/passwd"`, or `"data:image/png;base64,..."`), the system must return HTTP `400` with a Turkish error message in JSON `{ error }` without performing a network fetch.
- When `POST /api/admin/image-from-url` fetches a remote URL that responds with a non-`2xx` HTTP status or a network error, the system must return HTTP `400` (or `502`) with a Turkish error message in JSON `{ error }`.
- When `POST /api/admin/image-from-url` fetches a remote URL whose `Content-Type` is not `image/webp`, `image/png`, `image/jpeg`, or `image/jpg` (such as `image/gif`, `image/svg+xml`, or `text/html`), the system must return HTTP `400` with JSON `{ error: "Desteklenmeyen dosya türü." }`.
- When `POST /api/admin/image-from-url` fetches a remote response whose body is `0` bytes or exceeds `10 MB`, the system must abort/reject and return HTTP `400` with JSON `{ error: "Dosya boş." }` or `{ error: "Dosya 10 MB sınırını aşıyor." }`.

## Out of scope

- Server-side image decoding, resizing, or re-encoding (cropping is performed client-side in the admin image modal before uploading to `POST /api/admin/upload`).
- Automatic deletion of orphaned image files when a single image is removed from `product.images` without deleting the whole product.
- Any changes to public storefront routes.

## Context / notes

- Relevant existing files: `server/catalog-store.js` (`saveUploadedImage`, `MIME_EXTENSIONS`), `server/catalog-middleware.js` (`handleAdminRequest`, `createCatalogMiddleware`), and `src/server/catalog-api.test.js`.
- Note on existing test in `src/server/catalog-api.test.js`: the existing `"accepts image uploads into the product slug directory"` test currently asserts `expect(json.path).toBe("ornek-urun/ana-gorsel.png")`. Because uploaded filenames now include a unique suffix (`ornek-urun/ana-gorsel-<suffix>.png`), update that assertion in `src/server/catalog-api.test.js` to match `/^ornek-urun\/ana-gorsel-[a-z0-9]+\.png$/` while still verifying the saved file's contents on disk.
- For unit/integration testability in `src/server/catalog-api.test.js`, `POST /api/admin/image-from-url` can be tested against a local ephemeral Node `http.createServer` instance started inside the test file (matching how `startServer` is already tested in `src/server/catalog-api.test.js`), avoiding external internet calls during Vitest runs.
