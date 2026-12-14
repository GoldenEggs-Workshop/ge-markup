// High-DPI Canvas 2D physical graphite pencil brush-stamp engine (120fps incremental O(1) rendering).
// Simulates real 2B graphite on cold-press sketching paper:
//   - Upright (<= 50 deg): crisp feathery-edge tip with paper-anchored tooth & pressure response
//   - Tilted (> 50 deg): wide elliptical azimuth-aligned dry-paper side shading, buildable across passes
import { parseHexRgb } from './colors.js'

const PAPER_SIZE = 128
const DAB_TIP = 24
const DAB_SHADE_W = 48
const DAB_SHADE_H = 24
const VARIANTS = 8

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

// Precompute seamless 128x128 cold-press paper height map once on load.
const PAPER = new Float32Array(PAPER_SIZE * PAPER_SIZE)
for (let y = 0; y < PAPER_SIZE; y++) {
  for (let x = 0; x < PAPER_SIZE; x++) {
    const bump = periodicNoise(x, y, PAPER_SIZE, 24, 13)
    const weave = periodicNoise(x, y, PAPER_SIZE, 56, 47)
    const grit = hash2(x, y, 89)
    PAPER[(y << 7) | x] = bump * 0.44 + weave * 0.36 + grit * 0.2
  }
}

function paperAt(x, y) {
  const ix = ((x | 0) & 127)
  const iy = ((y | 0) & 127)
  return PAPER[(iy << 7) | ix]
}

const spriteCache = new Map()

