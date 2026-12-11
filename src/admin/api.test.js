import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSampleCatalog } from "@/data/sample-catalog";

const mockGetIdToken = vi.fn();
const mockFirebase = {
  auth: {
    currentUser: {
      uid: "admin-uid",
      getIdToken: mockGetIdToken,
    },
  },
  getRtdbUrl: vi.fn(
    () => "https://demo-default-rtdb.europe-west1.firebasedatabase.app"
  ),
};

vi.mock("@/lib/firebase", () => mockFirebase);

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(data),
    json: async () => data,
  };
}

describe("src/admin/api.js (Firebase RTDB adapter)", () => {
  beforeEach(() => {
    mockFirebase.auth.currentUser = {
      uid: "admin-uid",
      getIdToken: mockGetIdToken,
    };
    mockGetIdToken.mockResolvedValue("fake-id-token");
    mockFirebase.getRtdbUrl.mockReturnValue(
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app"
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mockGetIdToken.mockReset();
  });

  it("reads GET /api/admin/catalog directly from RTDB /catalog.json", async () => {
    const sample = createSampleCatalog();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(sample));

    const { adminFetch } = await import("@/admin/api");
    const result = await adminFetch("/api/admin/catalog");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app/catalog.json",
      { cache: "no-store" }
    );
    expect(result).toEqual(sample);
  });

  it("validates and PATCHes RTDB atomically on POST /api/admin/categories", async () => {
    const sample = createSampleCatalog();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, opts = {}) => {
        if ((opts.method || "GET") === "GET") return jsonResponse(sample);
        return jsonResponse({});
      });

    const { adminFetch } = await import("@/admin/api");
    const updated = await adminFetch("/api/admin/categories", {
      method: "POST",
      body: { name: "Yeni Kategori" },
    });

    expect(updated.categories.some((c) => c.slug === "yeni-kategori")).toBe(
      true
    );
    const patchCall = fetchMock.mock.calls.find(
      ([, opts]) => opts?.method === "PATCH"
    );
    expect(patchCall).toBeDefined();
    expect(patchCall[0]).toBe(
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app/.json?auth=fake-id-token"
    );
    const patchBody = JSON.parse(patchCall[1].body);
    expect(patchBody.catalogVersion).toBe(updated.version);
    expect(patchBody.catalog.version).toBe(updated.version);
    expect(
      patchBody.catalog.categories.some((c) => c.slug === "yeni-kategori")
    ).toBe(true);
  });

  it("supports PUT and DELETE on categories, attributes, and products", async () => {
    const sample = createSampleCatalog();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, opts = {}) => {
      if ((opts.method || "GET") === "GET") return jsonResponse(sample);
      return jsonResponse({});
    });

    const { adminFetch } = await import("@/admin/api");

    const afterCatUpdate = await adminFetch("/api/admin/categories/1", {
      method: "PUT",
      body: { name: "Güncel Kategori" },
    });
    expect(afterCatUpdate.categories.find((c) => c.id === 1)?.name).toBe(
      "Güncel Kategori"
    );

    const afterCatDelete = await adminFetch("/api/admin/categories/6", {
      method: "DELETE",
    });
    expect(afterCatDelete.categories.some((c) => c.id === 6)).toBe(false);

    const afterAttrAdd = await adminFetch("/api/admin/attributes", {
      method: "POST",
      body: { name: "Stil", terms: [{ name: "Modern" }] },
    });
    expect(afterAttrAdd.attributes.some((a) => a.slug === "stil")).toBe(true);

    const afterAttrUpdate = await adminFetch("/api/admin/attributes/renk", {
      method: "PUT",
      body: { name: "Gövde Rengi", slug: "renk" },
    });
    expect(
      afterAttrUpdate.attributes.find((a) => a.slug === "renk")?.name
    ).toBe("Gövde Rengi");

    const afterAttrDelete = await adminFetch("/api/admin/attributes/boyut", {
      method: "DELETE",
    });
    expect(afterAttrDelete.attributes.some((a) => a.slug === "boyut")).toBe(
      false
    );

    const afterProdAdd = await adminFetch("/api/admin/products", {
      method: "POST",
      body: { name: "Yeni Ürün", priceMin: 500, priceMax: 500, inStock: true },
    });
    expect(afterProdAdd.products.some((p) => p.slug === "yeni-urun")).toBe(
      true
    );

    const afterProdUpdate = await adminFetch("/api/admin/products/101", {
      method: "PUT",
      body: { name: "Güncel Ürün 01" },
    });
    expect(afterProdUpdate.products.find((p) => p.id === 101)?.name).toBe(
      "Güncel Ürün 01"
    );

    const afterProdDelete = await adminFetch("/api/admin/products/101", {
      method: "DELETE",
    });
    expect(afterProdDelete.products.some((p) => p.id === 101)).toBe(false);
  });

  it("handles PUT /api/admin/catalog, PUT /api/admin/site-settings, and POST /api/admin/reset", async () => {
    const sample = createSampleCatalog();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, opts = {}) => {
      if ((opts.method || "GET") === "GET") return jsonResponse(sample);
      return jsonResponse({});
    });

    const { adminFetch } = await import("@/admin/api");

    const putCatalog = await adminFetch("/api/admin/catalog", {
      method: "PUT",
      body: { ...sample, products: [] },
    });
    expect(putCatalog.products).toHaveLength(0);

    const putSettings = await adminFetch("/api/admin/site-settings", {
      method: "PUT",
      body: { ...sample.siteSettings, siteName: "Yeni Mağaza" },
    });
    expect(putSettings.siteSettings.siteName).toBe("Yeni Mağaza");

    const resetEmpty = await adminFetch("/api/admin/reset", {
      method: "POST",
      body: { mode: "empty" },
    });
    expect(resetEmpty.products).toHaveLength(0);
    expect(resetEmpty.categories).toHaveLength(0);

    const resetSample = await adminFetch("/api/admin/reset", {
      method: "POST",
      body: { mode: "sample" },
    });
    expect(resetSample.products.length).toBeGreaterThan(0);
  });

  it("throws status 400 without PATCHing when validation fails", async () => {
    const sample = createSampleCatalog();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(sample));

    const { adminFetch } = await import("@/admin/api");
    await expect(
      adminFetch("/api/admin/categories", {
        method: "POST",
        body: { name: "" },
      })
    ).rejects.toMatchObject({ status: 400 });

    const patchCalls = fetchMock.mock.calls.filter(
      ([, opts]) => opts?.method === "PATCH"
    );
    expect(patchCalls).toHaveLength(0);
  });

  it("throws status 401 when no Firebase user is signed in during a mutation", async () => {
    mockFirebase.auth.currentUser = null;
    const sample = createSampleCatalog();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(sample));

    const { adminFetch } = await import("@/admin/api");
    await expect(
      adminFetch("/api/admin/reset", {
        method: "POST",
        body: { mode: "empty" },
      })
    ).rejects.toMatchObject({ status: 401 });
  });
});
