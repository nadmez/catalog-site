# Frontend API Base URL and Endpoint Paths

## Summary

All catalogue and admin API calls from the frontend must target a configurable API server base URL instead of same-origin relative paths, with every API path string centralised in one new module so the frontend and the Node API server can run as separate processes on different origins.

## Scope

Covers one coherent behaviour: resolving the API base URL and API paths on the frontend, and routing the existing catalogue fetch, `adminFetch`, and `adminFetchImageFromUrl` calls through them. Split from Phase 13 alongside the server CORS behaviour in `specs/phase-13/server-cors.md`. Server-side CORS headers are covered only by that companion spec, not this one.

## Acceptance criteria

- The system must provide a new module `src/api/endpoints.js` that is the only non-test file under `src/` containing the literal API path strings `/data/catalog.json` or any `/api/admin/...` path.
- `src/api/endpoints.js` must export the path constant `API_CATALOG_PATH` with the exact value `"/data/catalog.json"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_SESSION_PATH` with the exact value `"/api/admin/session"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_LOGIN_PATH` with the exact value `"/api/admin/login"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_LOGOUT_PATH` with the exact value `"/api/admin/logout"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_CATALOG_PATH` with the exact value `"/api/admin/catalog"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_SITE_SETTINGS_PATH` with the exact value `"/api/admin/site-settings"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_RESET_PATH` with the exact value `"/api/admin/reset"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_CATEGORIES_PATH` with the exact value `"/api/admin/categories"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_ATTRIBUTES_PATH` with the exact value `"/api/admin/attributes"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_PRODUCTS_PATH` with the exact value `"/api/admin/products"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_UPLOAD_PATH` with the exact value `"/api/admin/upload"`.
- `src/api/endpoints.js` must export the path constant `ADMIN_IMAGE_FROM_URL_PATH` with the exact value `"/api/admin/image-from-url"`.
- `src/api/endpoints.js` must export `adminCategoryPath(id)` returning `"/api/admin/categories/<id>"` for the given id (for example `adminCategoryPath(2)` returns `"/api/admin/categories/2"`).
- `src/api/endpoints.js` must export `adminProductPath(id)` returning `"/api/admin/products/<id>"` for the given id (for example `adminProductPath(102)` returns `"/api/admin/products/102"`).
- `src/api/endpoints.js` must export `adminAttributePath(slug)` returning `"/api/admin/attributes/<slug>"` with the slug URI-encoded exactly once (for example `adminAttributePath("renk")` returns `"/api/admin/attributes/renk"`).
- `src/api/endpoints.js` must export `getApiBaseUrl(env)` returning the value of `env.VITE_API_BASE_URL` when that value is a non-empty, non-whitespace string.
- `getApiBaseUrl(env)` must return `"http://localhost:4173"` when `env` is missing, when `env.VITE_API_BASE_URL` is missing, when it is not a string, or when it is empty or whitespace-only.
- `getApiBaseUrl(env)` must trim surrounding whitespace from a configured `VITE_API_BASE_URL` value.
- `getApiBaseUrl(env)` must strip trailing `/` characters from a configured `VITE_API_BASE_URL` value (for example `"http://localhost:4173/"` and `"https://api.example.com///"` must yield values with no trailing slash).
- `src/api/endpoints.js` must export `apiUrl(path, env)` returning `getApiBaseUrl(env)` joined to `path` with exactly one `/` between them (for example `apiUrl("/api/admin/catalog", { VITE_API_BASE_URL: "http://localhost:4173/" })` returns `"http://localhost:4173/api/admin/catalog"`).
- `apiUrl(path, env)` must use `"http://localhost:4173"` as the base when `env` is omitted and no `VITE_API_BASE_URL` is configured in `import.meta.env`.
- `apiUrl(path, env)` must accept an optional second `env` argument so tests can pass a plain object such as `{ VITE_API_BASE_URL: "https://api.example.com/" }` and observe the joined URL without changing global environment state.
- `catalogQueryOptions()` in `src/hooks/use-products.js` must fetch `apiUrl(API_CATALOG_PATH)` as the request URL.
- `catalogQueryOptions()` must keep passing `{ cache: "no-store" }` as the fetch options for the catalogue request.
- `catalogQueryOptions()` must keep returning `queryKey: ["catalog"]` and `staleTime: Infinity`, and must keep throwing an error containing the HTTP status when the catalogue response is not ok.
- `adminFetch(path, options)` in `src/admin/api.js` must call `fetch` with `apiUrl(path)` as the request URL, so a caller passing `ADMIN_CATALOG_PATH` produces a fetch to `"http://localhost:4173/api/admin/catalog"` under the default base URL.
- `adminFetch` must preserve its existing method, `credentials: "include"`, header, JSON-body, and `FormData`-body handling when the URL becomes absolute.
- `adminFetch` must preserve its existing error behaviour of throwing an error with the response status and parsed response data when the response is not ok.
- `adminFetchImageFromUrl(url)` in `src/admin/api.js` must call `fetch` with `apiUrl(ADMIN_IMAGE_FROM_URL_PATH)` as the request URL.
- `adminFetchImageFromUrl` must keep sending `POST` with `credentials: "include"`, a JSON body of `{ url }`, and a `Content-Type: application/json` header.
- `adminFetchImageFromUrl` must keep reading the `X-Image-Filename` response header and the response `Content-Type` when building the returned `File`.
- Every existing admin call site must pass an exported path constant or helper from `src/api/endpoints.js` to `adminFetch` instead of a raw string literal: `AdminAuthGate.js` (session, logout), `AdminLoginPage.js` (login), `AdminDashboardPage.js` (catalog, reset), `AdminCategoriesPage.js` (categories collection and `adminCategoryPath`), `AdminAttributesPage.js` (attributes collection and `adminAttributePath`), `AdminProductsPage.js` (products collection and `adminProductPath`), `AdminProductForm.js` (`adminAttributePath`, products collection and `adminProductPath`), `AdminImageModal.js` (upload), `use-admin-settings-form.js` (site-settings), and `use-admin-catalog.js` (catalog).
- Existing Vitest assertions that require an exact relative admin URL must be updated to expect the default absolute URL: `src/pages/admin/admin-categories.test.js`, `src/pages/admin/admin-attributes.test.js`, `src/pages/admin/admin-products.test.js`, and `src/pages/admin/admin-product-editor.test.js` must assert URLs such as `"http://localhost:4173/api/admin/categories/2"` (equivalently `apiUrl(adminCategoryPath(2))` imported from `src/api/endpoints.js`) instead of `"/api/admin/categories/2"`.
- Existing Vitest fetch mocks that match an admin URL by exact equality must be updated to the default absolute URL: the `url === "/api/admin/products"` checks in `src/pages/admin/admin-products.test.js` and `src/pages/admin/admin-product-editor.test.js`, and the `String(url) === "/api/admin/site-settings"` checks in `src/pages/admin/admin-settings.test.js`, must compare against the `apiUrl(...)` result for the corresponding constant.
- The catalogue fetch assertion in `src/hooks/phase-3-hooks-and-preview.test.js` must expect `apiUrl(API_CATALOG_PATH)` ( `"http://localhost:4173/data/catalog.json"` under the default base URL) instead of `` `${import.meta.env.BASE_URL}data/catalog.json` ``.
- A new Vitest test file for `src/api/endpoints.js` (for example `src/api/endpoints.test.js`, following the existing `src/**/*.test.js` convention) must cover the fallback base URL, a configured base URL, trailing-slash trimming, and `apiUrl` joining.
- `.env.example` must document `VITE_API_BASE_URL=http://localhost:4173` on its own line.

