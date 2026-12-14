// Apple PencilKit-grade Soft-Gaussian + Retina World-Locked Micro-Grain Pencil Engine.
// Architecture:
//   1. Smooth Gaussian radial/elliptical brush body stamped incrementally onto a tiny reusable scratch buffer
//      (soft velvety edges, zero hard vector boundary, zero parallel stripes, zero pixel squares).
//   2. World-locked 1:1 Retina high-frequency micro-grain paper texture (4 pressure-adaptive fill levels)
//      applied via a single GPU `destination-in` pass per chunk (zero low-frequency blotches / cow-spots!).
//   3. Single `drawImage` blit onto the main pencil canvas -> O(1) incremental 120fps performance.
import { parseHexRgb } from './colors.js'

const GRAIN_PX = 256
const SCRATCH_CSS = 192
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

// High-frequency uniform Retina paper micro-grain (ZERO low-frequency blotches!).
// Every 4x4 block has uniform mean density, matching Apple PencilKit's fine sandpaper micro-tooth.
let grainCanvases = null
let grainPatterns = null
let grainPatternCtx = null

function ensureGrainCanvases() {
  if (grainCanvases || typeof document === 'undefined') return grainCanvases
  // Compute base high-frequency micro-tooth field once at 256x256 native Retina pixels (= 128x128 CSS px)
  const field = new Float32Array(GRAIN_PX * GRAIN_PX)
  for (let y = 0; y < GRAIN_PX; y++) {
    for (let x = 0; x < GRAIN_PX; x++) {
      const fine1 = hash2(x, y, 37) // 1 device-px crisp sandpaper grit
      const fine2 = periodicNoise(x, y, GRAIN_PX, 128, 73) // 2 device-px fine paper pore
      const micro = periodicNoise(x, y, GRAIN_PX, 64, 149) // 4 device-px subtle tooth
      // High-frequency dominant -> completely uniform, zero blotchy cow-spots!
      field[(y << 8) | x] = fine1 * 0.48 + fine2 * 0.34 + micro * 0.18
    }
  }

  // 4 pressure-adaptive paper-tooth fill curves (light airy salt-and-pepper -> rich burnished graphite)
  const levels = [
    { cut: 0.56, floor: 0.0, gamma: 0.78 }, // Level 0: very light touch / airy tilted shading
    { cut: 0.43, floor: 0.02, gamma: 0.72 }, // Level 1: light-medium sketch
    { cut: 0.30, floor: 0.09, gamma: 0.66 }, // Level 2: normal firm 2B graphite
    { cut: 0.18, floor: 0.26, gamma: 0.60 }, // Level 3: heavy dark burnish
  ]

  grainCanvases = levels.map(({ cut, floor, gamma }) => {
    const c = document.createElement('canvas')
    c.width = GRAIN_PX
    c.height = GRAIN_PX
    const ctx = c.getContext('2d')
    if (!ctx) return c
    const img = ctx.createImageData(GRAIN_PX, GRAIN_PX)
    const d = img.data
    for (let i = 0; i < field.length; i++) {
      const v = field[i]
      let a
      if (v <= cut) {
        a = floor
      } else {
        const norm = (v - cut) / (1 - cut)
        a = floor + (1 - floor) * Math.pow(norm, gamma)
      }
      const idx = i * 4
      d[idx] = 255
      d[idx + 1] = 255
      d[idx + 2] = 255
      d[idx + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
    ctx.putImageData(img, 0, 0)
    return c
  })
  return grainCanvases
}

function getGrainPattern(ctx, level) {
  const canvases = ensureGrainCanvases()
  if (!canvases) return null
  if (!grainPatterns || grainPatternCtx !== ctx) {
    grainPatternCtx = ctx
    const canScale = typeof DOMMatrix !== 'undefined'
    grainPatterns = canvases.map((c) => {
      const pat = ctx.createPattern(c, 'repeat')
      if (pat && canScale && typeof pat.setTransform === 'function') {
        // Map 256x256 native pixels into 128x128 CSS px for 1:1 Retina micro-grain crispness!
        pat.setTransform(new DOMMatrix().scale(0.5, 0.5))
      }
      return pat
    })
  }
  return grainPatterns[clamp(level, 0, grainPatterns.length - 1)]
}

// Smooth Gaussian radial brush sprites cached per color (upright crisp core + tilted velvety shader)
const tipCache = new Map()

function buildGaussianSprite(rgb, exponent) {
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
      // Smooth Gaussian-like radial falloff reaching exactly 0 at r = 1 (feathery velvety boundary!)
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
    // Upright tip: firm center, softly feathered rim
    tip: buildGaussianSprite(rgb, 1.35),
    // Tilted shading tip: plush velvety wide Gaussian falloff (matches Apple PencilKit shading!)
    shade: buildGaussianSprite(rgb, 2.15),
  }
  if (tipCache.size >= 24) {
    const first = tipCache.keys().next().value
    if (first) tipCache.delete(first)
  }
  tipCache.set(key, bundle)
  return bundle
}

// Tiny reusable scratch canvas for per-chunk world-locked grain compositing (0 allocations per frame!)
let scratchCanvas = null
let scratchCtx = null
let scratchDpr = 0

function getScratch(dpr) {
  if (typeof document === 'undefined') return null
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas')
    scratchCtx = scratchCanvas.getContext('2d')
  }
  const bw = Math.round(SCRATCH_CSS * dpr)
  if (scratchCanvas.width !== bw || scratchDpr !== dpr) {
    scratchCanvas.width = bw
    scratchCanvas.height = bw
    scratchDpr = dpr
    grainPatternCtx = null // rebind patterns to resized context if needed
  }
  return { canvas: scratchCanvas, ctx: scratchCtx }
}

