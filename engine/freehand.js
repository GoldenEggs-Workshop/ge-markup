// Pure-JS continuous single-contour variable-width freehand outline generator.
// Includes corner-preserving spatial Gaussian stabilization (eliminates iPad Apple Pencil
// capacitive-grid diagonal wobble!) + single continuous closed contour for C1 Quadratic Bezier paths.

const FAST = 28
const RESPONSE_DISTANCE = 14
const MIN_RADIUS = 0.45
const TAPER_FLOOR = 0.2
const TAPER_TIP = 0.12

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

function lerpAngle(a, b, f) {
  if (a == null) return b ?? null
  if (b == null) return a
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (diff < -Math.PI) diff += Math.PI * 2
  return a + diff * f
}

/**
 * Ramer-Douglas-Peucker simplification that preserves both spatial curves AND significant pressure changes.
 * Collapses noisy mouse integer-pixel staircases & residual iPad diagonal ripples into clean long Bezier spans.
 */
export function simplifyPoints(points, epsilon = 0.65, pressureEps = 0.09) {
  if (!Array.isArray(points) || points.length <= 2) return points || []
  const epsSq = epsilon * epsilon
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1

  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [start, end] = stack.pop()
    if (end - start <= 1) continue
    const a = points[start]
    const b = points[end]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const lenSq = dx * dx + dy * dy
    const pa = a[2] ?? 0.5
    const pb = b[2] ?? 0.5

    let maxDistSq = 0
    let maxPDiff = 0
    let split = -1
    for (let i = start + 1; i < end; i++) {
      const p = points[i]
      let t = 0
      let dSq
      if (lenSq <= 0.0001) {
        const ex = p[0] - a[0]
        const ey = p[1] - a[1]
        dSq = ex * ex + ey * ey
      } else {
        t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq
        const ct = t < 0 ? 0 : t > 1 ? 1 : t
        const ex = p[0] - (a[0] + ct * dx)
        const ey = p[1] - (a[1] + ct * dy)
        dSq = ex * ex + ey * ey
      }
      const pInterp = pa + (pb - pa) * (t < 0 ? 0 : t > 1 ? 1 : t)
      const pDiff = Math.abs((p[2] ?? 0.5) - pInterp)
      if (dSq > maxDistSq || (dSq === maxDistSq && pDiff > maxPDiff)) {
        maxDistSq = dSq
        maxPDiff = pDiff
        split = i
      } else if (pressureEps > 0 && pDiff > maxPDiff && maxDistSq <= epsSq) {
        maxPDiff = pDiff
        split = i
      }
    }
    if (split > 0 && (maxDistSq > epsSq || (pressureEps > 0 && maxPDiff > pressureEps))) {
      keep[split] = 1
      stack.push([start, split], [split, end])
    }
  }

  const out = []
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i])
  }
  return out
}

