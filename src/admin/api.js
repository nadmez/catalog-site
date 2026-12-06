import { ADMIN_IMAGE_FROM_URL_PATH, apiUrl } from "@/api/endpoints.js";

async function readResponseData(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

function throwResponseError(response, data, fallbackMessage) {
  const error = new Error(data?.error || fallbackMessage);
  error.status = response.status;
  error.data = data;
  throw error;
}

export async function adminFetch(path, options = {}) {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const hasObjectBody =
    options.body && typeof options.body === "object" && !isFormData;
  const response = await fetch(apiUrl(path), {
    method: options.method || (hasObjectBody ? "POST" : "GET"),
    credentials: "include",
    headers: {
      ...(hasObjectBody ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    body: hasObjectBody ? JSON.stringify(options.body) : options.body,
  });
  const data = await readResponseData(response);
  if (!response.ok) {
    throwResponseError(response, data, "İstek başarısız.");
  }
  return data;
}

function extensionForMime(mime) {
  if (mime === "image/png") return ".png";
  if (mime === "image/jpeg") return ".jpg";
  return ".webp";
}

export function normalizeImageMime(rawMime, fallbackPath = "") {
  const cleaned = String(rawMime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (cleaned === "image/jpg" || cleaned === "image/jpeg") return "image/jpeg";
  if (cleaned === "image/png") return "image/png";
  if (cleaned === "image/webp") return "image/webp";
  if (/\.png(\?|#|$)/i.test(fallbackPath)) return "image/png";
  if (/\.jpe?g(\?|#|$)/i.test(fallbackPath)) return "image/jpeg";
  return "image/webp";
}

export async function adminFetchImageFromUrl(url) {
  const response = await fetch(apiUrl(ADMIN_IMAGE_FROM_URL_PATH), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!response.ok) {
    const data = await readResponseData(response);
    throwResponseError(response, data, "Görsel bağlantıdan alınamadı.");
  }
  const blob = await response.blob();
  const mimeType = normalizeImageMime(
    response.headers?.get?.("Content-Type") || blob.type,
    url
  );
  const headerFilename = response.headers?.get?.("X-Image-Filename")?.trim();
  const filename = headerFilename || `uzak-gorsel${extensionForMime(mimeType)}`;
  return new File([blob], filename, { type: mimeType });
}

export async function fetchLocalAssetFile(assetUrl) {
  const response = await fetch(assetUrl, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) {
    const data = await readResponseData(response);
    const error = new Error("Mevcut görsel yüklenemedi.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  const blob = await response.blob();
  const mimeType = normalizeImageMime(
    response.headers?.get?.("Content-Type") || blob.type,
    assetUrl
  );
  const rawSegment =
    assetUrl.split(/[?#]/)[0].split("/").filter(Boolean).pop() || "";
  const filename = /\.(webp|png|jpe?g)$/i.test(rawSegment)
    ? rawSegment
    : `yerel-gorsel${extensionForMime(mimeType)}`;
  return new File([blob], filename, { type: mimeType });
}

export async function invalidateStorefrontCatalog(queryClient) {
  await queryClient.invalidateQueries({ queryKey: ["admin-catalog"] });
  await queryClient.invalidateQueries({ queryKey: ["catalog"] });
  await queryClient.invalidateQueries({ queryKey: ["products"] });
}
