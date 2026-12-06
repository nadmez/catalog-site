export const API_CATALOG_PATH = "/data/catalog.json";
export const ADMIN_SESSION_PATH = "/api/admin/session";
export const ADMIN_LOGIN_PATH = "/api/admin/login";
export const ADMIN_LOGOUT_PATH = "/api/admin/logout";
export const ADMIN_CATALOG_PATH = "/api/admin/catalog";
export const ADMIN_SITE_SETTINGS_PATH = "/api/admin/site-settings";
export const ADMIN_RESET_PATH = "/api/admin/reset";
export const ADMIN_CATEGORIES_PATH = "/api/admin/categories";
export const ADMIN_ATTRIBUTES_PATH = "/api/admin/attributes";
export const ADMIN_PRODUCTS_PATH = "/api/admin/products";
export const ADMIN_UPLOAD_PATH = "/api/admin/upload";
export const ADMIN_IMAGE_FROM_URL_PATH = "/api/admin/image-from-url";

const DEFAULT_API_BASE_URL = "http://localhost:4173";

export function adminCategoryPath(id) {
  return `${ADMIN_CATEGORIES_PATH}/${id}`;
}

export function adminProductPath(id) {
  return `${ADMIN_PRODUCTS_PATH}/${id}`;
}

export function adminAttributePath(slug) {
  return `${ADMIN_ATTRIBUTES_PATH}/${encodeURIComponent(slug)}`;
}

export function getApiBaseUrl(env = import.meta.env) {
  const raw = env?.VITE_API_BASE_URL;
  if (typeof raw !== "string") return DEFAULT_API_BASE_URL;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_API_BASE_URL;
  return trimmed.replace(/\/+$/, "") || DEFAULT_API_BASE_URL;
}

export function apiUrl(path, env = import.meta.env) {
  const base = getApiBaseUrl(env);
  const normalizedPath = String(path).replace(/^\/+/, "");
  return `${base}/${normalizedPath}`;
}
