export const MAX_CROP_ZOOM = 3;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function resolveCropRect(dims, targetZoom, pos) {
  const { width, height } = dims;
  if (width <= 0 || height <= 0) {
    return { x: 0, y: 0, size: 0 };
  }
  const minDim = Math.min(width, height);
  const safeZoom = clamp(Number(targetZoom) || 1, 1, MAX_CROP_ZOOM);
  const size = minDim / safeZoom;
  const defaultX = (width - size) / 2;
  const defaultY = (height - size) / 2;
  const rawX = pos ? pos.x : defaultX;
  const rawY = pos ? pos.y : defaultY;
  return {
    x: clamp(rawX, 0, Math.max(0, width - size)),
    y: clamp(rawY, 0, Math.max(0, height - size)),
    size,
  };
}

export function cropPosForZoom(dims, currentZoom, cropPos, nextZoom) {
  const prevRect = resolveCropRect(dims, currentZoom, cropPos);
  const centerX = prevRect.x + prevRect.size / 2;
  const centerY = prevRect.y + prevRect.size / 2;
  const nextSize = Math.min(dims.width, dims.height) / nextZoom;
  return {
    x: clamp(centerX - nextSize / 2, 0, Math.max(0, dims.width - nextSize)),
    y: clamp(centerY - nextSize / 2, 0, Math.max(0, dims.height - nextSize)),
  };
}

export function nextCropFromPointer({
  mode,
  handle,
  sourceW,
  sourceH,
  stageW,
  stageH,
  clientX,
  clientY,
  startClientX,
  startClientY,
  startRect,
}) {
  const dxSource = ((clientX - startClientX) / stageW) * sourceW;
  const dySource = ((clientY - startClientY) / stageH) * sourceH;
  const { x: x0, y: y0, size: s0 } = startRect;

  if (mode === "resize" && handle) {
    const minDim = Math.min(sourceW, sourceH);
    const minSize = minDim / MAX_CROP_ZOOM;
    let nextSize = s0;
    let nextX = x0;
    let nextY = y0;

    if (handle === "se") {
      const maxAllowed = Math.min(sourceW - x0, sourceH - y0, minDim);
      nextSize = clamp(s0 + (dxSource + dySource) / 2, minSize, maxAllowed);
      nextX = x0;
      nextY = y0;
    } else if (handle === "nw") {
      const anchorX = x0 + s0;
      const anchorY = y0 + s0;
      const maxAllowed = Math.min(anchorX, anchorY, minDim);
      nextSize = clamp(s0 + (-dxSource - dySource) / 2, minSize, maxAllowed);
      nextX = anchorX - nextSize;
      nextY = anchorY - nextSize;
    } else if (handle === "ne") {
      const anchorX = x0;
      const anchorY = y0 + s0;
      const maxAllowed = Math.min(sourceW - anchorX, anchorY, minDim);
      nextSize = clamp(s0 + (dxSource - dySource) / 2, minSize, maxAllowed);
      nextX = anchorX;
      nextY = anchorY - nextSize;
    } else if (handle === "sw") {
      const anchorX = x0 + s0;
      const anchorY = y0;
      const maxAllowed = Math.min(anchorX, sourceH - anchorY, minDim);
      nextSize = clamp(s0 + (-dxSource + dySource) / 2, minSize, maxAllowed);
      nextX = anchorX - nextSize;
      nextY = anchorY;
    }

    const nextZoom = clamp(minDim / nextSize, 1, MAX_CROP_ZOOM);
    return {
      zoom: nextZoom,
      pos: {
        x: clamp(nextX, 0, Math.max(0, sourceW - nextSize)),
        y: clamp(nextY, 0, Math.max(0, sourceH - nextSize)),
      },
    };
  }

  return {
    pos: {
      x: clamp(x0 + dxSource, 0, Math.max(0, sourceW - s0)),
      y: clamp(y0 + dySource, 0, Math.max(0, sourceH - s0)),
    },
  };
}