function stampChunk(ctx, dpr, x0, y0, x1, y1, pr0, pr1, t0, t1, az0, az1, opts, carry) {
  const sprites = getTipSprites(opts.color)
  const scratch = getScratch(dpr)
  if (!sprites || !scratch || !scratch.ctx) return 0

  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  const size = opts.size || 3
  const baseOpacity = opts.opacity ?? 0.92
  const sim = opts.simulatePressure !== false

  const avgP = sim
    ? clamp(1 - dist / 46, 0.38, 0.82)
    : clamp((pr0 + pr1) * 0.5, 0.04, 1)
  const maxTilt = Math.max(t0, t1)
  const isTilted = maxTilt > 0.02

  // Compute max footprint radius for tight dirty-rect bounds inside scratch canvas
  const maxRx = isTilted
    ? Math.max(size * 2.7, 10.5) * (0.45 + maxTilt * 0.95)
    : Math.max(1.1, size * (0.48 + avgP * 0.24))
  const pad = Math.ceil(maxRx + 4)
  const ox = Math.floor(Math.min(x0, x1) - pad)
  const oy = Math.floor(Math.min(y0, y1) - pad)
  const bw = Math.min(SCRATCH_CSS, Math.max(8, Math.ceil(Math.max(x0, x1) + pad) - ox))
  const bh = Math.min(SCRATCH_CSS, Math.max(8, Math.ceil(Math.max(y0, y1) + pad) - oy))

  const sCtx = scratch.ctx
  sCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  sCtx.globalCompositeOperation = 'source-over'
  sCtx.globalAlpha = 1
  sCtx.clearRect(0, 0, bw, bh)

  // 1. Stamp smooth Gaussian brush dabs along the chunk onto scratch canvas
  const dirAngle = dist > 0.01 ? Math.atan2(dy, dx) : 0
  let nextCarry = 0

  if (dist < 0.05) {
    const p = sim ? 0.6 : clamp(pr0, 0.05, 1)
    if (isTilted) {
      const rx = Math.max(size * 2.7, 10.5) * (0.45 + t0 * 0.95)
      const ry = Math.max(size * 1.15, 4.6) * (0.68 + t0 * 0.48)
      const angle = az0 !== null ? az0 : 0
      sCtx.save()
      sCtx.globalAlpha = clamp(0.26 + p * 0.58, 0.14, 0.85)
      sCtx.translate(x0 - ox, y0 - oy)
      sCtx.rotate(angle)
      sCtx.drawImage(sprites.shade, -rx, -ry, rx * 2, ry * 2)
      sCtx.restore()
    } else {
      const r = Math.max(1.15, size * (0.46 + p * 0.24))
      sCtx.globalAlpha = clamp(0.28 + p * 0.68, 0.16, 0.96)
      sCtx.drawImage(sprites.tip, x0 - ox - r, y0 - oy - r, r * 2, r * 2)
    }
  } else {
    const step = isTilted ? Math.max(1.4, size * 0.36) : Math.max(0.65, size * 0.22)
    let d = carry
    while (d <= dist) {
      const f = d / dist
      const lx = x0 + dx * f - ox
      const ly = y0 + dy * f - oy
      const pr = pr0 + (pr1 - pr0) * f
      const tilt = t0 + (t1 - t0) * f
      const az = lerpAngle(az0, az1, f)
      const p = sim ? avgP : clamp(pr, 0.04, 1)

      if (tilt > 0.02) {
        const rx = Math.max(size * 2.7, 10.5) * (0.45 + tilt * 0.95)
        const ry = Math.max(size * 1.15, 4.6) * (0.68 + tilt * 0.48)
        const angle = az !== null ? az : dirAngle + Math.PI / 2
        // Soft velvety buildable alpha: light pressure = airy veil, firm pressure = rich charcoal
        sCtx.save()
        sCtx.globalAlpha = clamp(0.06 + Math.pow(p, 1.05) * 0.28, 0.03, 0.38)
        sCtx.translate(lx, ly)
        sCtx.rotate(angle)
        sCtx.drawImage(sprites.shade, -rx, -ry, rx * 2, ry * 2)
        sCtx.restore()
      } else {
        // Upright pencil: crisp narrow width (barely swells), pressure smoothly drives darkness from pale grey -> rich 2B!
        const r = Math.max(1.1, size * (0.44 + p * 0.22))
        sCtx.globalAlpha = clamp(0.07 + Math.pow(p, 1.15) * 0.48, 0.04, 0.62)
        sCtx.drawImage(sprites.tip, lx - r, ly - r, r * 2, r * 2)
      }
      d += step
    }
    nextCarry = d - dist
  }

  // 2. Apply world-locked 1:1 Retina high-frequency micro-grain paper tooth in ONE single GPU pass!
  const effectiveDensity = isTilted ? avgP * (1 - maxTilt * 0.28) : avgP
  const grainLevel =
    effectiveDensity < 0.28 ? 0 : effectiveDensity < 0.55 ? 1 : effectiveDensity < 0.82 ? 2 : 3
  const pat = getGrainPattern(sCtx, grainLevel)
  if (pat) {
    sCtx.globalCompositeOperation = 'destination-in'
    sCtx.globalAlpha = 1
    sCtx.save()
    sCtx.translate(-ox, -oy)
    sCtx.fillStyle = pat
    sCtx.fillRect(ox, oy, bw, bh)
    sCtx.restore()
  }

  // 3. Blit the textured velvety graphite chunk onto the main pencil canvas (clamped to scratch bounds for Safari!)
  const chunkAlpha = isTilted
    ? baseOpacity * (0.34 + Math.pow(avgP, 0.9) * 0.62)
    : baseOpacity * (0.28 + Math.pow(avgP, 0.85) * 0.72)

  const sw = Math.min(scratch.canvas.width, Math.max(1, Math.round(bw * dpr)))
  const sh = Math.min(scratch.canvas.height, Math.max(1, Math.round(bh * dpr)))
  ctx.globalAlpha = clamp(chunkAlpha, 0.06, 1)
  ctx.drawImage(scratch.canvas, 0, 0, sw, sh, ox, oy, sw / dpr, sh / dpr)
  ctx.globalAlpha = 1
  return nextCarry
}