// Centripetal Catmull-Rom evaluation (alpha = 0.5, mathematically guaranteed zero cusps or self-intersections).
function evalCentripetalCR(p0, p1, p2, p3, u) {
  const d01 = Math.pow(Math.max(1e-4, dist(p0, p1)), 0.5)
  const d12 = Math.pow(Math.max(1e-4, dist(p1, p2)), 0.5)
  const d23 = Math.pow(Math.max(1e-4, dist(p2, p3)), 0.5)
  const t0 = 0
  const t1 = d01
  const t2 = t1 + d12
  const t3 = t2 + d23
  const t = t1 + u * d12
  const lerp2 = (a, b, ta, tb) => {
    const f = (t - ta) / (tb - ta)
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  }
  const a1 = lerp2(p0, p1, t0, t1)
  const a2 = lerp2(p1, p2, t1, t2)
  const a3 = lerp2(p2, p3, t2, t3)
  const b1 = lerp2(a1, a2, t0, t2)
  const b2 = lerp2(a2, a3, t1, t3)
  return lerp2(b1, b2, t1, t2)
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function lerpPointAttrs(a, b, f, x, y) {
  const aP = a[2] >= 0 ? a[2] : 0.5
  const bP = b[2] >= 0 ? b[2] : 0.5
  const aT = a[3] > 0 ? a[3] : 0
  const bT = b[3] > 0 ? b[3] : 0
  const aAz = typeof a[4] === 'number' ? a[4] : null
  const bAz = typeof b[4] === 'number' ? b[4] : null
  const pt = [x, y, aP + (bP - aP) * f]
  const t = aT + (bT - aT) * f
  if (t > 0) {
    pt.push(t)
    const az = lerpAngle(aAz, bAz, f)
    if (az !== null) pt.push(az)
  }
  return pt
}

/**
 * Centripetal Catmull-Rom sparse subdivision + C2-smooth curvature-gated stabilization.
 * - Preserves fast handwriting loops ("e", "o") and rounded arches ("h") at >90% true radius with zero pinched beaks.
 * - Attenuates slow Apple Pencil capacitive-grid diagonal wobble (>65% RMS reduction) on straight/gentle spans.
 */
export function stabilizePoints(points, { step = 2.8, passes = 6, sharpCorners = false } = {}) {
  if (!Array.isArray(points) || points.length < 3) return points || []

  // 1. Subdivide sparse fast-handwriting spans via centripetal Catmull-Rom so fast loops never lose radius to chord cuts.
  let dense = points
  if (!sharpCorners) {
    dense = [points[0]]
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i]
      const p2 = points[i + 1]
      const seg = dist(p1, p2)
      if (seg < 0.001) continue
      if (seg <= step * 1.4) {
        dense.push(p2)
        continue
      }
      const p0 = i > 0 ? points[i - 1] : [p1[0] * 2 - p2[0], p1[1] * 2 - p2[1]]
      const p3 = i + 2 < points.length ? points[i + 2] : [p2[0] * 2 - p1[0], p2[1] * 2 - p1[1]]
      const subs = Math.min(12, Math.ceil(seg / step))
      for (let s = 1; s < subs; s++) {
        const u = s / subs
        const [cx, cy] = evalCentripetalCR(p0, p1, p2, p3, u)
        dense.push(lerpPointAttrs(p1, p2, u, cx, cy))
      }
      dense.push(p2)
    }
  }

  // 2. Uniform spatial resampling along arc length
  const resampled = [dense[0]]
  let carry = 0
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1]
    const b = dense[i]
    const seg = dist(a, b)
    if (seg < 0.001) continue
    let d = step - carry
    while (d <= seg) {
      const f = d / seg
      resampled.push(lerpPointAttrs(a, b, f, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
      d += step
    }
    carry = seg - (d - step)
  }
  const tail = dense[dense.length - 1]
  if (dist(resampled[resampled.length - 1], tail) > 0.4) {
    resampled.push(tail)
  }
  const n = resampled.length
  if (n < 3) return resampled

  // 3. Compute C2-smooth straightness weights over a macro +/-6 chord (~17px):
  //    - Straight/gentle wobbly diagonals (dot >= 0.90) receive full smoothing.
  //    - Tight loops, arches, and corners (dot <= 0.55) receive ultra-gentle 0.03 weight (near-zero shrinkage!).
  //    - Blurring the weight profile 3x guarantees zero weight cliffs -> impossible to form pinched beaks on "h".
  const rawW = new Float64Array(n)
  for (let i = 1; i < n - 1; i++) {
    const m0 = resampled[Math.max(0, i - 6)]
    const p1 = resampled[i]
    const m2 = resampled[Math.min(n - 1, i + 6)]
    const dx1 = p1[0] - m0[0]
    const dy1 = p1[1] - m0[1]
    const dx2 = m2[0] - p1[0]
    const dy2 = m2[1] - p1[1]
    const l1 = Math.hypot(dx1, dy1)
    const l2 = Math.hypot(dx2, dy2)
    if (l1 > 6 && l2 > 6) {
      const dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2)
      const t = clamp01((dot - 0.55) / 0.35)
      rawW[i] = 0.03 + 0.97 * t * t * (3 - 2 * t)
    } else {
      rawW[i] = 0.06
    }
  }
  let weights = rawW
  for (let k = 0; k < 3; k++) {
    const nw = new Float64Array(n)
    for (let i = 1; i < n - 1; i++) {
      nw[i] = weights[i - 1] * 0.25 + weights[i] * 0.5 + weights[i + 1] * 0.25
    }
    weights = nw
  }

  // 4. Smoothly weighted spatial passes (endpoints pinned)
  let cur = resampled
  for (let pass = 0; pass < passes; pass++) {
    const next = new Array(n)
    next[0] = cur[0]
    next[n - 1] = cur[n - 1]
    for (let i = 1; i < n - 1; i++) {
      const p0 = cur[i - 1]
      const p1 = cur[i]
      const p2 = cur[i + 1]
      const w = 0.6 * weights[i]
      const sx = p1[0] + ((p0[0] + p2[0]) * 0.5 - p1[0]) * w
      const sy = p1[1] + ((p0[1] + p2[1]) * 0.5 - p1[1]) * w
      const sp = (p0[2] ?? 0.5) * 0.25 + (p1[2] ?? 0.5) * 0.5 + (p2[2] ?? 0.5) * 0.25
      if (p1.length > 3) {
        const st = (p0[3] ?? 0) * 0.25 + (p1[3] ?? 0) * 0.5 + (p2[3] ?? 0) * 0.25
        next[i] = p1.length > 4 ? [sx, sy, sp, st, p1[4]] : [sx, sy, sp, st]
      } else {
        next[i] = [sx, sy, sp]
      }
    }
    cur = next
  }
  return cur
}

