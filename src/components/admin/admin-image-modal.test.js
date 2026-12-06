import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminProductEditorPage from "@/pages/admin/AdminProductEditorPage";
import { createSampleCatalog } from "@/data/sample-catalog";

const origCreateObjectURL = URL.createObjectURL;
const origRevokeObjectURL = URL.revokeObjectURL;
const origPointerEvent = globalThis.PointerEvent;
const origSetPointerCapture = HTMLElement.prototype.setPointerCapture;
const origReleasePointerCapture = HTMLElement.prototype.releasePointerCapture;
const origImgSrcDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "src"
);
const origNaturalWidthDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "naturalWidth"
);
const origNaturalHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "naturalHeight"
);
const origCompleteDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "complete"
);
const origGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

let mockImageSize = { width: 1200, height: 1800 };
let createObjectURLSpy;
let revokeObjectURLSpy;
let drawImageCalls;
let toBlobCalls;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function binaryImageResponse(
  bytes = "binary-image-content",
  mimeType = "image/webp",
  filename = "ornek-gorsel.webp"
) {
  return new Response(new Blob([bytes], { type: mimeType }), {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "X-Image-Filename": filename,
    },
  });
}

function mimeFromAssetPath(assetUrl) {
  if (/\.png(\?|$)/i.test(assetUrl)) return "image/png";
  if (/\.jpe?g(\?|$)/i.test(assetUrl)) return "image/jpeg";
  return "image/webp";
}

function mockAdminFetch(catalog, handler) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, options = {}) => {
      const url = String(input);
      const method = (options.method || "GET").toUpperCase();

      if (handler) {
        const custom = await handler(url, options, method);
        if (custom) return custom;
      }

      if (method === "GET" && url.includes("/api/admin/catalog")) {
        return jsonResponse(catalog);
      }

      if (method === "GET" && url.includes("/assets/")) {
        const filename = url.split("/").pop() || "yerel.webp";
        return binaryImageResponse(
          "local-asset-bytes",
          mimeFromAssetPath(url),
          filename
        );
      }

      if (method === "POST" && url.includes("/api/admin/image-from-url")) {
        return binaryImageResponse(
          "proxied-remote-bytes",
          "image/jpeg",
          "uzak-gorsel.jpg"
        );
      }

      if (method === "POST" && url.includes("/api/admin/upload")) {
        const slug =
          options.body instanceof FormData
            ? options.body.get("productSlug") || "urun"
            : "urun";
        return jsonResponse({ path: `${slug}/yuklenen-a1b2c3.webp` });
      }

      return jsonResponse(catalog);
    });
}

