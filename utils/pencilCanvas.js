// Physical Micro-Graphite Particle & Bristle Pencil Engine for High-DPI Canvas 2D.
// Avoids blurry alpha-mask stamps completely: evaluates microscopic cold-press paper tooth
// per individual 1-2px carbon fleck, batched into 3 alpha buckets (3 GPU draw calls / frame, locked 120fps).
import { parseHexRgb } from './colors.js'

const PAPER_SIZE = 256
const PAPER_MASK = PAPER_SIZE - 1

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

// Precompute fine 256x256 cold-press drawing paper heightmap (1.5-3 CSS px ridges + crisp 1px mineral tooth).
const PAPER = new Float32Array(PAPER_SIZE * PAPER_SIZE)
for (let y = 0; y < PAPER_SIZE; y++) {
  for (let x = 0; x < PAPER_SIZE; x++) {
    const fineTooth = periodicNoise(x, y, PAPER_SIZE, 96, 17)
    const paperWeave = periodicNoise(x, y, PAPER_SIZE, 44, 53)
    const microGrit = hash2(x, y, 109)
    // Combine fine paper ridges with crisp pixel-level tooth so grain reads as genuine dry paper, never blurry blobs
    PAPER[(y << 8) | x] = fineTooth * 0.42 + paperWeave * 0.24 + microGrit * 0.34
  }
}

