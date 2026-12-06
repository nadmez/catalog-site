import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ImagePlus, Link2, RotateCcw, Save, X } from "lucide-react";
import {
  adminFetch,
  adminFetchImageFromUrl,
  fetchLocalAssetFile,
} from "@/admin/api";
import { ADMIN_UPLOAD_PATH } from "@/api/endpoints.js";
import {
  MAX_CROP_ZOOM,
  clamp,
  cropPosForZoom,
  nextCropFromPointer,
  resolveCropRect,
} from "@/admin/image-crop";
import { resolveAssetUrl } from "@/utils/image-url";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const CORNER_HANDLES = [
  { id: "nw", className: "-left-1.5 -top-1.5 cursor-nwse-resize" },
  { id: "ne", className: "-right-1.5 -top-1.5 cursor-nesw-resize" },
  { id: "sw", className: "-bottom-1.5 -left-1.5 cursor-nesw-resize" },
  { id: "se", className: "-bottom-1.5 -right-1.5 cursor-nwse-resize" },
];
const MIME_BY_EXTENSION = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const ALLOWED_MIMES = new Set([
  "image/webp",
  "image/png",
  "image/jpeg",
  "image/jpg",
]);

function validateLocalFile(file) {
  const extMatch = /\.([a-z0-9]+)$/i.exec(file.name || "");
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  const expectedMime = MIME_BY_EXTENSION[ext];
  const rawMime = String(file.type || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (!expectedMime || (rawMime && !ALLOWED_MIMES.has(rawMime))) {
    return {
      ok: false,
      error: "Yalnızca .webp, .png, .jpg veya .jpeg dosyaları yüklenebilir.",
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: "Dosya 10 MB sınırını aşıyor.",
    };
  }
  const normalizedMime =
    rawMime === "image/jpg" ? "image/jpeg" : rawMime || expectedMime;
  const normalizedFile =
    file.type === normalizedMime
      ? file
      : new File([file], file.name, { type: normalizedMime });

  return { ok: true, file: normalizedFile };
}

function validateRemoteUrl(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "Lütfen bir görsel bağlantısı girin." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Geçerli bir görsel bağlantısı girin." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Yalnızca http veya https bağlantıları desteklenir.",
    };
  }
  if (!parsed.hostname) {
    return { ok: false, error: "Geçerli bir görsel bağlantısı girin." };
  }
  return { ok: true, url: trimmed };
}

function getStageDimensions(stageEl, fallbackDims) {
  const rect = stageEl?.getBoundingClientRect?.();
  if (rect && rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height };
  }
  if (stageEl && stageEl.clientWidth > 0 && stageEl.clientHeight > 0) {
    return { width: stageEl.clientWidth, height: stageEl.clientHeight };
  }
  return {
    width: fallbackDims.width || 1,
    height: fallbackDims.height || 1,
  };
}