async function productForm() {
  const form = await screen.findByTestId("admin-product-form");
  const images = within(form).getByRole("button", { name: "Görseller" });
  if (images.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(images);
  }
  return form;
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
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function matchingCalls(fetchMock, method, urlPart) {
  return fetchMock.mock.calls.filter(
    ([url, opts]) =>
      String(url).includes(urlPart) &&
      (opts?.method || "GET").toUpperCase() === method
  );
}

function createSizedFile(name, mimeType, sizeBytes) {
  const file = new File([new Uint8Array(16)], name, { type: mimeType });
  Object.defineProperty(file, "size", {
    value: sizeBytes,
    configurable: true,
  });
  return file;
}

function dragWithPointer(element, from, to) {
  fireEvent.pointerDown(element, {
    clientX: from.x,
    clientY: from.y,
    button: 0,
    buttons: 1,
    pointerId: 1,
  });
  fireEvent.pointerMove(element, {
    clientX: to.x,
    clientY: to.y,
    button: 0,
    buttons: 1,
    pointerId: 1,
  });
  fireEvent.pointerUp(element, {
    clientX: to.x,
    clientY: to.y,
    button: 0,
    buttons: 0,
    pointerId: 1,
  });
}

function expectCenteredPortraitCropBox(cropBox) {
  expect(cropBox.style.left).toMatch(/%$/);
  expect(cropBox.style.top).toMatch(/%$/);
  expect(cropBox.style.width).toMatch(/%$/);
  expect(cropBox.style.height).toMatch(/%$/);
  expect(parseFloat(cropBox.style.left)).toBeCloseTo(0, 1);
  expect(parseFloat(cropBox.style.top)).toBeCloseTo(16.67, 1);
  expect(parseFloat(cropBox.style.width)).toBeCloseTo(100, 1);
  expect(parseFloat(cropBox.style.height)).toBeCloseTo(66.67, 1);
}

beforeEach(() => {
  mockImageSize = { width: 1200, height: 1800 };
  drawImageCalls = [];
  toBlobCalls = [];

  let objectUrlSeq = 0;
  createObjectURLSpy = vi.fn(() => {
    objectUrlSeq += 1;
    return `blob:http://localhost/mock-image-${objectUrlSeq}`;
  });
  revokeObjectURLSpy = vi.fn();
  URL.createObjectURL = createObjectURLSpy;
  URL.revokeObjectURL = revokeObjectURLSpy;

  const needsPointerShim =
    !globalThis.PointerEvent ||
    (() => {
      try {
        const probe = new globalThis.PointerEvent("pointerdown", {
          clientX: 7,
          pointerId: 3,
        });
        return probe.clientX !== 7 || probe.pointerId !== 3;
      } catch {
        return true;
      }
    })();

  if (needsPointerShim) {
    class MockPointerEvent extends MouseEvent {
      constructor(type, params = {}) {
        super(type, params);
        this.pointerId = params.pointerId ?? 1;
        this.pointerType = params.pointerType ?? "mouse";
      }
    }
    globalThis.PointerEvent = MockPointerEvent;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => {};
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {};
  }

  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", {
    configurable: true,
    get() {
      return this._mockNaturalWidth ?? mockImageSize.width;
    },
  });
  Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", {
    configurable: true,
    get() {
      return this._mockNaturalHeight ?? mockImageSize.height;
    },
  });
  Object.defineProperty(HTMLImageElement.prototype, "complete", {
    configurable: true,
    get() {
      return true;
    },
  });
  if (origImgSrcDescriptor?.set) {
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      get() {
        return origImgSrcDescriptor.get.call(this);
      },
      set(value) {
        origImgSrcDescriptor.set.call(this, value);
        if (value) {
          queueMicrotask(() => {
            this.dispatchEvent(new Event("load"));
          });
        }
      },
    });
  }

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function mockStageRect() {
      const stageWidth = mockImageSize.width * 0.2;
      const stageHeight = mockImageSize.height * 0.2;
      if (
        this.dataset?.testid === "admin-image-crop-stage" ||
        this.dataset?.testid === "admin-image-preview"
      ) {
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          width: stageWidth,
          height: stageHeight,
          right: stageWidth,
          bottom: stageHeight,
          toJSON: () => ({}),
        };
      }
      if (this.dataset?.testid === "admin-image-crop-box") {
        const left = ((parseFloat(this.style.left) || 0) / 100) * stageWidth;
        const top = ((parseFloat(this.style.top) || 0) / 100) * stageHeight;
        const width = ((parseFloat(this.style.width) || 0) / 100) * stageWidth;
        const height =
          ((parseFloat(this.style.height) || 0) / 100) * stageHeight;
        return {
          x: left,
          y: top,
          left,
          top,
          width,
          height,
          right: left + width,
          bottom: top + height,
          toJSON: () => ({}),
        };
      }
      return origGetBoundingClientRect.call(this);
    }
  );

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function mock2dContext(contextType) {
      if (contextType !== "2d") return null;
      const canvasEl = this;
      return {
        canvas: canvasEl,
        imageSmoothingEnabled: true,
        imageSmoothingQuality: "high",
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn((...args) => {
          drawImageCalls.push({
            args,
            canvasWidth: canvasEl.width,
            canvasHeight: canvasEl.height,
          });
        }),
      };
    }
  );

  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    function mockToBlob(callback, mimeType = "image/png", quality) {
      toBlobCalls.push({
        mimeType,
        quality,
        canvasWidth: this.width,
        canvasHeight: this.height,
      });
      callback(new Blob(["cropped-image-bytes"], { type: mimeType }));
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  URL.createObjectURL = origCreateObjectURL;
  URL.revokeObjectURL = origRevokeObjectURL;
  globalThis.PointerEvent = origPointerEvent;
  HTMLElement.prototype.setPointerCapture = origSetPointerCapture;
  HTMLElement.prototype.releasePointerCapture = origReleasePointerCapture;

  if (origImgSrcDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "src",
      origImgSrcDescriptor
    );
  }
  if (origNaturalWidthDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "naturalWidth",
      origNaturalWidthDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.naturalWidth;
  }
  if (origNaturalHeightDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "naturalHeight",
      origNaturalHeightDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.naturalHeight;
  }
  if (origCompleteDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "complete",
      origCompleteDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.complete;
  }
});