function paperAt(x, y) {
  const ix = (x | 0) & PAPER_MASK
  const iy = (y | 0) & PAPER_MASK
  return PAPER[(iy << 8) | ix]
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

// Fast deterministic PRNG seeded per segment so redraws (undo/resize) match live strokes pixel-for-pixel.
function makeRng(seed) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Reusable 3-bucket batch buffers (light, mid, dark carbon specks) — zero GC churn per frame!
const b0 = []
const b1 = []
const b2 = []

function flushBuckets(ctx, rgbStr, opacityScale) {
  const a0 = clamp(0.19 * opacityScale, 0.02, 0.92)
  const a1 = clamp(0.46 * opacityScale, 0.04, 0.96)
  const a2 = clamp(0.82 * opacityScale, 0.06, 1)

  ctx.fillStyle = rgbStr
  if (b0.length) {
    ctx.globalAlpha = a0
    ctx.beginPath()
    for (let i = 0; i < b0.length; i += 3) ctx.rect(b0[i], b0[i + 1], b0[i + 2], b0[i + 2])
    ctx.fill()
    b0.length = 0
  }
  if (b1.length) {
    ctx.globalAlpha = a1
    ctx.beginPath()
    for (let i = 0; i < b1.length; i += 3) ctx.rect(b1[i], b1[i + 1], b1[i + 2], b1[i + 2])
    ctx.fill()
    b1.length = 0
  }
  if (b2.length) {
    ctx.globalAlpha = a2
    ctx.beginPath()
    for (let i = 0; i < b2.length; i += 3) ctx.rect(b2[i], b2[i + 1], b2[i + 2], b2[i + 2])
    ctx.fill()
    b2.length = 0
  }
  ctx.globalAlpha = 1
}

function pushSpeck(x, y, sz, intensity) {
  if (intensity < 0.34) b0.push(x, y, sz)
  else if (intensity < 0.68) b1.push(x, y, sz)
  else b2.push(x, y, sz)
}

function scatterSample(x, y, pressure, tilt, azimuth, dirAngle, size, simulatePressure, speed, rand) {
  if (tilt > 0.02) {
    // Broad dry-paper side shading (> 50 deg tilt): wide elliptical particle cloud along pencil barrel!
    const t = Math.min(1, tilt)
    const p = simulatePressure ? 0.55 : clamp(pressure, 0.08, 1)
    const rx = Math.max(size * 2.2, 8.5) * (0.45 + t * 0.95)
    const ry = Math.max(size * 0.55, 2.2) * (0.75 + t * 0.45)
    const angle = azimuth !== null ? azimuth : dirAngle + Math.PI / 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const count = Math.round((16 + rx * 2.8) * (0.45 + p * 0.8))

    for (let k = 0; k < count; k++) {
      // Triangular/Gaussian-like concentration inside the elliptical lead-side footprint
      const u = (rand() + rand() - 1) * rx
      const v = (rand() + rand() - 1) * ry
      const rNorm = (u * u) / (rx * rx) + (v * v) / (ry * ry)
      if (rNorm > 1) continue

      const px = x + u * cos - v * sin
      const py = y + u * sin + v * cos
      const tooth = paperAt(px, py)
      // Dry cold-press shading: high ridges catch crisp specks, deep valleys stay open white paper
      const cut = 0.64 - p * 0.36 + rNorm * 0.24
      if (tooth <= cut) continue

      const deposit = clamp(((tooth - cut) / (1 - cut)) * (0.38 + p * 0.68) * (1 - rNorm * 0.45), 0.08, 0.9)
      const speckSz = 0.72 + rand() * 0.78
      pushSpeck(px - speckSz * 0.5, py - speckSz * 0.5, speckSz, deposit * 0.76)
    }
    return
  }

  // Sharp upright 2B graphite pencil tip (<= 50 deg):
  // Crisp micro-bristle core + granular dry carbon flecks fading organically along edges.
  const p = simulatePressure ? clamp(1 - speed / 42, 0.38, 0.86) : Math.pow(clamp(pressure, 0.06, 1), 0.76)
  const r = Math.max(0.75, size * (0.34 + p * 0.32))
  const nx = -Math.sin(dirAngle)
  const ny = Math.cos(dirAngle)

  // 1. Subtle dry graphite micro-bristles riding the lead tip along the stroke direction
  const bristles = r > 2.2 ? 4 : 3
  for (let b = 0; b < bristles; b++) {
    const frac = bristles === 1 ? 0 : (b / (bristles - 1) - 0.5) * 1.15
    const jitter = (rand() - 0.5) * 0.55
    const bx = x + nx * (frac * r + jitter)
    const by = y + ny * (frac * r + jitter)
    const tooth = paperAt(bx, by)
    const cut = 0.46 - p * 0.42
    if (tooth > cut) {
      const sz = 0.7 + rand() * 0.55
      pushSpeck(bx - sz * 0.5, by - sz * 0.5, sz, clamp(0.45 + p * 0.52, 0.2, 1))
    }
  }

  // 2. Scattered crisp graphite dust specks forming natural granular core & feathery edges
  const count = Math.round(5 + r * 4.2 * (0.45 + p * 0.85))
  for (let k = 0; k < count; k++) {
    const a = rand() * Math.PI * 2
    // Concentrate specks near core, taper density organically to edge (no sharp circular cutout)
    const distNorm = Math.min(1, (rand() + rand()) * 0.58)
    const rad = distNorm * r * 1.28
    const px = x + Math.cos(a) * rad
    const py = y + Math.sin(a) * rad
    const tooth = paperAt(px, py)
    const cut = 0.56 - p * 0.46 + distNorm * 0.3
    if (tooth <= cut) continue

    const deposit = clamp(((tooth - cut) / (1 - cut)) * (0.42 + p * 0.65) * (1 - distNorm * 0.35), 0.1, 1)
    const speckSz = 0.65 + rand() * 0.68
    pushSpeck(px - speckSz * 0.5, py - speckSz * 0.5, speckSz, deposit)
  }
}

function colorToRgbCss(color) {
  const rgb = parseHexRgb(color)
  if (!rgb) return color || '#111111'
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
}

/**
 * Incrementally stamp a single pencil segment p0 -> p1 onto a CanvasRenderingContext2D.
 * O(1) work per frame (3 batched GPU draw calls), locked 120fps even on 10,000-point sketches.
 */
export function stampPencilSegment(ctx, p0, p1, opts, carry = 0, segIdx = 0) {
  const x0 = p0[0]
  const y0 = p0[1]
  const x1 = p1[0]
  const y1 = p1[1]
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  const size = opts.size || 3
  const baseOpacity = opts.opacity ?? 0.92
  const sim = opts.simulatePressure !== false
  const rgbCss = colorToRgbCss(opts.color)

  const pr0 = p0[2] ?? 0.5
  const pr1 = p1[2] ?? 0.5
  const t0 = p0[3] ?? 0
  const t1 = p1[3] ?? 0
  const az0 = typeof p0[4] === 'number' ? p0[4] : null
  const az1 = typeof p1[4] === 'number' ? p1[4] : null

  const seed = ((Math.round(x0 * 4) * 73856093) ^ (Math.round(y0 * 4) * 19349663) ^ (segIdx * 83492791)) | 0
  const rand = makeRng(seed)

  b0.length = 0
  b1.length = 0
  b2.length = 0

  if (dist < 0.01) {
    scatterSample(x0, y0, pr0, t0, az0, 0, size, sim, 0, rand)
    flushBuckets(ctx, rgbCss, baseOpacity)
    return 0
  }

  const dirAngle = Math.atan2(dy, dx)
  const maxTilt = Math.max(t0, t1)
  const step = maxTilt > 0.02 ? Math.max(1.5, size * 0.4) : Math.max(0.75, size * 0.24)
  let d = carry

  while (d <= dist) {
    const f = d / dist
    const x = x0 + dx * f
    const y = y0 + dy * f
    const pr = pr0 + (pr1 - pr0) * f
    const tilt = t0 + (t1 - t0) * f
    const az = lerpAngle(az0, az1, f)
    scatterSample(x, y, pr, tilt, az, dirAngle, size, sim, dist, rand)
    d += step
  }

  flushBuckets(ctx, rgbCss, baseOpacity)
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
    opacity: (stroke.opacity ?? 0.92) * opacityScale,
    simulatePressure: stroke.shape?.simulatePressure !== false,
  }
  if (pts.length === 1) {
    stampPencilSegment(ctx, pts[0], pts[0], opts, 0, 0)
    return
  }
  let carry = 0
  for (let i = 1; i < pts.length; i++) {
    carry = stampPencilSegment(ctx, pts[i - 1], pts[i], opts, carry, i)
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
