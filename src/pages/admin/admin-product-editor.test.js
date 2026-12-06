import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminProductEditorPage from "@/pages/admin/AdminProductEditorPage";
import { createSampleCatalog } from "@/data/sample-catalog";

function ok(data) {
  return { ok: true, status: 200, text: async () => JSON.stringify(data) };
}
function fail(message, status = 400) {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify({ error: message }),
  };
}
function mockCatalog(catalog, handler) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, options = {}) => {
      const method = options.method || "GET";
      if (method === "GET") return ok(catalog);
      if (handler) {
        const result = await handler(String(url), options, method);
        if (result) return result;
      }
      return ok(catalog);
    });
}
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location-path">{location.pathname}</p>;
}
function renderEditor(route) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path="/admin/urunler/yeni"
            element={<AdminProductEditorPage />}
          />
          <Route
            path="/admin/urunler/:id"
            element={<AdminProductEditorPage />}
          />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
function parsedCalls(fetchMock, method, urlPart) {
  return fetchMock.mock.calls
    .filter(
      ([url, opts]) =>
        String(url).includes(urlPart) && (opts?.method || "GET") === method
    )
    .map(([url, opts]) => ({
      url: String(url),
      body: opts?.body ? JSON.parse(opts.body) : undefined,
    }));
}
function hasIcon(button) {
  return button.querySelector("svg") !== null;
}
function openFormSection(scope, name) {
  const trigger = within(scope).getByRole("button", { name });
  if (trigger.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(trigger);
  }
  return trigger.closest("section");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("admin product editor page", () => {
  it("renders a dedicated create page with all fields and icons for Görsel ekle, Sil, Terim ekle and Ürünü kaydet", async () => {
    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Yeni ürün" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Listeye dön" })).toHaveAttribute(
      "href",
      "/admin/urunler"
    );
    expect(
      screen.queryByRole("link", { name: "Ürüne Git" })
    ).not.toBeInTheDocument();
    const form = screen.getByTestId("admin-product-form");
    openFormSection(form, "Görseller");
    openFormSection(form, "Öne çıkanlar");
    openFormSection(form, "Teknik bilgiler");
    openFormSection(form, "Nitelikler");
    expect(within(form).getByTestId("admin-product-name")).toHaveValue("");
    expect(within(form).getByTestId("admin-product-slug")).toBeInTheDocument();
    expect(
      within(form).getByTestId("admin-product-variable")
    ).toBeInTheDocument();
    expect(within(form).getByTestId("admin-product-price")).toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-upload")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-image-url")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByRole("button", { name: "URL ekle" })
    ).not.toBeInTheDocument();

    const addImage = within(form).getByTestId("admin-product-add-image");
    expect(addImage).toHaveTextContent("Görsel ekle");
    expect(hasIcon(addImage)).toBe(true);
    expect(addImage).toBeDisabled();
    expect(
      within(form).getByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).toBeInTheDocument();
    const save = within(form).getByTestId("admin-product-save");
    expect(save).toHaveTextContent("Ürünü kaydet");
    expect(hasIcon(save)).toBe(true);
    const addTerm = within(form).getByRole("button", { name: "Terim ekle" });
    expect(addTerm.querySelector("svg")).toHaveClass("lucide-tag-plus");
    const silButtons = within(form).getAllByRole("button", { name: "Sil" });
    expect(silButtons.length).toBeGreaterThan(0);
    for (const button of silButtons) expect(hasIcon(button)).toBe(true);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/admin/urunler/yeni"
    );
  });

  it("collapses every form section except Temel Bilgiler and links Ürüne Git to the shop product", async () => {
    mockCatalog(createSampleCatalog());
    const created = renderEditor("/admin/urunler/yeni");
    const newForm = await screen.findByTestId("admin-product-form");
    const sectionNames = [
      "Temel Bilgiler",
      "Kategoriler",
      "Görseller",
      "Öne çıkanlar",
      "Açıklama",
      "Teknik bilgiler",
      "Nitelikler",
    ];

    for (const name of sectionNames) {
      const trigger = within(newForm).getByRole("button", { name });
      const icon = trigger.querySelector("svg");
      expect(trigger).toHaveClass("justify-between");
      expect(icon).toHaveClass("lucide-chevron-down");
      expect(trigger.lastElementChild).toBe(icon);
    }

    const basics = within(newForm).getByRole("button", {
      name: "Temel Bilgiler",
    });
    expect(basics).toHaveAttribute("aria-expanded", "true");
    const basicsSection = basics.closest("section");
    expect(
      within(basicsSection).getByTestId("admin-product-price")
    ).toBeVisible();
    expect(
      within(basicsSection).getByRole("checkbox", { name: "Stokta" })
    ).toBeVisible();
    expect(
      within(newForm).queryByRole("button", { name: /Fiyat ve stok/i })
    ).not.toBeInTheDocument();

    const images = within(newForm).getByRole("button", { name: "Görseller" });
    expect(images).toHaveAttribute("aria-expanded", "false");
    expect(
      within(newForm).queryByTestId("admin-product-add-image")
    ).not.toBeInTheDocument();
    fireEvent.click(images);
    expect(images).toHaveAttribute("aria-expanded", "true");
    expect(
      within(images.closest("section")).getByTestId("admin-product-add-image")
    ).toBeInTheDocument();

    fireEvent.click(within(newForm).getByTestId("admin-product-variable"));
    const variants = within(newForm).getByRole("button", {
      name: "Varyasyonlar",
    });
    expect(variants).toHaveAttribute("aria-expanded", "false");
    expect(
      within(newForm).queryByTestId("admin-generate-variants")
    ).not.toBeInTheDocument();
    created.unmount();

    renderEditor("/admin/urunler/102");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ürünü düzenle" })
    ).toBeInTheDocument();
    const shopLink = screen.getByRole("link", { name: "Ürüne Git" });
    const listLink = screen.getByRole("link", { name: "Listeye dön" });
    expect(shopLink).toHaveAttribute("href", "/urun/minimalist-seri-urun-02");
    expect(
      shopLink.compareDocumentPosition(listLink) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("shows a centered delete icon on a product image only while that image is hovered", async () => {
    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/101");
    const form = await screen.findByTestId("admin-product-form");
    openFormSection(form, "Görseller");
    const tiles = within(form).getAllByTestId("admin-product-image");
    expect(tiles.length).toBeGreaterThan(0);

    const tile = tiles[0];
    const remove = within(tile).getByRole("button", { name: "Sil" });
    expect(remove).not.toHaveTextContent(/\S/);
    expect(remove.querySelector("svg")).toHaveClass("lucide-trash-2");
    expect(remove).toHaveClass(
      "absolute",
      "opacity-0",
      "group-hover:opacity-100"
    );
    expect(tile).toHaveClass("group", "relative");
    expect(tile.querySelector("img")).toBeInTheDocument();
  });

  it("shows Açıklama as its own title, a regular Toplu uygula button, and icons on add actions", async () => {
    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");
    const form = await screen.findByTestId("admin-product-form");
    openFormSection(form, "Açıklama");
    openFormSection(form, "Öne çıkanlar");
    openFormSection(form, "Teknik bilgiler");

    const description = within(form).getByRole("button", { name: "Açıklama" });
    const format = within(form).getByRole("button", { name: "Başlık" });
    expect(description).toHaveClass("text-sm", "font-medium");
    expect(description.parentElement).not.toBe(format.parentElement);

    expect(format.querySelector("svg")).toHaveClass("lucide-heading-2");
    for (const name of ["Başlık", "Kalın", "Liste", "Paragraf"]) {
      expect(within(form).getByRole("button", { name })).toHaveClass(
        "cursor-pointer",
        "hover:bg-stone-200"
      );
    }
    expect(
      within(form).getByRole("button", { name: "Kalın" }).querySelector("svg")
    ).toHaveClass("lucide-bold");
    expect(
      within(form).getByRole("button", { name: "Liste" }).querySelector("svg")
    ).toHaveClass("lucide-list");
    expect(
      within(form)
        .getByRole("button", { name: "Paragraf" })
        .querySelector("svg")
    ).toHaveClass("lucide-pilcrow");
    const preview = within(form).getByTestId("admin-description-preview");
    expect(preview.querySelector("svg")).toHaveClass("lucide-eye");
    expect(preview).toHaveClass(
      "ml-auto",
      "cursor-pointer",
      "hover:bg-stone-100"
    );
    expect(preview.parentElement).not.toBe(format.parentElement);
    expect(preview.parentElement).toHaveClass("w-full");
    fireEvent.click(preview);
    expect(preview).toHaveTextContent("Düzenle");
    expect(preview.querySelector("svg")).toHaveClass("lucide-pencil");

    const madde = within(form).getByRole("button", { name: "Madde ekle" });
    const satir = within(form).getByRole("button", { name: "Satır ekle" });
    expect(madde.querySelector("svg")).toHaveClass("lucide-list-plus");
    expect(satir.querySelector("svg")).toHaveClass(
      "lucide-between-horizontal-start"
    );
    expect(madde.querySelector("svg").getAttribute("class")).not.toBe(
      satir.querySelector("svg").getAttribute("class")
    );

    fireEvent.click(within(form).getByTestId("admin-product-variable"));
    openFormSection(form, "Varyasyonlar");
    const apply = within(form).getByRole("button", { name: "Toplu uygula" });
    expect(apply).toHaveClass(
      "inline-flex",
      "rounded-md",
      "border",
      "bg-white",
      "px-3",
      "py-2",
      "text-sm"
    );
  });

  it("uses one title style for Ad, Kısa ad, Stok kodu, Ürün tipi, Kategoriler, Açıklama, Teknik bilgiler, Nitelikler and Terimler", async () => {
    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");
    const form = await screen.findByTestId("admin-product-form");
    const titleClass = ["text-sm", "font-medium"];
    for (const name of [
      "Ad",
      "Kısa ad",
      "Stok kodu",
      "Ürün tipi",
      "Kategoriler",
      "Açıklama",
      "Teknik bilgiler",
      "Nitelikler",
    ]) {
      expect(within(form).getByText(name)).toHaveClass(...titleClass);
    }
    fireEvent.click(within(form).getByTestId("admin-product-variable"));
    openFormSection(form, "Varyasyonlar");
    expect(
      within(form).getByRole("columnheader", { name: "Terimler" })
    ).toHaveClass(...titleClass, "normal-case", "text-stone-900");
  });

  it("prefills Minimalist Seri Ürün 02 on its dedicated page and PUTs to 102", async () => {
    const fetchMock = mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/102");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ürünü düzenle" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("admin-product-name")).toHaveValue(
      "Minimalist Seri Ürün 02"
    );
    expect(screen.getByTestId("admin-product-slug")).toHaveValue(
      "minimalist-seri-urun-02"
    );
    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => {
      const puts = parsedCalls(fetchMock, "PUT", "/api/admin/products/");
      expect(puts).toHaveLength(1);
      expect(puts[0].url).toBe("http://localhost:4173/api/admin/products/102");
      expect(puts[0].body.name).toBe("Minimalist Seri Ürün 02");
    });
    expect(
      await screen.findByTestId("admin-product-message")
    ).toHaveTextContent("Ürün kaydedildi.");
    expect(screen.getByTestId("admin-product-toast")).toHaveTextContent(
      "Ürün Başarıyla Kaydedildi"
    );
    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/admin/urunler/102"
    );
  });

  it("creates with POST then navigates to the created product page where a second save PUTs", async () => {
    const catalog = createSampleCatalog();
    const fetchMock = mockCatalog(catalog, async (url, options, method) => {
      if (
        method === "POST" &&
        url === "http://localhost:4173/api/admin/products"
      ) {
        const body = JSON.parse(options.body);
        catalog.products = [
          ...catalog.products,
          { ...body, id: 999, variants: body.variants || [] },
        ];
        return ok(catalog);
      }
      return null;
    });
    renderEditor("/admin/urunler/yeni");
    await screen.findByTestId("admin-product-form");
    fireEvent.change(screen.getByTestId("admin-product-name"), {
      target: { value: "Yeni Deneme Ürün" },
    });
    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => {
      const posts = parsedCalls(fetchMock, "POST", "/api/admin/products");
      expect(posts).toHaveLength(1);
      expect(posts[0].body.slug).toBe("yeni-deneme-urun");
    });
    await waitFor(() =>
      expect(screen.getByTestId("location-path")).toHaveTextContent(
        "/admin/urunler/999"
      )
    );
    expect(screen.getByTestId("admin-product-toast")).toHaveTextContent(
      "Ürün Başarıyla Kaydedildi"
    );
    expect(screen.getByTestId("admin-product-name")).toHaveValue(
      "Yeni Deneme Ürün"
    );
    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => {
      const puts = parsedCalls(fetchMock, "PUT", "/api/admin/products/");
      expect(puts).toHaveLength(1);
      expect(puts[0].url).toBe("http://localhost:4173/api/admin/products/999");
    });
    expect(parsedCalls(fetchMock, "POST", "/api/admin/products")).toHaveLength(
      1
    );
  });

  it("generates exactly 2 variant rows from Siyah, Beyaz and Orta (M)", async () => {
    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");
    const form = await screen.findByTestId("admin-product-form");
    fireEvent.click(screen.getByTestId("admin-product-variable"));
    openFormSection(form, "Nitelikler");
    openFormSection(form, "Varyasyonlar");
    fireEvent.click(screen.getByRole("checkbox", { name: "Siyah" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Beyaz" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Orta (M)" }));
    fireEvent.click(screen.getByTestId("admin-generate-variants"));
    expect(screen.getAllByTestId("admin-variant-row")).toHaveLength(2);
  });

  it("shows the save error on the page and shows Ürün bulunamadı for a missing id", async () => {
    mockCatalog(createSampleCatalog(), async (url, options, method) => {
      if (method === "POST") return fail("Ürün kaydedilemedi.");
      return null;
    });
    const first = renderEditor("/admin/urunler/yeni");
    await screen.findByTestId("admin-product-form");
    fireEvent.change(screen.getByTestId("admin-product-name"), {
      target: { value: "Hata Ürün" },
    });
    fireEvent.click(screen.getByTestId("admin-product-save"));
    expect(
      await screen.findByTestId("admin-product-message")
    ).toHaveTextContent("Ürün kaydedilemedi.");
    first.unmount();

    mockCatalog(createSampleCatalog());
    renderEditor("/admin/urunler/9999");
    expect(await screen.findByText("Ürün bulunamadı.")).toBeInTheDocument();
  });
});
