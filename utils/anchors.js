// DOM element anchoring ([data-anchor-id]) so page-overlay strokes follow responsive cards/rows.

const round4 = (n) => Math.round(n * 10000) / 10000
const round1 = (n) => Math.round(n * 10) / 10

export function captureAnchor(point, overlayEl) {
  if (!point || !overlayEl) return null
  const [px, py] = point
  const overlayRect = overlayEl.getBoundingClientRect()
  if (!overlayRect.width || !overlayRect.height) return null

  const candidates = overlayEl.querySelectorAll('[data-anchor-id]')
  let best = null
  let bestDist = Infinity

  for (const el of candidates) {
    const id = el.getAttribute('data-anchor-id')
    if (!id || id.length > 120) continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue

    const left = r.left - overlayRect.left
    const top = r.top - overlayRect.top
    const right = left + r.width
    const bottom = top + r.height

    const dx = px < left ? left - px : px > right ? px - right : 0
    const dy = py < top ? top - py : py > bottom ? py - bottom : 0
    const dist = Math.hypot(dx, dy)

    if (dist <= 80 && dist < bestDist) {
      const rx = (px - left) / r.width
      const ry = (py - top) / r.height
      if (rx >= -2 && rx <= 3 && ry >= -2 && ry <= 3) {
        bestDist = dist
        best = {
          id,
          rx: round4(rx),
          ry: round4(ry),
          aw: round1(r.width),
          ah: round1(r.height),
        }
      }
    }
  }
  return best
}

export function resolveStrokePoints(stroke, layerBoard, currentBoard, overlayEl) {
  if (!stroke?.points?.length) return stroke
  const [x0, y0] = stroke.points[0]

  if (stroke.anchor?.id && overlayEl) {
    const safeId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(stroke.anchor.id)
        : stroke.anchor.id.replace(/["\\]/g, '\\$&')
    const el = overlayEl.querySelector(`[data-anchor-id="${safeId}"]`)
    if (el) {
      const overlayRect = overlayEl.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && overlayRect.width > 0 && overlayRect.height > 0) {
        const targetX = r.left - overlayRect.left + stroke.anchor.rx * r.width
        const targetY = r.top - overlayRect.top + stroke.anchor.ry * r.height
        const dx = targetX - x0
        const dy = targetY - y0
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return stroke
        return {
          ...stroke,
          points: stroke.points.map(([x, y, ...rest]) => [round1(x + dx), round1(y + dy), ...rest]),
        }
      }
    }
  }

  if (layerBoard?.w && currentBoard?.w && Math.abs(layerBoard.w - currentBoard.w) > 1) {
    const sx = currentBoard.w / layerBoard.w
    const sy = layerBoard.h && currentBoard.h ? currentBoard.h / layerBoard.h : sx
    return {
      ...stroke,
      points: stroke.points.map(([x, y, ...rest]) => [round1(x * sx), round1(y * sy), ...rest]),
    }
  }
  return stroke
}