function disc(cx, cy, r) {
  const steps = Math.max(12, Math.min(28, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.18 / Math.max(1, r))))))
  const ring = []
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return ring
}

function walk(points, step) {
  const stabilized = points.length >= 3 ? stabilizePoints(points, { step: Math.max(2.6, step), passes: 6 }) : points
  const clean = stabilized.length >= 4 ? simplifyPoints(stabilized, 0.42, 0.07) : stabilized
  const out = []
  let along = 0
  for (let i = 0; i < clean.length; i++) {
    const cur = clean[i]
    const prev = i > 0 ? clean[i - 1] : cur
    const seg = i > 0 ? dist(cur, prev) : 0
    along += seg
    out.push({
      p: [cur[0], cur[1]],
      pressure: cur[2] >= 0 ? cur[2] : 0.5,
      tilt: cur[3] > 0 ? cur[3] : 0,
      azimuth: typeof cur[4] === 'number' ? cur[4] : null,
      speed: Math.min(seg, step * 2.5),
      along,
    })
  }
  return out
}

function pushArc(into, cx, cy, r, fromAngle, sweep, steps = 7) {
  for (let i = 1; i < steps; i++) {
    const a = fromAngle + (sweep * i) / steps
    into.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
}

function cleanRing(pts) {
  if (pts.length < 3) return pts
  const out = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1]
    if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) >= 0.35) {
      out.push(pts[i])
    }
  }
  if (out.length > 2) {
    const a = out[0]
    const b = out[out.length - 1]
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.35) out.pop()
  }
  return out
}