export default function AdminImageModal({
  open,
  mode = "add",
  initialImage = null,
  productSlug,
  onClose,
  onSaved,
}) {
  const [loadedImage, setLoadedImage] = useState(null);
  const [sourceNaturalSize, setSourceNaturalSize] = useState(null);
  const [appliedCrop, setAppliedCrop] = useState(null);
  const [urlValue, setUrlValue] = useState("");
  const [cropEnabled, setCropEnabled] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [cropPos, setCropPos] = useState(null);
  const [error, setError] = useState("");
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const sourceObjectUrlRef = useRef(null);
  const appliedObjectUrlRef = useRef(null);
  const requestSeqRef = useRef(0);
  const openRef = useRef(open);
  const stageRef = useRef(null);
  const imgRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  function revokeSourceObjectUrl() {
    const current = sourceObjectUrlRef.current;
    if (current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(current);
    }
    sourceObjectUrlRef.current = null;
  }

  function revokeAppliedObjectUrl() {
    const current = appliedObjectUrlRef.current;
    if (current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(current);
    }
    appliedObjectUrlRef.current = null;
  }

  function revokeAllObjectUrls() {
    revokeAppliedObjectUrl();
    revokeSourceObjectUrl();
  }

  function createSourceObjectUrl(blob) {
    const previousUrl = sourceObjectUrlRef.current;
    if (previousUrl && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previousUrl);
    }
    if (typeof URL.createObjectURL !== "function") return "";
    const nextUrl = URL.createObjectURL(blob);
    sourceObjectUrlRef.current = nextUrl;
    return nextUrl;
  }

  function createAppliedObjectUrl(blob) {
    const previousUrl = appliedObjectUrlRef.current;
    if (previousUrl && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previousUrl);
    }
    if (typeof URL.createObjectURL !== "function") return "";
    const nextUrl = URL.createObjectURL(blob);
    appliedObjectUrlRef.current = nextUrl;
    return nextUrl;
  }

  function clearAppliedCrop() {
    revokeAppliedObjectUrl();
    setAppliedCrop(null);
  }

  function applyLoadedFile(file) {
    clearAppliedCrop();
    const previewUrl = createSourceObjectUrl(file);
    setLoadedImage({
      file,
      previewUrl,
      mimeType: file.type,
      filename: file.name,
    });
    setSourceNaturalSize(null);
    setCropEnabled(true);
    setZoom(1);
    setCropPos(null);
    setIsApplying(false);
    setError("");
  }

  function handleClose() {
    requestSeqRef.current += 1;
    dragRef.current = null;
    revokeAllObjectUrls();
    onClose?.();
  }

  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1;
      dragRef.current = null;
      revokeAllObjectUrls();
      setLoadedImage(null);
      setSourceNaturalSize(null);
      setAppliedCrop(null);
      setUrlValue("");
      setCropEnabled(true);
      setZoom(1);
      setCropPos(null);
      setError("");
      setIsLoadingSource(false);
      setIsApplying(false);
      setIsSaving(false);
      return;
    }

    const reqId = ++requestSeqRef.current;
    dragRef.current = null;
    revokeAllObjectUrls();
    setLoadedImage(null);
    setSourceNaturalSize(null);
    setAppliedCrop(null);
    setCropEnabled(true);
    setZoom(1);
    setCropPos(null);
    setError("");
    setIsApplying(false);
    setIsSaving(false);

    if (mode === "edit" && initialImage) {
      const trimmed = initialImage.trim();
      const isExternal = /^https?:\/\//i.test(trimmed);
      setUrlValue(isExternal ? trimmed : "");
      setIsLoadingSource(true);

      const loadPromise = isExternal
        ? adminFetchImageFromUrl(trimmed)
        : fetchLocalAssetFile(resolveAssetUrl(trimmed));

      loadPromise
        .then((file) => {
          if (requestSeqRef.current !== reqId || !openRef.current) return;
          setIsLoadingSource(false);
          applyLoadedFile(file);
        })
        .catch((err) => {
          if (requestSeqRef.current !== reqId || !openRef.current) return;
          setIsLoadingSource(false);
          setError(err.message || "Görsel yüklenemedi.");
        });
    } else {
      setUrlValue("");
      setIsLoadingSource(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, initialImage]);

  useEffect(() => {
    return () => {
      revokeAllObjectUrls();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDocumentKeyDown(event) {
      if (event.key === "Escape") {
        handleClose();
      }
    }
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!loadedImage || appliedCrop) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      const width = el.naturalWidth;
      const height = el.naturalHeight;
      setSourceNaturalSize((prev) =>
        prev && prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    }
  }, [loadedImage, appliedCrop]);

  function getSourceDimensions() {
    if (
      sourceNaturalSize &&
      sourceNaturalSize.width > 0 &&
      sourceNaturalSize.height > 0
    ) {
      return sourceNaturalSize;
    }
    const el = imgRef.current;
    if (!appliedCrop && el && el.naturalWidth > 0 && el.naturalHeight > 0) {
      return { width: el.naturalWidth, height: el.naturalHeight };
    }
    return { width: 0, height: 0 };
  }

  function handlePreviewLoad(event) {
    if (appliedCrop) return;
    const el = event.currentTarget;
    const width = el.naturalWidth || 0;
    const height = el.naturalHeight || 0;
    if (width > 0 && height > 0) {
      setSourceNaturalSize((prev) =>
        prev && prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validation = validateLocalFile(file);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    requestSeqRef.current += 1;
    setIsLoadingSource(false);
    applyLoadedFile(validation.file);
  }

  async function handleUrlLoad() {
    const validation = validateRemoteUrl(urlValue);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    const reqId = ++requestSeqRef.current;
    setError("");
    setIsLoadingSource(true);
    try {
      const file = await adminFetchImageFromUrl(validation.url);
      if (requestSeqRef.current !== reqId || !openRef.current) return;
      applyLoadedFile(file);
    } catch (err) {
      if (requestSeqRef.current !== reqId || !openRef.current) return;
      setError(err.message || "Görsel bağlantıdan alınamadı.");
    } finally {
      if (requestSeqRef.current === reqId) setIsLoadingSource(false);
    }
  }

  function handleCropToggleChange(event) {
    const checked = event.target.checked;
    dragRef.current = null;
    if (!checked) {
      requestSeqRef.current += 1;
      setIsApplying(false);
      clearAppliedCrop();
    }
    setCropEnabled(checked);
  }

  function handleZoomChange(event) {
    const nextZoom = clamp(Number(event.target.value) || 1, 1, MAX_CROP_ZOOM);
    const dims = getSourceDimensions();
    if (dims.width > 0 && dims.height > 0) {
      setCropPos(cropPosForZoom(dims, zoom, cropPos, nextZoom));
    }
    setZoom(nextZoom);
  }

  function handleResetCrop() {
    requestSeqRef.current += 1;
    dragRef.current = null;
    setIsApplying(false);
    clearAppliedCrop();
    setZoom(1);
    setCropPos(null);
  }

  function handleCropBoxPointerDown(event) {
    if (!cropEnabled || appliedCrop || !loadedImage) return;
    if (event.button != null && event.button !== 0) return;
    const dims = getSourceDimensions();
    if (dims.width <= 0 || dims.height <= 0) return;

    const currentRect = resolveCropRect(dims, zoom, cropPos);
    const stageDims = getStageDimensions(stageRef.current, dims);
    const handleEl = event.target?.closest?.("[data-crop-handle]");
    const handle = handleEl?.dataset?.cropHandle || null;

    dragRef.current = {
      pointerId: event.pointerId,
      mode: handle ? "resize" : "move",
      handle,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: currentRect,
      sourceDims: dims,
      stageDims,
    };
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
  }

  function handleCropBoxPointerMove(event) {
    const drag = dragRef.current;
    if (!drag || !cropEnabled || appliedCrop) return;
    if (
      drag.pointerId != null &&
      event.pointerId != null &&
      event.pointerId !== drag.pointerId
    ) {
      return;
    }

    const next = nextCropFromPointer({
      mode: drag.mode,
      handle: drag.handle,
      sourceW: drag.sourceDims.width,
      sourceH: drag.sourceDims.height,
      stageW: drag.stageDims.width,
      stageH: drag.stageDims.height,
      clientX: event.clientX,
      clientY: event.clientY,
      startClientX: drag.startClientX,
      startClientY: drag.startClientY,
      startRect: drag.startRect,
    });
    if (next.zoom != null) setZoom(next.zoom);
    setCropPos(next.pos);
  }

  function handleCropBoxPointerEnd(event) {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
  }

  function cropRectToBlob(imageEl, mimeType, rect) {
    const sx = rect.x;
    const sy = rect.y;
    const sw = Math.max(1, rect.size);
    const sh = sw;
    const outputSize = Math.min(2048, Math.max(1, Math.round(sw)));

    const canvas = document.createElement("canvas");
    canvas.width = outputSize;
    canvas.height = outputSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return Promise.reject(new Error("Görsel kırpılamadı."));
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imageEl, sx, sy, sw, sh, 0, 0, outputSize, outputSize);

    return new Promise((resolve, reject) => {
      const quality = mimeType === "image/png" ? undefined : 0.92;
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Görsel kırpılamadı."));
            return;
          }
          resolve(blob);
        },
        mimeType,
        quality
      );
    });
  }

  async function handleApplyCrop() {
    if (
      !loadedImage ||
      !cropEnabled ||
      appliedCrop ||
      isApplying ||
      isSaving ||
      isLoadingSource
    ) {
      return;
    }
    const imageEl = imgRef.current;
    const dims = getSourceDimensions();
    if (!imageEl || dims.width <= 0 || dims.height <= 0) {
      setError("Görsel henüz hazır değil.");
      return;
    }

    const reqId = ++requestSeqRef.current;
    setError("");
    setIsApplying(true);
    try {
      const rect = resolveCropRect(dims, zoom, cropPos);
      const blob = await cropRectToBlob(imageEl, loadedImage.mimeType, rect);
      if (requestSeqRef.current !== reqId || !openRef.current) return;
      const previewUrl = createAppliedObjectUrl(blob);
      setIsApplying(false);
      setAppliedCrop({ blob, previewUrl });
    } catch (err) {
      if (requestSeqRef.current !== reqId || !openRef.current) return;
      setIsApplying(false);
      setError(err.message || "Görsel kırpılamadı.");
    }
  }

  async function handleSave() {
    if (!loadedImage || isSaving || isApplying || isLoadingSource) return;
    setError("");
    setIsSaving(true);
    try {
      let uploadFile = loadedImage.file;
      if (cropEnabled) {
        if (appliedCrop) {
          uploadFile = new File([appliedCrop.blob], loadedImage.filename, {
            type: loadedImage.mimeType,
          });
        } else {
          const imageEl = imgRef.current;
          const dims = getSourceDimensions();
          if (!imageEl || dims.width <= 0 || dims.height <= 0) {
            throw new Error("Görsel henüz hazır değil.");
          }
          const rect = resolveCropRect(dims, zoom, cropPos);
          const croppedBlob = await cropRectToBlob(
            imageEl,
            loadedImage.mimeType,
            rect
          );
          uploadFile = new File([croppedBlob], loadedImage.filename, {
            type: loadedImage.mimeType,
          });
        }
      }

      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("productSlug", productSlug);

      const result = await adminFetch(ADMIN_UPLOAD_PATH, {
        method: "POST",
        body: formData,
      });
      setIsSaving(false);
      revokeAllObjectUrls();
      onSaved?.(result.path);
    } catch (err) {
      setIsSaving(false);
      setError(err.message || "Görsel kaydedilemedi.");
    }
  }

  const sourceDims = getSourceDimensions();
  const hasSourceDims = sourceDims.width > 0 && sourceDims.height > 0;
  const cropRect = hasSourceDims
    ? resolveCropRect(sourceDims, zoom, cropPos)
    : null;
  const showCropBox = Boolean(
    loadedImage && cropEnabled && !appliedCrop && cropRect
  );
  const displayedPreviewUrl = appliedCrop
    ? appliedCrop.previewUrl
    : loadedImage?.previewUrl || "";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-stone-950/60" />
        <Dialog.Content
          data-testid="admin-image-modal"
          aria-describedby={undefined}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              handleClose();
            }
          }}
          className="admin-pointer fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[min(100%-2rem,56rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-6 py-4">
            <Dialog.Title className="text-lg font-semibold text-stone-900">
              {mode === "edit" ? "Görseli düzenle" : "Görsel ekle"}
            </Dialog.Title>
            <button
              type="button"
              aria-label="Kapat"
              onClick={handleClose}
              className="rounded-md p-2 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="mx-6 mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {error}
            </div>
          ) : null}

          <div className="grid flex-1 gap-6 overflow-y-auto p-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div
              data-testid="admin-image-preview-pane"
              className="flex min-h-[20rem] items-center justify-center rounded-lg border border-stone-200 bg-stone-100 p-4"
            >
              {loadedImage ? (
                <div
                  ref={stageRef}
                  data-testid="admin-image-crop-stage"
                  data-crop-enabled={cropEnabled ? "true" : "false"}
                  data-crop-applied={appliedCrop ? "true" : "false"}
                  className="relative inline-block max-h-[26rem] max-w-full overflow-hidden rounded-md select-none"
                >
                  <img
                    ref={imgRef}
                    data-testid="admin-image-preview"
                    src={displayedPreviewUrl}
                    alt="Görsel önizleme"
                    draggable={false}
                    onLoad={handlePreviewLoad}
                    className="block h-auto max-h-[26rem] w-auto max-w-full select-none"
                  />
                  {showCropBox ? (
                    <div
                      data-testid="admin-image-crop-box"
                      onPointerDown={handleCropBoxPointerDown}
                      onPointerMove={handleCropBoxPointerMove}
                      onPointerUp={handleCropBoxPointerEnd}
                      onPointerCancel={handleCropBoxPointerEnd}
                      style={{
                        left: `${(cropRect.x / sourceDims.width) * 100}%`,
                        top: `${(cropRect.y / sourceDims.height) * 100}%`,
                        width: `${(cropRect.size / sourceDims.width) * 100}%`,
                        height: `${(cropRect.size / sourceDims.height) * 100}%`,
                      }}
                      className="absolute cursor-move touch-none border-2 border-white shadow-[0_0_0_9999px_rgba(12,10,9,0.55)]"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                      >
                        <span className="border-r border-b border-white/40" />
                        <span className="border-r border-b border-white/40" />
                        <span className="border-b border-white/40" />
                        <span className="border-r border-b border-white/40" />
                        <span className="border-r border-b border-white/40" />
                        <span className="border-b border-white/40" />
                        <span className="border-r border-white/40" />
                        <span className="border-r border-white/40" />
                        <span />
                      </div>
                      {CORNER_HANDLES.map((corner) => (
                        <span
                          key={corner.id}
                          data-crop-handle={corner.id}
                          aria-hidden="true"
                          className={`absolute h-3 w-3 border border-stone-900/70 bg-white ${corner.className}`}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 text-center text-sm text-stone-500">
                  <ImagePlus className="h-8 w-8 text-stone-400" />
                  <p>
                    {isLoadingSource
                      ? "Görsel yükleniyor…"
                      : "Önizleme için bilgisayarınızdan bir görsel seçin veya URL'den yükleyin."}
                  </p>
                </div>
              )}
            </div>

            <div
              data-testid="admin-image-config-pane"
              className="flex flex-col gap-5"
            >
              <div className="space-y-2">
                <label className="block text-sm font-medium text-stone-900">
                  Bilgisayardan seç
                  <input
                    data-testid="admin-image-file-input"
                    type="file"
                    accept=".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg"
                    onChange={handleFileChange}
                    className="mt-1.5 block w-full text-sm text-stone-700 file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-stone-800 hover:file:bg-stone-50"
                  />
                </label>
                <p className="text-xs text-stone-500">
                  Desteklenen biçimler: .webp, .png, .jpg, .jpeg (en fazla 10
                  MB)
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-stone-900">
                  Görsel bağlantısı (URL)
                  <input
                    data-testid="admin-image-url-input"
                    type="text"
                    inputMode="url"
                    value={urlValue}
                    onChange={(event) => setUrlValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleUrlLoad();
                      }
                    }}
                    placeholder="https://ornek.com/gorsel.webp"
                    className="mt-1.5 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <button
                  type="button"
                  data-testid="admin-image-url-load"
                  onClick={handleUrlLoad}
                  disabled={isLoadingSource}
                  className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Link2 className="h-4 w-4" />
                  URL&apos;den yükle
                </button>
              </div>

              <div className="space-y-3 rounded-md border border-stone-200 bg-stone-50 p-4">
                <label className="flex items-center gap-2 text-sm font-medium text-stone-900">
                  <input
                    data-testid="admin-image-crop-toggle"
                    type="checkbox"
                    checked={cropEnabled}
                    onChange={handleCropToggleChange}
                  />
                  1:1 kırp
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-stone-600">
                    <span>Yakınlaştır</span>
                    <span>{zoom.toFixed(2)}x</span>
                  </div>
                  <input
                    data-testid="admin-image-zoom"
                    type="range"
                    aria-label="Yakınlaştır"
                    min="1"
                    max={String(MAX_CROP_ZOOM)}
                    step="0.01"
                    value={zoom}
                    disabled={
                      !loadedImage ||
                      !cropEnabled ||
                      Boolean(appliedCrop) ||
                      isApplying ||
                      isSaving
                    }
                    onChange={handleZoomChange}
                    className="w-full accent-stone-900 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="admin-image-crop-apply"
                    disabled={
                      !loadedImage ||
                      !cropEnabled ||
                      Boolean(appliedCrop) ||
                      isApplying ||
                      isSaving ||
                      isLoadingSource
                    }
                    onClick={handleApplyCrop}
                    className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Uygula
                  </button>
                  <button
                    type="button"
                    data-testid="admin-image-crop-reset"
                    disabled={
                      !loadedImage ||
                      !cropEnabled ||
                      isApplying ||
                      isSaving ||
                      isLoadingSource
                    }
                    onClick={handleResetCrop}
                    className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Sıfırla
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div
            data-testid="admin-image-modal-footer"
            className="flex items-center justify-end gap-3 border-t border-stone-200 bg-stone-50 px-6 py-4"
          >
            <button
              type="button"
              onClick={handleClose}
              className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100"
            >
              Vazgeç
            </button>
            <button
              type="button"
              data-testid="admin-image-save"
              disabled={
                !loadedImage || isSaving || isApplying || isLoadingSource
              }
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Görseli kaydet
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