describe("AdminImageModal and AdminProductForm image workflow", () => {
  it("disables Görsel ekle with helper text while derived slug is empty and enables it once name or slug is valid", async () => {
    mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");

    const form = await productForm();
    const imagesSection = within(form)
      .getByRole("button", { name: "Görseller" })
      .closest("section");

    expect(
      within(form).queryByTestId("admin-product-upload")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-image-url")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByRole("button", { name: "URL ekle" })
    ).not.toBeInTheDocument();

    const addButton = within(imagesSection).getByTestId(
      "admin-product-add-image"
    );
    expect(addButton).toHaveTextContent("Görsel ekle");
    expect(addButton.querySelector("svg")).not.toBeNull();
    expect(addButton).toBeDisabled();
    expect(
      within(imagesSection).getByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "!!!" },
    });
    expect(addButton).toBeDisabled();
    expect(
      within(imagesSection).getByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "Mat Siyah Ürün" },
    });
    expect(addButton).not.toBeDisabled();
    expect(
      within(imagesSection).queryByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).not.toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-slug"), {
      target: { value: "---" },
    });
    expect(addButton).toBeDisabled();

    fireEvent.change(within(form).getByTestId("admin-product-slug"), {
      target: { value: "ozel-urun-kodu" },
    });
    expect(addButton).not.toBeDisabled();
  });

  it("opens Görsel ekle with preview, config, and footer regions, placeholder helper text, and disabled Görseli kaydet", async () => {
    mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    const imagesSection = within(form)
      .getByRole("button", { name: "Görseller" })
      .closest("section");

    expect(
      within(form).queryByTestId("admin-product-upload")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-image-url")
    ).not.toBeInTheDocument();

    const addButton = within(imagesSection).getByTestId(
      "admin-product-add-image"
    );
    expect(addButton).toHaveTextContent("Görsel ekle");
    expect(addButton.querySelector("svg")).not.toBeNull();
    expect(addButton).not.toBeDisabled();

    fireEvent.click(addButton);

    const modal = await screen.findByTestId("admin-image-modal");
    expect(modal).toHaveAttribute("role", "dialog");
    expect(
      within(modal).getByRole("heading", { name: "Görsel ekle" })
    ).toBeInTheDocument();

    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    expect(previewPane.contains(configPane)).toBe(false);
    expect(previewPane.contains(footer)).toBe(false);
    expect(configPane.contains(previewPane)).toBe(false);
    expect(configPane.contains(footer)).toBe(false);
    expect(footer.contains(previewPane)).toBe(false);
    expect(footer.contains(configPane)).toBe(false);

    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();
    expect(previewPane.textContent.trim().length).toBeGreaterThan(0);

    const fileInput = within(configPane).getByTestId("admin-image-file-input");
    expect(fileInput).toHaveAttribute("type", "file");
    expect(fileInput).toHaveAttribute(
      "accept",
      ".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg"
    );

    expect(
      within(configPane).getByTestId("admin-image-url-input")
    ).toBeInTheDocument();
    const urlLoadButton = within(configPane).getByTestId(
      "admin-image-url-load"
    );
    expect(urlLoadButton).toHaveTextContent("URL'den yükle");
    expect(urlLoadButton.querySelector("svg")).not.toBeNull();

    expect(
      within(configPane).getByTestId("admin-image-crop-toggle")
    ).toBeInTheDocument();

    expect(
      within(footer).getByRole("button", { name: "Vazgeç" })
    ).toBeInTheDocument();
    const saveButton = within(footer).getByTestId("admin-image-save");
    expect(saveButton).toHaveTextContent("Görseli kaydet");
    expect(saveButton.querySelector("svg")).not.toBeNull();
    expect(saveButton).toBeDisabled();
  });

  it("previews local .webp/.png/.jpg/.jpeg files without calling upload yet, toggles 1:1 crop state, and revokes replaced object URLs", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");
    const fileInput = within(configPane).getByTestId("admin-image-file-input");

    const webpFile = new File(["webp-bytes"], "urun.webp", {
      type: "image/webp",
    });
    fireEvent.change(fileInput, { target: { files: [webpFile] } });

    expect(
      await within(previewPane).findByTestId("admin-image-preview")
    ).toBeInTheDocument();
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );

    const cropToggle = within(configPane).getByTestId(
      "admin-image-crop-toggle"
    );
    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    const cropBox = await within(cropStage).findByTestId(
      "admin-image-crop-box"
    );
    const zoomInput = within(configPane).getByTestId("admin-image-zoom");
    const applyButton = within(configPane).getByTestId(
      "admin-image-crop-apply"
    );
    const resetButton = within(configPane).getByTestId(
      "admin-image-crop-reset"
    );
    const saveButton = within(footer).getByTestId("admin-image-save");

    expect(cropToggle).toBeChecked();
    expect(cropStage).toHaveAttribute("data-crop-enabled", "true");
    expect(cropStage).toHaveAttribute("data-crop-applied", "false");
    expectCenteredPortraitCropBox(cropBox);
    expect(zoomInput).toHaveAttribute("aria-label", "Yakınlaştır");
    expect(zoomInput).not.toBeDisabled();
    expect(applyButton).toHaveTextContent("Uygula");
    expect(applyButton).not.toBeDisabled();
    expect(resetButton).toHaveTextContent("Sıfırla");
    expect(resetButton).not.toBeDisabled();
    expect(saveButton).not.toBeDisabled();

    fireEvent.click(cropToggle);
    expect(cropToggle).not.toBeChecked();
    expect(cropStage).toHaveAttribute("data-crop-enabled", "false");
    expect(
      within(previewPane).queryByTestId("admin-image-crop-box")
    ).not.toBeInTheDocument();
    expect(zoomInput).toBeDisabled();
    expect(applyButton).toBeDisabled();
    expect(resetButton).toBeDisabled();

    const exactTenMbJpeg = createSizedFile(
      "sinirda.jpeg",
      "image/jpeg",
      10 * 1024 * 1024
    );
    fireEvent.change(fileInput, { target: { files: [exactTenMbJpeg] } });

    await waitFor(() => {
      expect(cropToggle).toBeChecked();
    });
    expect(cropStage).toHaveAttribute("data-crop-enabled", "true");
    expect(cropStage).toHaveAttribute("data-crop-applied", "false");
    expectCenteredPortraitCropBox(
      await within(cropStage).findByTestId("admin-image-crop-box")
    );
    expect(zoomInput).not.toBeDisabled();
    expect(applyButton).not.toBeDisabled();
    expect(resetButton).not.toBeDisabled();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith(
      "blob:http://localhost/mock-image-1"
    );
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
  });

  it("loads a remote http(s) image via POST /api/admin/image-from-url into the preview without uploading yet", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    fireEvent.change(within(configPane).getByTestId("admin-image-url-input"), {
      target: { value: "https://cdn.ornek.com/gorsel/armatur.png" },
    });
    fireEvent.click(within(configPane).getByTestId("admin-image-url-load"));

    expect(
      await within(previewPane).findByTestId("admin-image-preview")
    ).toBeInTheDocument();

    const proxyCalls = matchingCalls(
      fetchMock,
      "POST",
      "/api/admin/image-from-url"
    );
    expect(proxyCalls).toHaveLength(1);
    expect(JSON.parse(proxyCalls[0][1].body)).toEqual({
      url: "https://cdn.ornek.com/gorsel/armatur.png",
    });
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
    expect(
      within(configPane).getByTestId("admin-image-crop-toggle")
    ).toBeChecked();
    expect(within(footer).getByTestId("admin-image-save")).not.toBeDisabled();
  });

  it("uploads the uncropped File/Blob with productSlug when 1:1 kırp is unchecked and appends the saved path in add mode without submitting the product form", async () => {
    const fetchMock = mockAdminFetch(
      createSampleCatalog(),
      async (url, options, method) => {
        if (method === "POST" && url.includes("/api/admin/upload")) {
          return jsonResponse({
            path: "yeni-tezgah-urun/detay-u8v9w0.jpeg",
          });
        }
        return null;
      }
    );
    renderEditor("/admin/urunler/yeni");

    const form = await productForm();
    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "Yeni Tezgah Ürün" },
    });
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const jpegFile = new File(["original-jpeg-payload"], "detay.jpeg", {
      type: "image/jpeg",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [jpegFile] },
    });
    await within(modal).findByTestId("admin-image-preview");

    fireEvent.click(within(configPane).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(within(footer).getByTestId("admin-image-save"));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(toBlobCalls).toHaveLength(0);
    const uploads = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads).toHaveLength(1);
    const formData = uploads[0][1].body;
    expect(formData).toBeInstanceOf(FormData);
    expect(formData.get("productSlug")).toBe("yeni-tezgah-urun");
    const uploadedFile = formData.get("file");
    expect(uploadedFile).toBeInstanceOf(Blob);
    expect(uploadedFile.type).toBe("image/jpeg");
    if (typeof uploadedFile.name === "string") {
      expect(uploadedFile.name.toLowerCase()).toMatch(/\.jpeg$/);
    }

    const tiles = within(form).getAllByTestId("admin-product-image");
    expect(tiles).toHaveLength(1);
    expect(tiles[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining("assets/yeni-tezgah-urun/detay-u8v9w0.jpeg")
    );
    expect(
      matchingCalls(fetchMock, "POST", "/api/admin/products")
    ).toHaveLength(0);
  });

  it("renders a centered movable 1:1 crop rectangle over the full image, moves it with pointer drag and zoom clamping, and crops on direct Görseli kaydet without Uygula", async () => {
    mockImageSize = { width: 1200, height: 1800 };
    let uploadCount = 0;
    const fetchMock = mockAdminFetch(
      createSampleCatalog(),
      async (url, _options, method) => {
        if (method === "POST" && url.includes("/api/admin/upload")) {
          uploadCount += 1;
          return jsonResponse({
            path:
              uploadCount === 1
                ? "klasik-tasarim-urun-01/portre-c1d2e3.webp"
                : "klasik-tasarim-urun-01/dikey-f4g5h6.png",
          });
        }
        return null;
      }
    );
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);

    // 1. At zoom = 1 on 1200x1800 (stage 240x360), crop box starts centered (left 0%, top ~16.67%, width 100%, height ~66.67%)
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal1 = await screen.findByTestId("admin-image-modal");
    const previewPane1 = within(modal1).getByTestId("admin-image-preview-pane");
    const configPane1 = within(modal1).getByTestId("admin-image-config-pane");
    const footer1 = within(modal1).getByTestId("admin-image-modal-footer");

    const webpFile = new File(["webp-portrait"], "portre.webp", {
      type: "image/webp",
    });
    fireEvent.change(
      within(configPane1).getByTestId("admin-image-file-input"),
      { target: { files: [webpFile] } }
    );
    await within(previewPane1).findByTestId("admin-image-preview");

    const cropStage1 = within(previewPane1).getByTestId(
      "admin-image-crop-stage"
    );
    expect(cropStage1).toHaveAttribute("data-crop-enabled", "true");
    expect(cropStage1).toHaveAttribute("data-crop-applied", "false");

    const cropBox1 = await within(cropStage1).findByTestId(
      "admin-image-crop-box"
    );
    expectCenteredPortraitCropBox(cropBox1);

    // Dragging downward by +40px on a 360px-tall stage (+200 source px) moves top from ~16.67% (sy=300) to ~27.78% (sy=500)
    dragWithPointer(cropBox1, { x: 120, y: 100 }, { x: 120, y: 140 });
    expect(parseFloat(cropBox1.style.left)).toBeCloseTo(0, 1);
    expect(parseFloat(cropBox1.style.top)).toBeGreaterThan(16.7);
    expect(parseFloat(cropBox1.style.top)).toBeCloseTo(27.78, 1);

    // Clicking Görseli kaydet directly without clicking Uygula still crops the positioned 1:1 rectangle and uploads it
    fireEvent.click(within(footer1).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(drawImageCalls).toHaveLength(1);
    const [, sx1, sy1, sw1, sh1, dx1, dy1, dw1, dh1] = drawImageCalls[0].args;
    expect(sw1).toBeCloseTo(1200, 0);
    expect(sh1).toBeCloseTo(1200, 0);
    expect(sx1).toBeCloseTo(0, 0);
    expect(sy1).toBeGreaterThan(300);
    expect(sy1).toBeCloseTo(500, 0);
    expect(dx1).toBe(0);
    expect(dy1).toBe(0);
    expect(dw1).toBe(dh1);
    expect(dw1).toBeGreaterThan(0);

    expect(toBlobCalls).toHaveLength(1);
    expect(toBlobCalls[0].mimeType).toBe("image/webp");

    const uploads1 = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads1).toHaveLength(1);
    expect(uploads1[0][1].body.get("productSlug")).toBe(
      "klasik-tasarim-urun-01"
    );
    expect(uploads1[0][1].body.get("file").type).toBe("image/webp");
    expect(uploads1[0][1].body.get("file").size).toBe(
      "cropped-image-bytes".length
    );
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(3);

    // 2. At zoom = 2 on 1200x1800 (cropSize = 600), crop box shrinks to width ~50% & height ~33.33% and drags horizontally & vertically with bounds clamping
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal2 = await screen.findByTestId("admin-image-modal");
    const previewPane2 = within(modal2).getByTestId("admin-image-preview-pane");
    const configPane2 = within(modal2).getByTestId("admin-image-config-pane");
    const footer2 = within(modal2).getByTestId("admin-image-modal-footer");

    const pngFile = new File(["png-portrait"], "dikey.png", {
      type: "image/png",
    });
    fireEvent.change(
      within(configPane2).getByTestId("admin-image-file-input"),
      { target: { files: [pngFile] } }
    );
    await within(previewPane2).findByTestId("admin-image-preview");

    const cropStage2 = within(previewPane2).getByTestId(
      "admin-image-crop-stage"
    );
    const cropBox2 = await within(cropStage2).findByTestId(
      "admin-image-crop-box"
    );
    const zoomInput2 = within(configPane2).getByTestId("admin-image-zoom");

    fireEvent.change(zoomInput2, { target: { value: "2" } });
    expect(parseFloat(cropBox2.style.width)).toBeCloseTo(50, 1);
    expect(parseFloat(cropBox2.style.height)).toBeCloseTo(33.33, 1);

    // Clamping to bottom-right bounds: sx <= 600 (50%), sy <= 1200 (66.67%)
    dragWithPointer(cropBox2, { x: 100, y: 100 }, { x: 600, y: 900 });
    expect(parseFloat(cropBox2.style.left)).toBeCloseTo(50, 1);
    expect(parseFloat(cropBox2.style.top)).toBeCloseTo(66.67, 1);

    // Clamping to top-left bounds: sx >= 0 (0%), sy >= 0 (0%)
    dragWithPointer(cropBox2, { x: 200, y: 300 }, { x: -400, y: -600 });
    expect(parseFloat(cropBox2.style.left)).toBeCloseTo(0, 1);
    expect(parseFloat(cropBox2.style.top)).toBeCloseTo(0, 1);

    // Dragging inside bounds (+50px -> sx = 250, +140px -> sy = 700)
    dragWithPointer(cropBox2, { x: 40, y: 40 }, { x: 90, y: 180 });
    expect(parseFloat(cropBox2.style.left)).toBeCloseTo(20.83, 1);
    expect(parseFloat(cropBox2.style.top)).toBeCloseTo(38.89, 1);

    fireEvent.click(within(footer2).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(drawImageCalls).toHaveLength(2);
    const [, sx2, sy2, sw2, sh2] = drawImageCalls[1].args;
    expect(sw2).toBeCloseTo(600, 0);
    expect(sh2).toBeCloseTo(600, 0);
    expect(sx2).toBeCloseTo(250, 0);
    expect(sy2).toBeCloseTo(700, 0);
    expect(toBlobCalls[1].mimeType).toBe("image/png");
  });

  it("applies the 1:1 crop into the preview on Uygula without uploading yet, hides crop box, and uploads the applied cropped Blob on Görseli kaydet", async () => {
    mockImageSize = { width: 1200, height: 1800 };
    const fetchMock = mockAdminFetch(
      createSampleCatalog(),
      async (url, _options, method) => {
        if (method === "POST" && url.includes("/api/admin/upload")) {
          return jsonResponse({
            path: "klasik-tasarim-urun-01/uygulanmis-k9l8m7.jpeg",
          });
        }
        return null;
      }
    );
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const jpegFile = new File(["raw-jpeg-source-bytes"], "uygula.jpeg", {
      type: "image/jpeg",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [jpegFile] },
    });

    const previewImg = await within(previewPane).findByTestId(
      "admin-image-preview"
    );
    const applyButton = within(configPane).getByTestId(
      "admin-image-crop-apply"
    );
    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    const cropBox = await within(cropStage).findByTestId(
      "admin-image-crop-box"
    );
    const sourceObjectUrl = previewImg.getAttribute("src");

    dragWithPointer(cropBox, { x: 120, y: 100 }, { x: 120, y: 140 });

    fireEvent.click(applyButton);

    await waitFor(() => {
      expect(cropStage).toHaveAttribute("data-crop-applied", "true");
    });

    expect(drawImageCalls).toHaveLength(1);
    const [, sx, sy, sw, sh, dx, dy, dw, dh] = drawImageCalls[0].args;
    expect(sw).toBe(sh);
    expect(sw).toBeCloseTo(1200, 0);
    expect(sx).toBeCloseTo(0, 0);
    expect(sy).toBeGreaterThan(300);
    expect(sy).toBeCloseTo(500, 0);
    expect(dx).toBe(0);
    expect(dy).toBe(0);
    expect(dw).toBe(dh);
    expect(dw).toBeGreaterThan(0);

    expect(toBlobCalls).toHaveLength(1);
    expect(toBlobCalls[0].mimeType).toBe("image/jpeg");

    const croppedPreviewUrl = previewImg.getAttribute("src");
    expect(croppedPreviewUrl).toMatch(/^blob:/);
    expect(croppedPreviewUrl).not.toBe(sourceObjectUrl);
    expect(
      within(modal).queryByTestId("admin-image-crop-box")
    ).not.toBeInTheDocument();
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
    expect(screen.getByTestId("admin-image-modal")).toBeInTheDocument();

    fireEvent.click(within(footer).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(toBlobCalls).toHaveLength(1);
    const uploads = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads).toHaveLength(1);
    const formData = uploads[0][1].body;
    expect(formData.get("productSlug")).toBe("klasik-tasarim-urun-01");
    const uploadedBlob = formData.get("file");
    expect(uploadedBlob).toBeInstanceOf(Blob);
    expect(uploadedBlob.type).toBe("image/jpeg");
    expect(uploadedBlob.size).toBe("cropped-image-bytes".length);
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(3);
  });

  it("resets zoom and re-centers crop box on Sıfırla both before and after Uygula, restoring the original source image and revoking the applied crop URL", async () => {
    mockImageSize = { width: 1200, height: 1800 };
    mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const webpFile = new File(["webp-reset-source"], "sifirla.webp", {
      type: "image/webp",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [webpFile] },
    });

    const previewImg = await within(previewPane).findByTestId(
      "admin-image-preview"
    );
    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    const cropBoxBefore = await within(cropStage).findByTestId(
      "admin-image-crop-box"
    );
    const zoomInput = within(configPane).getByTestId("admin-image-zoom");
    const applyButton = within(configPane).getByTestId(
      "admin-image-crop-apply"
    );
    const resetButton = within(configPane).getByTestId(
      "admin-image-crop-reset"
    );
    const originalSourceUrl = previewImg.getAttribute("src");

    // 1. Before Uygula: zoom + drag away from center, then Sıfırla
    fireEvent.change(zoomInput, { target: { value: "2" } });
    dragWithPointer(cropBoxBefore, { x: 100, y: 100 }, { x: 150, y: 180 });
    expect(parseFloat(cropBoxBefore.style.width)).toBeCloseTo(50, 1);

    fireEvent.click(resetButton);
    expect(Number(zoomInput.value)).toBe(1);
    expect(cropStage).toHaveAttribute("data-crop-applied", "false");
    expect(previewImg).toHaveAttribute("src", originalSourceUrl);
    expectCenteredPortraitCropBox(
      within(cropStage).getByTestId("admin-image-crop-box")
    );

    // 2. After Uygula: Sıfırla remains enabled, revokes applied crop URL, restores original source image, and brings back centered crop box
    fireEvent.change(zoomInput, { target: { value: "2" } });
    dragWithPointer(
      within(cropStage).getByTestId("admin-image-crop-box"),
      { x: 100, y: 100 },
      { x: 140, y: 170 }
    );
    fireEvent.click(applyButton);

    await waitFor(() => {
      expect(cropStage).toHaveAttribute("data-crop-applied", "true");
    });

    const appliedCropUrl = previewImg.getAttribute("src");
    expect(appliedCropUrl).not.toBe(originalSourceUrl);
    expect(
      within(modal).queryByTestId("admin-image-crop-box")
    ).not.toBeInTheDocument();
    expect(resetButton).not.toBeDisabled();

    fireEvent.click(resetButton);

    const restoredCropBox = await within(cropStage).findByTestId(
      "admin-image-crop-box"
    );
    expect(revokeObjectURLSpy).toHaveBeenCalledWith(appliedCropUrl);
    expect(previewImg).toHaveAttribute("src", originalSourceUrl);
    expect(cropStage).toHaveAttribute("data-crop-applied", "false");
    expect(cropStage).toHaveAttribute("data-crop-enabled", "true");
    expect(Number(zoomInput.value)).toBe(1);
    expectCenteredPortraitCropBox(restoredCropBox);

    // Saving after Sıfırla crops the centered 1x square (sx=0, sy=300, sw=1200, sh=1200)
    const callsBeforeSave = drawImageCalls.length;
    fireEvent.click(within(footer).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(drawImageCalls).toHaveLength(callsBeforeSave + 1);
    const [, sxFinal, syFinal, swFinal, shFinal] =
      drawImageCalls[drawImageCalls.length - 1].args;
    expect(sxFinal).toBeCloseTo(0, 0);
    expect(syFinal).toBeCloseTo(300, 0);
    expect(swFinal).toBeCloseTo(1200, 0);
    expect(shFinal).toBeCloseTo(1200, 0);
  });

  it("clears applied crop preview back to original source image, hides crop box, and disables zoom, Uygula, and Sıfırla when 1:1 kırp is unchecked", async () => {
    mockImageSize = { width: 1200, height: 1800 };
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const pngFile = new File(
      ["original-uncropped-png-data"],
      "orijinal-kaynak.png",
      { type: "image/png" }
    );
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [pngFile] },
    });

    const previewImg = await within(previewPane).findByTestId(
      "admin-image-preview"
    );
    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    await within(cropStage).findByTestId("admin-image-crop-box");
    const originalSourceUrl = previewImg.getAttribute("src");

    const cropToggle = within(configPane).getByTestId(
      "admin-image-crop-toggle"
    );
    const zoomInput = within(configPane).getByTestId("admin-image-zoom");
    const applyButton = within(configPane).getByTestId(
      "admin-image-crop-apply"
    );
    const resetButton = within(configPane).getByTestId(
      "admin-image-crop-reset"
    );

    fireEvent.click(applyButton);
    await waitFor(() => {
      expect(cropStage).toHaveAttribute("data-crop-applied", "true");
    });
    const appliedCropUrl = previewImg.getAttribute("src");
    expect(appliedCropUrl).not.toBe(originalSourceUrl);

    // Unchecking 1:1 kırp clears applied crop preview, restores original source image, hides crop box, and disables zoom/Uygula/Sıfırla
    fireEvent.click(cropToggle);

    expect(cropToggle).not.toBeChecked();
    expect(
      within(modal).queryByTestId("admin-image-crop-box")
    ).not.toBeInTheDocument();
    expect(previewImg).toHaveAttribute("src", originalSourceUrl);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith(appliedCropUrl);
    expect(cropStage).toHaveAttribute("data-crop-enabled", "false");
    expect(cropStage).toHaveAttribute("data-crop-applied", "false");
    expect(zoomInput).toBeDisabled();
    expect(applyButton).toBeDisabled();
    expect(resetButton).toBeDisabled();

    // Saving now uploads the original uncropped source File/Blob rather than the discarded crop
    fireEvent.click(within(footer).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(toBlobCalls).toHaveLength(1);
    const uploads = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads).toHaveLength(1);
    const uploadedFile = uploads[0][1].body.get("file");
    expect(uploadedFile).toBeInstanceOf(Blob);
    expect(uploadedFile.type).toBe("image/png");
    expect(uploadedFile.size).toBe("original-uncropped-png-data".length);
  });

  it("opens Görseli düzenle on tile overlay click (local /assets/ vs external proxy), replaces images[i] in place, and deletes on Sil without opening modal", async () => {
    const catalog = createSampleCatalog();
    const product102 = catalog.products.find((item) => item.id === 102);
    product102.images = [
      "minimalist-seri-urun-02/main.webp",
      "https://picsum.photos/seed/dis-kaynak/800/800",
    ];

    let uploadCallIndex = 0;
    const fetchMock = mockAdminFetch(catalog, async (url, _options, method) => {
      if (method === "POST" && url.includes("/api/admin/upload")) {
        uploadCallIndex += 1;
        return jsonResponse({
          path:
            uploadCallIndex === 1
              ? "minimalist-seri-urun-02/main-yeni-111aaa.webp"
              : "minimalist-seri-urun-02/dis-yeni-222bbb.jpg",
        });
      }
      return null;
    });

    renderEditor("/admin/urunler/102");
    const form = await productForm();
    const initialTiles = within(form).getAllByTestId("admin-product-image");
    expect(initialTiles).toHaveLength(2);

    // Edit tile 0 (relative local path): loads from /assets/..., does NOT call image-from-url, replaces index 0 in place
    fireEvent.click(
      within(initialTiles[0]).getByRole("button", { name: "Görseli düzenle" })
    );

    const editModal0 = await screen.findByTestId("admin-image-modal");
    expect(editModal0).toHaveAttribute("role", "dialog");
    expect(
      within(editModal0).getByRole("heading", { name: "Görseli düzenle" })
    ).toBeInTheDocument();

    const preview0 = await within(
      within(editModal0).getByTestId("admin-image-preview-pane")
    ).findByTestId("admin-image-preview");
    expect(
      matchingCalls(fetchMock, "POST", "/api/admin/image-from-url")
    ).toHaveLength(0);
    const fetchedLocalAsset =
      matchingCalls(
        fetchMock,
        "GET",
        "/assets/minimalist-seri-urun-02/main.webp"
      ).length > 0;
    const previewHasLocalAsset = (preview0.getAttribute("src") || "").includes(
      "/assets/minimalist-seri-urun-02/main.webp"
    );
    expect(fetchedLocalAsset || previewHasLocalAsset).toBe(true);

    const save0 = within(editModal0).getByTestId("admin-image-save");
    await waitFor(() => expect(save0).not.toBeDisabled());
    fireEvent.click(within(editModal0).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(save0);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const tilesAfterEdit0 = within(form).getAllByTestId("admin-product-image");
    expect(tilesAfterEdit0).toHaveLength(2);
    expect(tilesAfterEdit0[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/main-yeni-111aaa.webp"
      )
    );
    expect(tilesAfterEdit0[1].querySelector("img")).toHaveAttribute(
      "src",
      "https://picsum.photos/seed/dis-kaynak/800/800"
    );
    expect(
      matchingCalls(fetchMock, "PUT", "/api/admin/products/")
    ).toHaveLength(0);

    // Edit tile 1 (external http(s) URL): proxies through POST /api/admin/image-from-url and replaces index 1 in place
    fireEvent.click(
      within(tilesAfterEdit0[1]).getByRole("button", {
        name: "Görseli düzenle",
      })
    );

    const editModal1 = await screen.findByTestId("admin-image-modal");
    expect(
      within(editModal1).getByRole("heading", { name: "Görseli düzenle" })
    ).toBeInTheDocument();
    await within(
      within(editModal1).getByTestId("admin-image-preview-pane")
    ).findByTestId("admin-image-preview");

    const proxyCalls = matchingCalls(
      fetchMock,
      "POST",
      "/api/admin/image-from-url"
    );
    expect(proxyCalls).toHaveLength(1);
    expect(JSON.parse(proxyCalls[0][1].body)).toEqual({
      url: "https://picsum.photos/seed/dis-kaynak/800/800",
    });

    const save1 = within(editModal1).getByTestId("admin-image-save");
    await waitFor(() => expect(save1).not.toBeDisabled());
    fireEvent.click(within(editModal1).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(save1);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const tilesAfterEdit1 = within(form).getAllByTestId("admin-product-image");
    expect(tilesAfterEdit1).toHaveLength(2);
    expect(tilesAfterEdit1[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/main-yeni-111aaa.webp"
      )
    );
    expect(tilesAfterEdit1[1].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/dis-yeni-222bbb.jpg"
      )
    );

    // Clicking Sil inside the hover overlay removes the image without opening any dialog
    fireEvent.click(
      within(tilesAfterEdit1[0]).getByRole("button", { name: "Sil" })
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const remainingTiles = within(form).getAllByTestId("admin-product-image");
    expect(remainingTiles).toHaveLength(1);
    expect(remainingTiles[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/dis-yeni-222bbb.jpg"
      )
    );
  });

  it("shows role=alert errors for disallowed file formats, files over 10 MB, and empty or non-http(s) URLs without loading preview or calling fetch", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");
    const fileInput = within(configPane).getByTestId("admin-image-file-input");

    const disallowedFiles = [
      new File(["gif89a"], "anim.gif", { type: "image/gif" }),
      new File(["<svg></svg>"], "icon.svg", { type: "image/svg+xml" }),
      new File(["avif"], "photo.avif", { type: "image/avif" }),
      new File(["%PDF"], "doc.pdf", { type: "application/pdf" }),
    ];

    for (const invalidFile of disallowedFiles) {
      fireEvent.change(fileInput, { target: { files: [invalidFile] } });
      expect(within(modal).getByRole("alert")).toHaveTextContent(
        "Yalnızca .webp, .png, .jpg veya .jpeg dosyaları yüklenebilir."
      );
      expect(
        within(previewPane).queryByTestId("admin-image-preview")
      ).not.toBeInTheDocument();
      expect(within(footer).getByTestId("admin-image-save")).toBeDisabled();
    }

    const oversizedFile = createSizedFile(
      "cok-buyuk.webp",
      "image/webp",
      10 * 1024 * 1024 + 1
    );
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    expect(within(modal).getByRole("alert")).toHaveTextContent(
      "Dosya 10 MB sınırını aşıyor."
    );
    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();
    expect(within(footer).getByTestId("admin-image-save")).toBeDisabled();

    const callsBeforeUrlChecks = fetchMock.mock.calls.length;
    const urlInput = within(configPane).getByTestId("admin-image-url-input");
    const urlLoadButton = within(configPane).getByTestId(
      "admin-image-url-load"
    );

    fireEvent.change(urlInput, { target: { value: "   " } });
    fireEvent.click(urlLoadButton);
    expect(
      within(modal).getByRole("alert").textContent.trim().length
    ).toBeGreaterThan(0);
    expect(fetchMock.mock.calls).toHaveLength(callsBeforeUrlChecks);

    for (const badUrl of [
      "gecersiz-url",
      "ftp://ornek.com/gorsel.webp",
      "data:image/png;base64,AAAA",
    ]) {
      fireEvent.change(urlInput, { target: { value: badUrl } });
      fireEvent.click(urlLoadButton);
      expect(
        within(modal).getByRole("alert").textContent.trim().length
      ).toBeGreaterThan(0);
      expect(fetchMock.mock.calls).toHaveLength(callsBeforeUrlChecks);
    }
  });

  it("keeps the modal open, renders API errors in role=alert, and leaves images unchanged when image-from-url or upload fails", async () => {
    mockAdminFetch(createSampleCatalog(), async (url, _options, method) => {
      if (method === "POST" && url.includes("/api/admin/image-from-url")) {
        return jsonResponse({ error: "Desteklenmeyen dosya türü." }, 400);
      }
      if (method === "POST" && url.includes("/api/admin/upload")) {
        return jsonResponse({ error: "Görsel diske yazılamadı." }, 500);
      }
      return null;
    });

    renderEditor("/admin/urunler/101");
    const form = await productForm();
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);

    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    fireEvent.change(within(configPane).getByTestId("admin-image-url-input"), {
      target: { value: "https://ornek.com/animasyon.gif" },
    });
    fireEvent.click(within(configPane).getByTestId("admin-image-url-load"));

    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "Desteklenmeyen dosya türü."
    );
    expect(screen.getByTestId("admin-image-modal")).toBeInTheDocument();
    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();

    const validFile = new File(["valid-webp"], "saglam.webp", {
      type: "image/webp",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [validFile] },
    });
    await within(previewPane).findByTestId("admin-image-preview");
    fireEvent.click(within(configPane).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(within(footer).getByTestId("admin-image-save"));

    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "Görsel diske yazılamadı."
    );
    expect(screen.getByTestId("admin-image-modal")).toBeInTheDocument();
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);
  });

  it("closes the modal on Vazgeç, Kapat button, and Escape key without uploading or changing product images", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await productForm();
    const addButton = within(form).getByTestId("admin-product-add-image");

    // 1. Vazgeç button
    fireEvent.click(addButton);
    const modal1 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal1).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "bir.webp", { type: "image/webp" })],
      },
    });
    await within(modal1).findByTestId("admin-image-preview");
    fireEvent.click(
      within(within(modal1).getByTestId("admin-image-modal-footer")).getByRole(
        "button",
        { name: "Vazgeç" }
      )
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 2. aria-label="Kapat" button
    fireEvent.click(addButton);
    const modal2 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal2).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "iki.png", { type: "image/png" })],
      },
    });
    await within(modal2).findByTestId("admin-image-preview");
    fireEvent.click(within(modal2).getByRole("button", { name: "Kapat" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 3. Escape key
    fireEvent.click(addButton);
    const modal3 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal3).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "uc.jpg", { type: "image/jpeg" })],
      },
    });
    await within(modal3).findByTestId("admin-image-preview");
    fireEvent.keyDown(modal3, { key: "Escape", code: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);
  });
});