/**
 * Incrementally draw a single pencil segment p0 -> p1 onto a CanvasRenderingContext2D.
 * Splits long fast flicks into <=64px chunks so everything fits inside the tiny 192x192 GPU scratch buffer.
 */
export function stampPencilSegment(ctx, p0, p1, opts, carry = 0) {
  const x0 = p0[0]
  const y0 = p0[1]
  const x1 = p1[0]
  const y1 = p1[1]
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  const dpr = opts.dpr || 2

  const pr0 = p0[2] ?? 0.5
  const pr1 = p1[2] ?? 0.5
  const t0 = p0[3] ?? 0
  const t1 = p1[3] ?? 0
  const az0 = typeof p0[4] === 'number' ? p0[4] : null
  const az1 = typeof p1[4] === 'number' ? p1[4] : null

  if (dist <= 64) {
    return stampChunk(ctx, dpr, x0, y0, x1, y1, pr0, pr1, t0, t1, az0, az1, opts, carry)
  }

  const chunks = Math.ceil(dist / 64)
  let c = carry
  for (let i = 0; i < chunks; i++) {
    const f0 = i / chunks
    const f1 = (i + 1) / chunks
    c = stampChunk(
      ctx,
      dpr,
      x0 + dx * f0,
      y0 + dy * f0,
      x0 + dx * f1,
      y0 + dy * f1,
      pr0 + (pr1 - pr0) * f0,
      pr0 + (pr1 - pr0) * f1,
      t0 + (t1 - t0) * f0,
      t0 + (t1 - t0) * f1,
      lerpAngle(az0, az1, f0),
      lerpAngle(az0, az1, f1),
      opts,
      c,
    )
  }
  return c
}

/**
 * Render a full committed pencil stroke onto ctx (with optional opacity multiplier for erase preview).
 */
export function drawPencilStroke(ctx, stroke, opacityScale = 1, dpr = 2) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length) return
  const opts = {
    color: stroke.color || '#111111',
    size: stroke.size || 3,
    opacity: (stroke.opacity ?? 0.92) * opacityScale,
    simulatePressure: stroke.shape?.simulatePressure !== false,
    dpr,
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
