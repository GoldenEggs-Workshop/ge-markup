// Apple PencilKit-grade Continuous Two-Buffer High-Contrast 2B Graphite + 1:1 Native-Pixel Paper-Tooth Engine.
// Eliminates all segment-boundary overlap & light-dark banding, and stays unmistakably tactile pencil on BOTH
// 1x PC monitors (scale = 1/dpr = 1.0 -> zero bilinear blur!) and 2x iPad Pro Retina displays (scale = 0.5):
//   - Smooth midpoint Quadratic Bezier dabs stamp continuously onto an offscreen raw stroke buffer
//     with strictly uniform arc-length step spacing (`carry` preserved seamlessly across segments).
//   - Only the tiny dirty rectangle of newly stamped dabs is masked against ONE single continuous
//     world-locked 1:1 native-pixel high-contrast sandpaper grain pattern onto the visible live pencil canvas.
//   - Live textured graphite hover preview shares the exact tip/shade sprites & world-locked paper grain.
//   - On pointerup, live canvas blits cleanly onto the committed canvas (100% bit-identical to full redraw).
import { parseHexRgb } from './colors.js'

const GRAIN_PX = 256
const TIP_SIZE = 48

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function periodicNoise(x, y, size, period, seed) {
  const gx = (x / size) * period
  const gy = (y / size) * period
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const fx = gx - x0
  const fy = gy - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const ix0 = ((x0 % period) + period) % period
  const iy0 = ((y0 % period) + period) % period
  const ix1 = (ix0 + 1) % period
  const iy1 = (iy0 + 1) % period
  const n00 = hash2(ix0, iy0, seed)
  const n10 = hash2(ix1, iy0, seed)
  const n01 = hash2(ix0, iy1, seed)
  const n11 = hash2(ix1, iy1, seed)
  const nx0 = n00 + (n10 - n00) * sx
  const nx1 = n01 + (n11 - n01) * sx
  return nx0 + (nx1 - nx0) * sy
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function lerpAngle(a, b, f) {
  if (a == null) return b ?? null
  if (b == null) return a
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (diff < -Math.PI) diff += Math.PI * 2
  return a + diff * f
}

export function midpointPoint(a, b) {
  const x = (a[0] + b[0]) * 0.5
  const y = (a[1] + b[1]) * 0.5
  const p = ((a[2] ?? 0.5) + (b[2] ?? 0.5)) * 0.5
  const t = ((a[3] ?? 0) + (b[3] ?? 0)) * 0.5
  const azA = typeof a[4] === 'number' ? a[4] : null
  const azB = typeof b[4] === 'number' ? b[4] : null
  if (t > 0 || azA !== null || azB !== null) {
    const az = lerpAngle(azA, azB, 0.5)
    return az !== null ? [x, y, p, t, az] : [x, y, p, t]
  }
  return [x, y, p]
}

export function uprightRadius(size, pCurve) {
  return Math.max(1.6, (size || 3) * (0.58 + pCurve * 0.24))
}

export function shadeRadii(size, tilt) {
  const s = size || 3
  return {
    rx: Math.max(s * 2.5, 10) * (0.45 + tilt * 0.95),
    ry: Math.max(s * 1.15, 4.6) * (0.68 + tilt * 0.48),
  }
}

export function pencilStep(size, tilt = 0) {
  if (tilt > 0.02) {
    const { ry } = shadeRadii(size, tilt)
    return Math.max(1.2, ry * 0.3)
  }
  return Math.max(0.45, uprightRadius(size, 0.45) * 0.32)
}

// Single continuous 1:1 native-pixel high-contrast 2B paper-tooth tile:
//   - ~50% jet-black graphite paper ridges (alpha 0.94..1.00) -> rich dark writing!
//   - ~20% open paper tooth valleys (alpha 0.03..0.18) -> unmistakable tactile dry-graphite texture vs fineliner!
let grainCanvas = null
const grainPatternMap = new WeakMap()

function ensureGrainCanvas() {
  if (grainCanvas || typeof document === 'undefined') return grainCanvas
  const c = document.createElement('canvas')
  c.width = GRAIN_PX
  c.height = GRAIN_PX
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(GRAIN_PX, GRAIN_PX)
  const d = img.data

  for (let y = 0; y < GRAIN_PX; y++) {
    for (let x = 0; x < GRAIN_PX; x++) {
      // Multi-scale crisp dry paper tooth (1px micro-grit + 2px pores + 3.7px paper grain — reads clearly at 1x & 2x!)
      const grit = hash2(x, y, 41)
      const pore = periodicNoise(x, y, GRAIN_PX, 128, 83)
      const tooth = periodicNoise(x, y, GRAIN_PX, 68, 157)
      const v = grit * 0.42 + pore * 0.34 + tooth * 0.24

      let a
      if (v < 0.34) a = 0.03 + (v / 0.34) * 0.12
      else if (v < 0.53) a = 0.15 + Math.pow((v - 0.34) / 0.19, 0.85) * 0.79
      else a = 0.94 + ((v - 0.53) / 0.47) * 0.06

      const idx = (y * GRAIN_PX + x) * 4
      d[idx] = 255
      d[idx + 1] = 255
      d[idx + 2] = 255
      d[idx + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  grainCanvas = c
  return grainCanvas
}

function getGrainPattern(ctx, dpr) {
  const safeDpr = Math.max(0.5, dpr || 1)
  const cached = grainPatternMap.get(ctx)
  if (cached && Math.abs(cached.dpr - safeDpr) < 0.01) return cached.pat
  const gc = ensureGrainCanvas()
  if (!gc) return null
  const pat = ctx.createPattern(gc, 'repeat')
  if (pat && typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
    // CRITICAL: scale by 1/dpr so 1x PC monitors map 1:1 native pixels (zero bilinear blur!)
    // and 2x Retina iPads map 0.5 CSS = 1:1 Retina pixels!
    const inv = 1 / safeDpr
    pat.setTransform(new DOMMatrix().scale(inv, inv))
  }
  if (pat) grainPatternMap.set(ctx, { dpr: safeDpr, pat })
  return pat
}

// Brush sprites cached per color:
//   - tip:   dark 2B core (r <= 0.44) + generous feathery dry-graphite rim so edges show authentic crumbly grain!
//   - shade: soft Gaussian ellipse for broad tilted graphite shading (>50 deg)
const tipCache = new Map()

function buildTipSprite(rgb) {
  const c = document.createElement('canvas')
  c.width = TIP_SIZE
  c.height = TIP_SIZE
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(TIP_SIZE, TIP_SIZE)
  const d = img.data
  const half = (TIP_SIZE - 1) / 2
  for (let y = 0; y < TIP_SIZE; y++) {
    for (let x = 0; x < TIP_SIZE; x++) {
      const nx = (x - half) / half
      const ny = (y - half) / half
      const r = Math.hypot(nx, ny)
      if (r >= 1) continue
      const a = r <= 0.44 ? 1 : Math.pow((1 - r) / 0.56, 1.45)
      const idx = (y * TIP_SIZE + x) * 4
      d[idx] = rgb[0]
      d[idx + 1] = rgb[1]
      d[idx + 2] = rgb[2]
      d[idx + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function buildShadeSprite(rgb, exponent = 1.85) {
  const c = document.createElement('canvas')
  c.width = TIP_SIZE
  c.height = TIP_SIZE
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(TIP_SIZE, TIP_SIZE)
  const d = img.data
  const half = (TIP_SIZE - 1) / 2
  for (let y = 0; y < TIP_SIZE; y++) {
    for (let x = 0; x < TIP_SIZE; x++) {
      const nx = (x - half) / half
      const ny = (y - half) / half
      const r2 = nx * nx + ny * ny
      if (r2 >= 1) continue
      const edge = 1 - r2
      const a = Math.exp(-exponent * r2) * edge * edge
      const idx = (y * TIP_SIZE + x) * 4
      d[idx] = rgb[0]
      d[idx + 1] = rgb[1]
      d[idx + 2] = rgb[2]
      d[idx + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function getTipSprites(color) {
  const key = String(color || '#111111').toLowerCase()
  const hit = tipCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return null
  const rgb = parseHexRgb(key) || [17, 17, 17]
  const bundle = {
    tip: buildTipSprite(rgb),
    shade: buildShadeSprite(rgb, 1.85),
  }
  if (tipCache.size >= 24) {
    const first = tipCache.keys().next().value
    if (first) tipCache.delete(first)
  }
  tipCache.set(key, bundle)
  return bundle
}

/**
 * Stamp smooth continuous graphite dabs along p0 -> p1 onto `rawCtx` with strictly uniform step spacing.
 * Returns { carry, empty, minX, minY, maxX, maxY } dirty bounding box (in CSS board coords).
 */
export function stampRawSegment(rawCtx, p0, p1, opts, carry = 0) {
  const sprites = getTipSprites(opts.color)
  if (!sprites) return { carry: 0, empty: true }

  const x0 = p0[0]
  const y0 = p0[1]
  const x1 = p1[0]
  const y1 = p1[1]
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  const size = opts.size || 3
  const baseOpacity = opts.opacity ?? 1
  const sim = opts.simulatePressure !== false

  const pr0 = p0[2] ?? 0.5
  const pr1 = p1[2] ?? 0.5
  const t0 = p0[3] ?? 0
  const t1 = p1[3] ?? 0
  const az0 = typeof p0[4] === 'number' ? p0[4] : null
  const az1 = typeof p1[4] === 'number' ? p1[4] : null

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const touch = (cx, cy, rad) => {
    if (cx - rad < minX) minX = cx - rad
    if (cy - rad < minY) minY = cy - rad
    if (cx + rad > maxX) maxX = cx + rad
    if (cy + rad > maxY) maxY = cy + rad
  }

  rawCtx.globalCompositeOperation = 'source-over'

  if (dist < 0.05) {
    const p = sim ? 0.58 : clamp(pr0, 0.02, 1)
    if (t0 > 0.02) {
      const pCurve = Math.pow(p, 0.55)
      const { rx, ry } = shadeRadii(size, t0)
      const angle = az0 !== null ? az0 : 0
      rawCtx.save()
      rawCtx.globalAlpha = clamp(baseOpacity * (0.24 + pCurve * 0.62), 0.16, 0.94)
      rawCtx.translate(x0, y0)
      rawCtx.rotate(angle)
      rawCtx.drawImage(sprites.shade, -rx, -ry, rx * 2, ry * 2)
      rawCtx.restore()
      touch(x0, y0, Math.max(rx, ry) + 2)
    } else {
      const r = uprightRadius(size, Math.pow(p, 0.45))
      const pDark = Math.pow(p, 0.65)
      rawCtx.globalAlpha = clamp(baseOpacity * (0.45 + pDark * 0.55), 0.34, 1)
      rawCtx.drawImage(sprites.tip, x0 - r, y0 - r, r * 2, r * 2)
      touch(x0, y0, r + 2)
    }
    rawCtx.globalAlpha = 1
    return { carry: pencilStep(size, t0), empty: false, minX, minY, maxX, maxY }
  }

  const dirAngle = Math.atan2(dy, dx)
  const maxTilt = Math.max(t0, t1)
  const step = pencilStep(size, maxTilt)
  let d = carry

  while (d <= dist) {
    const f = d / dist
    const x = x0 + dx * f
    const y = y0 + dy * f
    const pr = pr0 + (pr1 - pr0) * f
    const tilt = t0 + (t1 - t0) * f
    const az = lerpAngle(az0, az1, f)

    if (tilt > 0.02) {
      const p = sim ? 0.48 : clamp(pr, 0.02, 1)
      const pCurve = Math.pow(p, 0.55)
      const { rx, ry } = shadeRadii(size, tilt)
      const angle = az !== null ? az : dirAngle + Math.PI / 2
      rawCtx.save()
      rawCtx.globalAlpha = clamp(baseOpacity * (0.09 + pCurve * 0.5) * (1 - tilt * 0.08), 0.08, 0.68)
      rawCtx.translate(x, y)
      rawCtx.rotate(angle)
      rawCtx.drawImage(sprites.shade, -rx, -ry, rx * 2, ry * 2)
      rawCtx.restore()
      touch(x, y, Math.max(rx, ry) + 2)
    } else {
      const p = sim ? 0.58 : clamp(pr, 0.02, 1)
      const r = uprightRadius(size, Math.pow(p, 0.45))
      const pDark = Math.pow(p, 0.62)
      // High-contrast 2B graphite core: normal writing saturates the core so paper ridges print jet-black
      // while the feathered rim & open paper valleys stay crisply textured!
      rawCtx.globalAlpha = clamp(baseOpacity * (0.06 + pDark * 0.94), 0.06, 0.98)
      rawCtx.drawImage(sprites.tip, x - r, y - r, r * 2, r * 2)
      touch(x, y, r + 2)
    }
    d += step
  }

  rawCtx.globalAlpha = 1
  return {
    carry: d - dist,
    empty: minX === Infinity,
    minX,
    minY,
    maxX,
    maxY,
  }
}

/**
 * Stamp smooth continuous dabs along a Quadratic Bezier span `a -> ctrl -> b` while preserving exact `carry`.
 */
export function stampRawQuad(rawCtx, a, ctrl, b, opts, carry = 0) {
  const poly = Math.hypot(ctrl[0] - a[0], ctrl[1] - a[1]) + Math.hypot(b[0] - ctrl[0], b[1] - ctrl[1])
  if (poly < 1.5) return stampRawSegment(rawCtx, a, b, opts, carry)
  const sub = Math.max(1, Math.min(8, Math.ceil(poly / 6)))

  const p0 = a[2] ?? 0.5
  const p1 = ctrl[2] ?? 0.5
  const p2 = b[2] ?? 0.5
  const t0 = a[3] ?? 0
  const t1 = ctrl[3] ?? 0
  const t2 = b[3] ?? 0
  const az0 = typeof a[4] === 'number' ? a[4] : null
  const az1 = typeof ctrl[4] === 'number' ? ctrl[4] : null
  const az2 = typeof b[4] === 'number' ? b[4] : null

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let prev = a
  let curCarry = carry

  for (let i = 1; i <= sub; i++) {
    const u = i / sub
    const inv = 1 - u
    const x = inv * inv * a[0] + 2 * inv * u * ctrl[0] + u * u * b[0]
    const y = inv * inv * a[1] + 2 * inv * u * ctrl[1] + u * u * b[1]
    const pr = inv * inv * p0 + 2 * inv * u * p1 + u * u * p2
    const tilt = inv * inv * t0 + 2 * inv * u * t1 + u * u * t2
    let pt
    if (tilt > 0 || az0 !== null || az1 !== null || az2 !== null) {
      const azA = lerpAngle(az0, az1, u)
      const azB = lerpAngle(az1, az2, u)
      const az = lerpAngle(azA, azB, u)
      pt = az !== null ? [x, y, pr, tilt, az] : [x, y, pr, tilt]
    } else {
      pt = [x, y, pr]
    }
    const res = stampRawSegment(rawCtx, prev, pt, opts, curCarry)
    curCarry = res.carry
    if (!res.empty) {
      if (res.minX < minX) minX = res.minX
      if (res.minY < minY) minY = res.minY
      if (res.maxX > maxX) maxX = res.maxX
      if (res.maxY > maxY) maxY = res.maxY
    }
    prev = pt
  }

  return {
    carry: curCarry,
    empty: minX === Infinity,
    minX,
    minY,
    maxX,
    maxY,
  }
}

/**
 * Apply world-locked 1:1 native-pixel sandpaper paper-tooth from `rawCanvas` into `destCanvas`
 * restricted strictly to the dirty rect [minX..maxX, minY..maxY] (O(1) GPU cost!).
 */
export function compositeGrainRect(rawCanvas, destCtx, dpr, boardW, boardH, minX, minY, maxX, maxY, opacityScale = 1) {
  const x = Math.max(0, Math.floor(minX))
  const y = Math.max(0, Math.floor(minY))
  const x2 = Math.min(boardW, Math.ceil(maxX))
  const y2 = Math.min(boardH, Math.ceil(maxY))
  const w = x2 - x
  const h = y2 - y
  if (w <= 0 || h <= 0) return

  const sx = Math.min(rawCanvas.width - 1, Math.max(0, Math.floor(x * dpr)))
  const sy = Math.min(rawCanvas.height - 1, Math.max(0, Math.floor(y * dpr)))
  const sw = Math.min(rawCanvas.width - sx, Math.max(1, Math.ceil(w * dpr)))
  const sh = Math.min(rawCanvas.height - sy, Math.max(1, Math.ceil(h * dpr)))

  destCtx.save()
  destCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  destCtx.beginPath()
  destCtx.rect(x, y, w, h)
  destCtx.clip()

  destCtx.clearRect(x, y, w, h)
  destCtx.globalCompositeOperation = 'source-over'
  destCtx.globalAlpha = clamp(opacityScale, 0.02, 1)
  destCtx.drawImage(rawCanvas, sx, sy, sw, sh, sx / dpr, sy / dpr, sw / dpr, sh / dpr)

  const pat = getGrainPattern(destCtx, dpr)
  if (pat) {
    destCtx.globalCompositeOperation = 'destination-in'
    destCtx.globalAlpha = 1
    destCtx.fillStyle = pat
    destCtx.fillRect(x, y, w, h)
  }
  destCtx.restore()
}

/**
 * Render the Apple PencilKit-style textured graphite hover preview dot onto a tiny overlay canvas
 * (no wireframe rings, no cast shadow — pure textured upright graphite point or live tilted shading patch).
 */
export function drawPencilHoverPreview(
  canvas,
  boxSize,
  dpr,
  { color = '#111111', size = 3, opacity = 1, tilt = 0, azimuth = null, scale = 1, boardX = 0, boardY = 0 } = {},
) {
  if (!canvas) return
  const safeDpr = Math.max(0.5, dpr || 1)
  const bw = Math.max(1, Math.round(boxSize * safeDpr))
  if (canvas.width !== bw || canvas.height !== bw) {
    canvas.width = bw
    canvas.height = bw
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const sprites = getTipSprites(color)
  if (!sprites) return

  ctx.save()
  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0)
  ctx.clearRect(0, 0, boxSize, boxSize)

  const cx = boxSize * 0.5
  const cy = boxSize * 0.5
  const sc = Math.max(0.25, scale || 1)
  ctx.globalCompositeOperation = 'source-over'

  if (tilt > 0.02) {
    const { rx, ry } = shadeRadii(size, tilt)
    const srx = Math.min(boxSize * 0.44, rx * sc)
    const sry = Math.min(boxSize * 0.44, ry * sc)
    const angle = azimuth !== null ? azimuth : 0
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle)
    ctx.globalAlpha = clamp(opacity * 0.72, 0.36, 0.84)
    ctx.drawImage(sprites.shade, -srx, -sry, srx * 2, sry * 2)
    ctx.globalAlpha = clamp(opacity * 0.54, 0.28, 0.7)
    ctx.drawImage(sprites.shade, -srx * 0.72, -sry * 0.64, srx * 1.24, sry * 1.28)
    ctx.restore()
  } else {
    const r = Math.min(boxSize * 0.42, Math.max(2.8, uprightRadius(size, 0.45) * sc))
    ctx.globalAlpha = clamp(opacity * 0.95, 0.6, 1)
    ctx.drawImage(sprites.tip, cx - r, cy - r, r * 2, r * 2)
  }

  // Mask with exact world-locked 1:1 native-pixel paper tooth so preview matches underlying canvas at 1x & 2x!
  const gc = ensureGrainCanvas()
  if (gc) {
    const pat = ctx.createPattern(gc, 'repeat')
    if (pat) {
      if (typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
        const inv = 1 / safeDpr
        const tileCss = GRAIN_PX * inv
        const ox = (((boardX * sc - cx) % tileCss) + tileCss) % tileCss
        const oy = (((boardY * sc - cy) % tileCss) + tileCss) % tileCss
        pat.setTransform(new DOMMatrix().translate(-ox, -oy).scale(inv, inv))
      }
      ctx.globalCompositeOperation = 'destination-in'
      ctx.globalAlpha = 1
      ctx.fillStyle = pat
      ctx.fillRect(0, 0, boxSize, boxSize)
    }
  }
  ctx.restore()
}

/**
 * Render one full committed pencil stroke onto `targetCtx` using a reusable raw + live buffer pair
 * (100% bit-identical to incremental live Quadratic Bezier rendering, zero banding!).
 */
export function drawPencilStrokeBuffered(
  rawCanvas,
  rawCtx,
  tempCanvas,
  tempCtx,
  targetCtx,
  dpr,
  boardW,
  boardH,
  stroke,
  opacityScale = 1,
) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length) return
  const opts = {
    color: stroke.color || '#111111',
    size: stroke.size || 3,
    opacity: stroke.opacity ?? 1,
    simulatePressure: stroke.shape?.simulatePressure !== false,
  }

  rawCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const expand = (r) => {
    if (r.empty) return
    if (r.minX < minX) minX = r.minX
    if (r.minY < minY) minY = r.minY
    if (r.maxX > maxX) maxX = r.maxX
    if (r.maxY > maxY) maxY = r.maxY
  }

  let sMinX = Infinity
  let sMinY = Infinity
  let sMaxX = -Infinity
  let sMaxY = -Infinity
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0]
    const py = pts[i][1]
    if (px < sMinX) sMinX = px
    if (py < sMinY) sMinY = py
    if (px > sMaxX) sMaxX = px
    if (py > sMaxY) sMaxY = py
  }
  const pad = Math.ceil(Math.max(opts.size * 3.8, 36))
  const cx = Math.max(0, Math.floor(sMinX - pad))
  const cy = Math.max(0, Math.floor(sMinY - pad))
  const cw = Math.min(boardW - cx, Math.ceil(sMaxX + pad) - cx)
  const ch = Math.min(boardH - cy, Math.ceil(sMaxY + pad) - cy)
  if (cw <= 0 || ch <= 0) return

  rawCtx.clearRect(cx, cy, cw, ch)
  if (pts.length === 1) {
    expand(stampRawSegment(rawCtx, pts[0], pts[0], opts, 0))
  } else if (pts.length === 2) {
    const dot = stampRawSegment(rawCtx, pts[0], pts[0], opts, 0)
    expand(dot)
    expand(stampRawSegment(rawCtx, pts[0], pts[1], opts, dot.carry))
  } else {
    const dot = stampRawSegment(rawCtx, pts[0], pts[0], opts, 0)
    expand(dot)
    let prevMid = midpointPoint(pts[0], pts[1])
    let res = stampRawSegment(rawCtx, pts[0], prevMid, opts, dot.carry)
    let carry = res.carry
    expand(res)
    for (let i = 1; i < pts.length - 1; i++) {
      const nextMid = midpointPoint(pts[i], pts[i + 1])
      res = stampRawQuad(rawCtx, prevMid, pts[i], nextMid, opts, carry)
      carry = res.carry
      expand(res)
      prevMid = nextMid
    }
    res = stampRawSegment(rawCtx, prevMid, pts[pts.length - 1], opts, carry)
    expand(res)
  }

  if (minX === Infinity) return
  compositeGrainRect(rawCanvas, tempCtx, dpr, boardW, boardH, minX, minY, maxX, maxY, opacityScale)

  const bx = Math.max(0, Math.floor(minX))
  const by = Math.max(0, Math.floor(minY))
  const bx2 = Math.min(boardW, Math.ceil(maxX))
  const by2 = Math.min(boardH, Math.ceil(maxY))
  const bw = bx2 - bx
  const bh = by2 - by
  if (bw <= 0 || bh <= 0) return

  const sx = Math.min(tempCanvas.width - 1, Math.max(0, Math.floor(bx * dpr)))
  const sy = Math.min(tempCanvas.height - 1, Math.max(0, Math.floor(by * dpr)))
  const sw = Math.min(tempCanvas.width - sx, Math.max(1, Math.ceil(bw * dpr)))
  const sh = Math.min(tempCanvas.height - sy, Math.max(1, Math.ceil(bh * dpr)))
  targetCtx.globalCompositeOperation = 'source-over'
  targetCtx.globalAlpha = 1
  targetCtx.drawImage(tempCanvas, sx, sy, sw, sh, sx / dpr, sy / dpr, sw / dpr, sh / dpr)
}

/**
 * Compute safe DPR for a board size while staying well under Safari's 16.7M pixel Canvas limit.
 */
export function safeCanvasDpr(boardW, boardH) {
  const raw = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
  const area = Math.max(1, boardW * boardH)
  const maxDpr = Math.sqrt(14_000_000 / area)
  return Math.max(0.5, Math.min(raw, maxDpr))
}

/**
 * Render a batch of pencil strokes onto a tightly cropped high-DPI PNG data URL using the exact same
 * Canvas 2D graphite + paper-tooth engine as the live canvas, so exported SVG/PNG matches 1:1.
 * Returns null in headless / non-DOM environments (where toSvg falls back to SVG filter markup).
 */
export function renderPencilRunToPngDataUrl(strokes, boardW, boardH) {
  if (typeof document === 'undefined' || !Array.isArray(strokes) || !strokes.length || !boardW || !boardH) {
    return null
  }
  let sMinX = Infinity
  let sMinY = Infinity
  let sMaxX = -Infinity
  let sMaxY = -Infinity
  let maxSize = 3
  for (let i = 0; i < strokes.length; i++) {
    const st = strokes[i]
    if (st?.size > maxSize) maxSize = st.size
    const pts = st?.points
    if (!Array.isArray(pts)) continue
    for (let j = 0; j < pts.length; j++) {
      const px = pts[j][0]
      const py = pts[j][1]
      if (px < sMinX) sMinX = px
      if (py < sMinY) sMinY = py
      if (px > sMaxX) sMaxX = px
      if (py > sMaxY) sMaxY = py
    }
  }
  if (sMinX === Infinity) return null

  const pad = Math.ceil(Math.max(maxSize * 4.2, 42))
  const bx = Math.max(0, Math.floor(sMinX - pad))
  const by = Math.max(0, Math.floor(sMinY - pad))
  const bx2 = Math.min(boardW, Math.ceil(sMaxX + pad))
  const by2 = Math.min(boardH, Math.ceil(sMaxY + pad))
  const bw = bx2 - bx
  const bh = by2 - by
  if (bw <= 0 || bh <= 0) return null

  const dpr = Math.max(0.5, Math.min(2, Math.sqrt(10_000_000 / Math.max(1, bw * bh))))
  const cw = Math.max(1, Math.round(bw * dpr))
  const ch = Math.max(1, Math.round(bh * dpr))

  const raw = document.createElement('canvas')
  const temp = document.createElement('canvas')
  const out = document.createElement('canvas')
  try {
    raw.width = temp.width = out.width = cw
    raw.height = temp.height = out.height = ch
    const rawCtx = raw.getContext('2d')
    const tempCtx = temp.getContext('2d')
    const outCtx = out.getContext('2d')
    if (!rawCtx || !tempCtx || !outCtx) return null
    outCtx.setTransform(dpr, 0, 0, dpr, 0, 0)

    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i]
      if (!st?.points?.length) continue
      const shifted = {
        ...st,
        points: st.points.map(([x, y, ...rest]) => [x - bx, y - by, ...rest]),
      }
      drawPencilStrokeBuffered(raw, rawCtx, temp, tempCtx, outCtx, dpr, bw, bh, shifted, 1)
    }

    const href = out.toDataURL('image/png')
    if (!href || !href.startsWith('data:image/png')) return null
    return { href, x: bx, y: by, w: bw, h: bh }
  } catch {
    return null
  } finally {
    raw.width = raw.height = 0
    temp.width = temp.height = 0
    out.width = out.height = 0
  }
}