## Edge cases and error handling

- When `VITE_API_BASE_URL` is unset, the system must request `http://localhost:4173/data/catalog.json` for the catalogue and `http://localhost:4173/api/admin/...` for admin calls, matching the default `PORT` of `4173` in `server/index.js`.
- When `VITE_API_BASE_URL` is an empty string, the system must fall back to `http://localhost:4173` instead of producing a relative or root-relative request URL.
- When `VITE_API_BASE_URL` contains only whitespace, the system must fall back to `http://localhost:4173`.
- When `VITE_API_BASE_URL` ends with one or more `/` characters, the system must produce request URLs with exactly one `/` between the base and the path and no double slashes.
- When `adminAttributePath` receives a slug containing characters that require encoding (for example a space or `/`), the system must return the path with that slug passed through `encodeURIComponent` exactly once.
- When the catalogue fetch returns a non-ok response, the system must keep rejecting with an error whose message contains the HTTP status, exactly as before this change.
- When an admin request returns a non-ok response, the system must keep throwing the parsed server error message with the response status attached, exactly as before this change.

## Out of scope

- Server-side CORS response headers and preflight handling (covered by `specs/phase-13/server-cors.md`).
- Any change to `resolveAssetUrl` or `handleImageError` in `src/utils/image-url.js`; product image URLs must keep resolving to `${import.meta.env.BASE_URL}assets/<relative-path>` on the frontend origin.
- Any change to `fetchLocalAssetFile` in `src/admin/api.js`; it must keep fetching the exact `assetUrl` argument it is given, unchanged and same-origin with the frontend.
- Any change to where uploaded image files are written on the server (`CATALOG_ASSETS_DIR` handling) or to how `/assets/...` files are served.
- Any change to the session cookie name, attributes, or lifetime, including its `SameSite=Strict` attribute.
- Removing or bypassing the Vite dev catalog middleware registered in `vite.config.mjs`; it stays in place even though the UI no longer calls it.
- Changing React Query keys, `staleTime`, pagination, filtering, sorting, or any catalogue indexing behaviour in `src/hooks/use-products.js` beyond the fetch URL.

## Context / notes

- Relevant existing files: `src/api/endpoints.js` (new), `src/hooks/use-products.js` (`catalogQueryOptions`), `src/admin/api.js` (`adminFetch`, `adminFetchImageFromUrl`, `fetchLocalAssetFile`), `src/admin/use-admin-catalog.js`, `src/utils/image-url.js` (`resolveAssetUrl`, intentionally unchanged), `server/index.js` (default `PORT` of `4173`), and `.env.example`.
- Admin call sites to update: `src/components/admin/AdminAuthGate.js`, `src/components/admin/AdminProductForm.js`, `src/components/admin/AdminImageModal.js`, `src/pages/admin/AdminLoginPage.js`, `src/pages/admin/AdminDashboardPage.js`, `src/pages/admin/AdminCategoriesPage.js`, `src/pages/admin/AdminAttributesPage.js`, `src/pages/admin/AdminProductsPage.js`, and `src/pages/admin/use-admin-settings-form.js`.
- Existing tests whose fetch mocks match with `includes("/api/admin/...")` (for example in `src/components/admin/admin-image-modal.test.js` and `src/pages/admin/admin-panel.test.js`) keep passing unchanged because the absolute URL still contains that substring; only exact-equality assertions listed in the acceptance criteria need updating.
- Vite only exposes environment variables prefixed with `VITE_` to frontend code, which is why the variable is named `VITE_API_BASE_URL`; the value is read through `import.meta.env`.
- Tests for this spec use the existing Vitest + Testing Library setup (`src/**/*.test.js`) with `fetch` stubbed via `vi.spyOn(globalThis, "fetch")`, matching `src/hooks/phase-3-hooks-and-preview.test.js` and the admin page test files.
