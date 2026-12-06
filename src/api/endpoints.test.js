import { describe, expect, it } from "vitest";
import {
  ADMIN_ATTRIBUTES_PATH,
  ADMIN_CATALOG_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_IMAGE_FROM_URL_PATH,
  ADMIN_LOGIN_PATH,
  ADMIN_LOGOUT_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_RESET_PATH,
  ADMIN_SESSION_PATH,
  ADMIN_SITE_SETTINGS_PATH,
  ADMIN_UPLOAD_PATH,
  API_CATALOG_PATH,
  adminAttributePath,
  adminCategoryPath,
  adminProductPath,
  apiUrl,
  getApiBaseUrl,
} from "./endpoints.js";

describe("src/api/endpoints.js path constants", () => {
  it("exports every catalogue and admin path with its exact value", () => {
    expect(API_CATALOG_PATH).toBe("/data/catalog.json");
    expect(ADMIN_SESSION_PATH).toBe("/api/admin/session");
    expect(ADMIN_LOGIN_PATH).toBe("/api/admin/login");
    expect(ADMIN_LOGOUT_PATH).toBe("/api/admin/logout");
    expect(ADMIN_CATALOG_PATH).toBe("/api/admin/catalog");
    expect(ADMIN_SITE_SETTINGS_PATH).toBe("/api/admin/site-settings");
    expect(ADMIN_RESET_PATH).toBe("/api/admin/reset");
    expect(ADMIN_CATEGORIES_PATH).toBe("/api/admin/categories");
    expect(ADMIN_ATTRIBUTES_PATH).toBe("/api/admin/attributes");
    expect(ADMIN_PRODUCTS_PATH).toBe("/api/admin/products");
    expect(ADMIN_UPLOAD_PATH).toBe("/api/admin/upload");
    expect(ADMIN_IMAGE_FROM_URL_PATH).toBe("/api/admin/image-from-url");
  });
});

describe("admin resource path helpers", () => {
  it("builds category paths from the given id", () => {
    expect(adminCategoryPath(2)).toBe("/api/admin/categories/2");
    expect(adminCategoryPath(1)).toBe("/api/admin/categories/1");
  });

  it("builds product paths from the given id", () => {
    expect(adminProductPath(102)).toBe("/api/admin/products/102");
    expect(adminProductPath(101)).toBe("/api/admin/products/101");
  });

  it("builds attribute paths from the given slug", () => {
    expect(adminAttributePath("renk")).toBe("/api/admin/attributes/renk");
  });

  it("URI-encodes an attribute slug exactly once", () => {
    expect(adminAttributePath("renk testi")).toBe(
      "/api/admin/attributes/renk%20testi"
    );
    expect(adminAttributePath("a/b")).toBe("/api/admin/attributes/a%2Fb");
    // A literal '%' is encoded once to %25, not left as a pre-formed escape.
    expect(adminAttributePath("100%")).toBe("/api/admin/attributes/100%25");
  });
});

describe("getApiBaseUrl", () => {
  it("falls back to http://localhost:4173 when env is missing", () => {
    expect(getApiBaseUrl()).toBe("http://localhost:4173");
    expect(getApiBaseUrl(undefined)).toBe("http://localhost:4173");
    expect(getApiBaseUrl({})).toBe("http://localhost:4173");
    expect(getApiBaseUrl({ VITE_API_BASE_URL: undefined })).toBe(
      "http://localhost:4173"
    );
  });

  it("returns a configured VITE_API_BASE_URL", () => {
    expect(
      getApiBaseUrl({ VITE_API_BASE_URL: "https://api.example.com" })
    ).toBe("https://api.example.com");
  });

  it("falls back when VITE_API_BASE_URL is empty or whitespace-only", () => {
    expect(getApiBaseUrl({ VITE_API_BASE_URL: "" })).toBe(
      "http://localhost:4173"
    );
    expect(getApiBaseUrl({ VITE_API_BASE_URL: "   " })).toBe(
      "http://localhost:4173"
    );
    expect(getApiBaseUrl({ VITE_API_BASE_URL: " \t\n " })).toBe(
      "http://localhost:4173"
    );
  });

  it("falls back when VITE_API_BASE_URL is not a string", () => {
    expect(getApiBaseUrl({ VITE_API_BASE_URL: 4173 })).toBe(
      "http://localhost:4173"
    );
    expect(getApiBaseUrl({ VITE_API_BASE_URL: null })).toBe(
      "http://localhost:4173"
    );
    expect(getApiBaseUrl({ VITE_API_BASE_URL: true })).toBe(
      "http://localhost:4173"
    );
  });

  it("trims surrounding whitespace from a configured base URL", () => {
    expect(
      getApiBaseUrl({ VITE_API_BASE_URL: "  https://api.example.com  " })
    ).toBe("https://api.example.com");
  });

  it("strips trailing slash characters from a configured base URL", () => {
    expect(getApiBaseUrl({ VITE_API_BASE_URL: "http://localhost:4173/" })).toBe(
      "http://localhost:4173"
    );
    expect(
      getApiBaseUrl({ VITE_API_BASE_URL: "https://api.example.com///" })
    ).toBe("https://api.example.com");
  });
});

describe("apiUrl", () => {
  it("joins a configured base URL and a path with exactly one slash", () => {
    expect(
      apiUrl("/api/admin/catalog", {
        VITE_API_BASE_URL: "http://localhost:4173/",
      })
    ).toBe("http://localhost:4173/api/admin/catalog");
    expect(
      apiUrl("/api/admin/catalog", {
        VITE_API_BASE_URL: "https://api.example.com/",
      })
    ).toBe("https://api.example.com/api/admin/catalog");
    expect(
      apiUrl("/data/catalog.json", {
        VITE_API_BASE_URL: "https://api.example.com///",
      })
    ).toBe("https://api.example.com/data/catalog.json");
  });

  it("uses the default base URL when env is omitted", () => {
    expect(apiUrl("/data/catalog.json")).toBe(
      "http://localhost:4173/data/catalog.json"
    );
    expect(apiUrl("/api/admin/catalog")).toBe(
      "http://localhost:4173/api/admin/catalog"
    );
  });

  it("uses the default base URL for a blank configured value", () => {
    expect(apiUrl("/api/admin/catalog", { VITE_API_BASE_URL: "   " })).toBe(
      "http://localhost:4173/api/admin/catalog"
    );
    expect(apiUrl("/api/admin/catalog", { VITE_API_BASE_URL: "" })).toBe(
      "http://localhost:4173/api/admin/catalog"
    );
  });

  it("joins a path without a leading slash with exactly one slash", () => {
    expect(
      apiUrl("api/admin/catalog", {
        VITE_API_BASE_URL: "https://api.example.com/",
      })
    ).toBe("https://api.example.com/api/admin/catalog");
  });
});