function buildDabCanvas(w, h, rgb, seed, shading) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(w, h)
  const d = img.data
  const cx = (w - 1) / 2
  const cy = (h - 1) / 2

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / cx
      const ny = (y - cy) / cy
      const r2 = nx * nx + ny * ny
      if (r2 >= 1) continue

      const coarse = periodicNoise(x, y, w, shading ? 10 : 7, seed)
      const fine = hash2(x, y, seed + 53)
      const grain = coarse * 0.52 + fine * 0.48

      let alpha
      if (shading) {
        // Soft feathery elliptical dry-graphite shading dab with open paper pores
        const falloff = Math.pow(1 - r2, 1.35)
        const ridge = grain < 0.36 ? 0 : Math.pow((grain - 0.36) / 0.64, 0.85)
        alpha = falloff * ridge
      } else {
        // Feathery 2B pencil tip dab: granular core that dissolves into powdery flecks at perimeter
        const falloff = Math.pow(1 - r2, 1.25)
        const threshold = 0.16 + r2 * 0.42
        const ridge = grain < threshold ? 0 : Math.min(1, (grain - threshold) / (1 - threshold) * 1.25)
        alpha = falloff * ridge
      }

      const idx = (y * w + x) * 4
      d[idx] = rgb[0]
      d[idx + 1] = rgb[1]
      d[idx + 2] = rgb[2]
      d[idx + 3] = Math.round(Math.min(1, alpha) * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function getDabSprites(color) {
  const key = String(color || '#111111').toLowerCase()
  const hit = spriteCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return null

  const rgb = parseHexRgb(key) || [17, 17, 17]
  const tip = []
  const shade = []
  for (let i = 0; i < VARIANTS; i++) {
    tip.push(buildDabCanvas(DAB_TIP, DAB_TIP, rgb, 101 + i * 17, false))
    shade.push(buildDabCanvas(DAB_SHADE_W, DAB_SHADE_H, rgb, 307 + i * 23, true))
  }
  const bundle = { tip, shade }
  if (spriteCache.size >= 24) {
    const first = spriteCache.keys().next().value
    if (first) spriteCache.delete(first)
  }
  spriteCache.set(key, bundle)
  return bundle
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

function stampPoint(ctx, sprites, x, y, pressure, tilt, azimuth, dirAngle, size, baseOpacity, simulatePressure, speed) {
  const variant = (((x | 0) * 7 + (y | 0) * 13) & 7)
  const tooth = paperAt(x, y)

  if (tilt > 0.02) {
    // Broad dry-paper graphite side shading (> 50 deg tilt)
    const t = Math.min(1, tilt)
    const p = simulatePressure ? 0.55 : clamp(pressure, 0.08, 1)
    const broadW = Math.max(size * 3.4, 15) * (0.38 + t * 0.92)
    const broadH = Math.max(size * 1.15, 4.4) * (0.72 + t * 0.42)
    const angle = azimuth !== null ? azimuth : dirAngle + Math.PI / 2
    const toothMod = clamp((tooth - (0.52 - p * 0.34)) * 2.3, 0.08, 1)
    const alpha = clamp(baseOpacity * (0.09 + p * 0.28) * (1 - t * 0.18) * toothMod, 0.025, 0.4)

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.drawImage(sprites.shade[variant], -broadW * 0.5, -broadH * 0.5, broadW, broadH)
    ctx.restore()
    return
  }

  // Sharp upright 2B pencil tip (<= 50 deg)
  const p = simulatePressure ? clamp(1 - speed / 42, 0.36, 0.84) : Math.pow(clamp(pressure, 0.05, 1), 0.78)
  const diam = Math.max(2.0, size * (0.68 + p * 0.56))
  const toothMod = clamp((tooth - (0.44 - p * 0.38)) * 2.1, 0.18, 1)
  const alpha = clamp(baseOpacity * (0.18 + p * 0.58) * toothMod, 0.05, 0.86)

  ctx.globalAlpha = alpha
  ctx.drawImage(sprites.tip[variant], x - diam * 0.5, y - diam * 0.5, diam, diam)
}

/**
 * Incrementally stamp a single pencil segment p0 -> p1 onto a CanvasRenderingContext2D.
 * O(1) work per frame for locked 120fps live sketching even on 10,000-point strokes.
 * Returns updated residual step carry.
 */
export function stampPencilSegment(ctx, p0, p1, opts, carry = 0) {
  const sprites = getDabSprites(opts.color)
  if (!sprites) return 0

  const x0 = p0[0]
  const y0 = p0[1]
  const x1 = p1[0]
  const y1 = p1[1]
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  const size = opts.size || 3
  const baseOpacity = opts.opacity ?? 0.9
  const sim = opts.simulatePressure !== false

  const pr0 = p0[2] ?? 0.5
  const pr1 = p1[2] ?? 0.5
  const t0 = p0[3] ?? 0
  const t1 = p1[3] ?? 0
  const az0 = typeof p0[4] === 'number' ? p0[4] : null
  const az1 = typeof p1[4] === 'number' ? p1[4] : null

  if (dist < 0.01) {
    stampPoint(ctx, sprites, x0, y0, pr0, t0, az0, 0, size, baseOpacity, sim, 0)
    return 0
  }

  const dirAngle = Math.atan2(dy, dx)
  const maxTilt = Math.max(t0, t1)
  const step = maxTilt > 0.02 ? Math.max(1.8, size * 0.42) : Math.max(0.85, size * 0.28)
  let d = carry

  while (d <= dist) {
    const f = d / dist
    const x = x0 + dx * f
    const y = y0 + dy * f
    const pr = pr0 + (pr1 - pr0) * f
    const tilt = t0 + (t1 - t0) * f
    const az = lerpAngle(az0, az1, f)
    stampPoint(ctx, sprites, x, y, pr, tilt, az, dirAngle, size, baseOpacity, sim, dist)
    d += step
  }
  return d - dist
}

/**
 * Render a full committed pencil stroke onto ctx (with optional opacity multiplier for erase preview).
 */
export function drawPencilStroke(ctx, stroke, opacityScale = 1) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length) return
  const opts = {
    color: stroke.color || '#111111',
    size: stroke.size || 3,
    opacity: (stroke.opacity ?? 0.9) * opacityScale,
    simulatePressure: stroke.shape?.simulatePressure !== false,
  }
  if (pts.length === 1) {
    stampPencilSegment(ctx, pts[0], pts[0], opts, 0)
    return
  }
  let carry = 0
  for (let i = 1; i < pts.length; i++) {
    carry = stampPencilSegment(ctx, pts[i - 1], pts[i], opts, carry)
  }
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