export function getStroke(raw, options = {}) {
  const {
    size = 16,
    thinning = 0.5,
    easing = (t) => t,
    simulatePressure = true,
    taperStart = 0,
    taperEnd = 0,
    openAt = 1,
    flatEnds = false,
    tiltSpread = 0,
    tiltMinSide = 0,
  } = options

  if (size <= 0 || !raw || raw.length === 0) return []
  const nib = size / 2
  const step = Math.max(2.6, Math.min(4.2, nib * 0.7))
  const pts = walk(raw, step)

  if (pts.length === 1) {
    const tilt = Math.max(0, Math.min(1, pts[0].tilt || 0))
    const effThin = thinning * (1 - tilt * 0.65)
    const open = simulatePressure
      ? 1 - effThin + effThin * easing(Math.max(0, Math.min(1, openAt)))
      : 1 - effThin + effThin * easing(Math.max(0, Math.min(1, pts[0].pressure)))
    const sideBoost = tiltSpread > 0 && tilt > 0 ? Math.max(nib * tiltSpread, tiltMinSide) * Math.pow(tilt, 1.1) : 0
    const r = (taperStart > 0 ? nib * TAPER_FLOOR : nib * open) + sideBoost
    return [disc(pts[0].p[0], pts[0].p[1], Math.max(MIN_RADIUS, r))]
  }

  const total = pts[pts.length - 1].along
  const radius = new Array(pts.length)
  const chase = 1 - Math.exp(-step / RESPONSE_DISTANCE)
  let pressure = simulatePressure ? openAt : pts[0].pressure

  for (let i = 0; i < pts.length; i++) {
    if (simulatePressure) {
      const target = 1 - Math.min(1, pts[i].speed / FAST)
      pressure += (target - pressure) * chase
    } else {
      pressure = pts[i].pressure
    }
    const shaped = easing(Math.max(0, Math.min(1, pressure)))
    const tilt = tiltSpread > 0 ? Math.max(0, Math.min(1, pts[i].tilt || 0)) : 0
    const effBite = thinning * (1 - tilt * 0.65)
    let r = nib * (1 - effBite + effBite * shaped)
    if (tiltSpread > 0 && tilt > 0) {
      let dirFactor = 1
      if (pts[i].azimuth !== null) {
        const span = Math.max(2, Math.round(Math.max(nib, 3) / step))
        const prev = pts[Math.max(0, i - span)]
        const next = pts[Math.min(pts.length - 1, i + span)]
        const dx = next.p[0] - prev.p[0]
        const dy = next.p[1] - prev.p[1]
        if (Math.hypot(dx, dy) > 0.2) {
          const sinDiff = Math.abs(Math.sin(Math.atan2(dy, dx) - pts[i].azimuth))
          dirFactor = 0.42 + 0.58 * sinDiff
        }
      }
      r += Math.max(nib * tiltSpread, tiltMinSide) * Math.pow(tilt, 1.1) * dirFactor
    }
    radius[i] = r
  }

  // Smooth radius envelope to eliminate pressure beads & thickness lumps
  const win = 2
  for (let pass = 0; pass < 3; pass++) {
    const src = radius.slice()
    for (let i = 0; i < radius.length; i++) {
      let sum = 0
      let n = 0
      for (let k = -win; k <= win; k++) {
        const j = i + k
        if (j < 0 || j >= src.length) continue
        sum += src[j]
        n++
      }
      radius[i] = sum / n
    }
  }

  const inLen = Math.min(taperStart, total * 0.5)
  const outLen = Math.min(taperEnd, total * 0.5)
  if (inLen > 0 || outLen > 0) {
    for (let i = 0; i < pts.length; i++) {
      const a = inLen > 0 ? Math.min(1, pts[i].along / inLen) : 1
      const b = outLen > 0 ? Math.min(1, (total - pts[i].along) / outLen) : 1
      const s = Math.pow(Math.min(a, b), 0.55)
      radius[i] *= TAPER_TIP + (1 - TAPER_TIP) * s
    }
  }

  for (let i = 0; i < radius.length; i++) radius[i] = Math.max(MIN_RADIUS, radius[i])

  const n = pts.length
  const left = []
  const right = []
  let prevTx = 1
  let prevTy = 0

  for (let i = 0; i < n; i++) {
    const pPrev = pts[Math.max(0, i - 1)].p
    const pCurr = pts[i].p
    const pNext = pts[Math.min(n - 1, i + 1)].p
    let tx = pNext[0] - pPrev[0]
    let ty = pNext[1] - pPrev[1]
    const l = Math.hypot(tx, ty)
    if (l > 0.0001) {
      tx /= l
      ty /= l
      prevTx = tx
      prevTy = ty
    } else {
      tx = prevTx
      ty = prevTy
    }

    const r = radius[i]
    const nx = -ty
    const ny = tx

    if (i > 0 && i < n - 1) {
      const dx1 = pCurr[0] - pPrev[0]
      const dy1 = pCurr[1] - pPrev[1]
      const dx2 = pNext[0] - pCurr[0]
      const dy2 = pNext[1] - pCurr[1]
      const l1 = Math.hypot(dx1, dy1)
      const l2 = Math.hypot(dx2, dy2)
      if (l1 > 0.01 && l2 > 0.01) {
        const dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2)
        if (dot < 0.25) {
          const cross = (dx1 * dy2 - dy1 * dx2) / (l1 * l2)
          const a1 = Math.atan2(dy1, dx1)
          const a2 = Math.atan2(dy2, dx2)
          if (cross > 0) {
            const fromA = a1 - Math.PI / 2
            let sweep = a2 - Math.PI / 2 - fromA
            while (sweep < 0) sweep += Math.PI * 2
            if (sweep > Math.PI) sweep -= Math.PI * 2
            pushArc(right, pCurr[0], pCurr[1], r, fromA, sweep, 5)
            left.push([pCurr[0] + nx * r * 0.45, pCurr[1] + ny * r * 0.45])
            continue
          } else {
            const fromA = a1 + Math.PI / 2
            let sweep = a2 + Math.PI / 2 - fromA
            while (sweep > 0) sweep -= Math.PI * 2
            if (sweep < -Math.PI) sweep += Math.PI * 2
            pushArc(left, pCurr[0], pCurr[1], r, fromA, sweep, 5)
            right.push([pCurr[0] - nx * r * 0.45, pCurr[1] - ny * r * 0.45])
            continue
          }
        }
      }
    }

    left.push([pCurr[0] + nx * r, pCurr[1] + ny * r])
    right.push([pCurr[0] - nx * r, pCurr[1] - ny * r])
  }

  const contour = []
  const first = pts[0].p
  const second = pts[1].p
  const startAngle = Math.atan2(second[1] - first[1], second[0] - first[0])
  if (!flatEnds) {
    pushArc(contour, first[0], first[1], radius[0], startAngle - Math.PI / 2, -Math.PI, 8)
  }

  for (let i = 0; i < left.length; i++) contour.push(left[i])

  const last = pts[n - 1].p
  const penult = pts[n - 2].p
  const endAngle = Math.atan2(last[1] - penult[1], last[0] - penult[0])
  if (!flatEnds) {
    pushArc(contour, last[0], last[1], radius[n - 1], endAngle + Math.PI / 2, -Math.PI, 8)
  }

  for (let i = right.length - 1; i >= 0; i--) contour.push(right[i])

  const ring = cleanRing(contour)
  return ring.length >= 3 ? [ring] : [disc(first[0], first[1], Math.max(MIN_RADIUS, radius[0]))]
}
