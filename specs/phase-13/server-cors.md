# Server CORS for the Split API Origin

## Summary

The Node catalog server must return CORS headers only for allowlisted frontend origins and must answer preflight requests before authentication, so a frontend served from a different origin can read catalogue and admin API responses (including error responses and the image filename header) from the API server.

## Scope

Covers one coherent behaviour: origin allowlisting, CORS response headers, and `OPTIONS` preflight handling in `server/catalog-middleware.js` for `/api/...` routes and `/data/catalog.json`. Split from Phase 13 alongside the frontend base-URL work in `specs/phase-13/frontend-api-base-url.md`. Frontend URL construction is covered only by that companion spec, not this one.

## Acceptance criteria

- The system must read the CORS allowlist from the `CORS_ORIGIN` environment variable as a comma-separated list of origins, evaluated when `createCatalogMiddleware` is called in `server/catalog-middleware.js`.
- The system must default the allowlist to exactly `http://localhost:5173` when `CORS_ORIGIN` is unset, empty, or whitespace-only.
- The system must trim whitespace around each comma-separated `CORS_ORIGIN` entry and must ignore empty entries (for example `" http://localhost:5173 , https://shop.example.com ,"` must allowlist exactly `http://localhost:5173` and `https://shop.example.com`).
- The system must treat an origin as allowlisted only on an exact string match with an allowlist entry, with no wildcard substitution and no prefix or subdomain matching.
- When a request to an `/api/...` route carries an `Origin` header that exactly matches an allowlist entry, the system must set `Access-Control-Allow-Origin` to that exact request origin value.
- When a request to `/data/catalog.json` carries an `Origin` header that exactly matches an allowlist entry, the system must set `Access-Control-Allow-Origin` to that exact request origin value.
- When a request carries an allowlisted `Origin`, the system must set `Access-Control-Allow-Credentials: true` on the response.
- When a request carries an allowlisted `Origin`, the system must set `Vary: Origin` on the response.
- When a request carries an allowlisted `Origin`, the system must set `Access-Control-Expose-Headers: X-Image-Filename` on the response so `adminFetchImageFromUrl` can read that header cross-origin.
- When a request carries an allowlisted `Origin`, the system must never set `Access-Control-Allow-Origin` to `*`.
- When an `OPTIONS` request to a path starting with `/api/` carries an allowlisted `Origin`, the system must return HTTP `204` before any authentication check, even when the request has no admin session cookie.
- When an `OPTIONS` request to `/data/catalog.json` carries an allowlisted `Origin`, the system must return HTTP `204`.
- When an `OPTIONS` request to an unknown path under `/api/` carries an allowlisted `Origin`, the system must still return HTTP `204` instead of the usual `404` JSON response.
- A `204` preflight response must carry `Access-Control-Allow-Origin` set to the exact request origin.
- A `204` preflight response must carry `Access-Control-Allow-Credentials: true`.
- A `204` preflight response must carry `Vary: Origin`.
- A `204` preflight response must carry an `Access-Control-Allow-Methods` header that includes each of `GET`, `POST`, `PUT`, `DELETE`, and `OPTIONS`.
- A `204` preflight response must carry an `Access-Control-Allow-Headers` header that includes `Content-Type`.
- A `204` preflight response must have an empty response body.
- When a `GET /data/catalog.json` request with an allowlisted `Origin` succeeds with HTTP `200`, the response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename`.
- When an admin JSON request with an allowlisted `Origin` succeeds (for example `GET /api/admin/session` or an authenticated `GET /api/admin/catalog`), the response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename`.
- When `POST /api/admin/image-from-url` with an allowlisted `Origin` succeeds with HTTP `200`, the binary image response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename` alongside its existing `Content-Type` and `X-Image-Filename` headers.
- When an admin request with an allowlisted `Origin` fails authentication with HTTP `401`, the JSON error response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename`.
- When an admin request with an allowlisted `Origin` targets an unknown admin route and fails with HTTP `404`, the JSON error response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename`.
- When a request with an allowlisted `Origin` fails on the server with HTTP `500` (for example when the catalogue file cannot be created for `GET /data/catalog.json`), the JSON error response must carry `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and `Access-Control-Expose-Headers: X-Image-Filename`.
- When `POST /api/admin/login` with an allowlisted `Origin` succeeds, the response must keep its existing `Set-Cookie` session header with `SameSite=Strict` unchanged while also carrying the CORS headers above.
- `.env.example` must document `CORS_ORIGIN=http://localhost:5173` on its own line.

## Edge cases and error handling

- When a request carries an `Origin` that is not on the allowlist (for example `https://evil.example.com`), the system must not set `Access-Control-Allow-Origin` on the response.
- When a request carries an `Origin` that is not on the allowlist, the system must not set `Access-Control-Allow-Credentials`, `Vary: Origin`, or `Access-Control-Expose-Headers` on the response for that origin.
- When an `OPTIONS` request to an `/api/...` route or `/data/catalog.json` carries an `Origin` that is not on the allowlist, the system must not short-circuit it as a preflight and must not return the preflight `204` response; it must be handled by the existing routing and authentication behaviour.
- When a request carries no `Origin` header, the system must not set any `Access-Control-*` header and must not set `Vary: Origin`, so existing non-CORS callers and server tests observe unchanged responses.
- When an `OPTIONS` request carries no `Origin` header, the system must not short-circuit it as a preflight; it must be handled by the existing routing and authentication behaviour.
- When an `OPTIONS` request with an allowlisted `Origin` targets a path outside `/api/` and `/data/catalog.json` (for example `/assets/example/main.webp` or `/`), the system must not short-circuit it as a preflight and must leave the existing handling for that path unchanged.
- When `CORS_ORIGIN` lists multiple origins and a request origin matches the second entry, the system must reflect that second entry exactly in `Access-Control-Allow-Origin` and must not reflect the first entry.
- When `CORS_ORIGIN` is set to a single origin without any comma (for example `https://shop.example.com`), the system must allowlist exactly that one origin and must no longer allowlist the default `http://localhost:5173`.

## Out of scope

- Any change to the session cookie name, attributes, or lifetime in `server/auth.js`, including its `SameSite=Strict` attribute.
- Any change to admin authentication, password handling, route paths, route methods, request or response JSON shapes, or HTTP status codes for non-preflight requests.
- Any change to the frontend API base URL, endpoint path constants, or fetch call sites (covered by `specs/phase-13/frontend-api-base-url.md`).
- Serving product image files from the API server or changing how `/assets/...` files are resolved; assets stay on the frontend.
- Wildcard (`*`), regular-expression, or subdomain-pattern origin matching; only exact allowlist matches are supported.
- Changing the listen address or port handling in `server/index.js`.
- Removing or bypassing the Vite dev catalog middleware registered in `vite.config.mjs`.

## Context / notes

- Relevant existing files: `server/catalog-middleware.js` (`createCatalogMiddleware`, `sendJson`, `sendFile`, `handleAdminRequest`, `handleImageFromUrl`), `server/index.js` (default `PORT` of `4173`), `server/auth.js` (`sessionCookie`, intentionally unchanged), `src/admin/api.js` (`adminFetchImageFromUrl` reads `X-Image-Filename`), and `.env.example`.
- The middleware is constructed in two places with the same factory: `server/index.js` for the standalone API server and `vite.config.mjs` for the Vite dev server, so reading `CORS_ORIGIN` inside `createCatalogMiddleware` covers both.
- Server behaviour is exercised through the existing Vitest integration setup in `src/server/catalog-api.test.js`, which builds the middleware with `createCatalogMiddleware({ catalogPath, assetsDir, serveStatic: true, distDir })`, listens on an ephemeral port, and issues real `fetch` calls with custom headers; CORS cases can set `process.env.CORS_ORIGIN` before constructing the middleware and pass an `Origin` header through the existing request helper.
- Header assertions should use `response.headers.get(...)` on those Vitest integration responses, asserting exact header values and `null` for headers that must be absent.
