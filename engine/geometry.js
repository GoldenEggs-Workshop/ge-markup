// Geometry, SVG path conversion, eraser layer partitioning, and hit-testing utilities.
import { getStroke, simplifyPoints, stabilizePoints } from './freehand.js'
import { PEN_BY_ID } from './pens.js'

const round1 = (n) => Math.round(n * 10) / 10
const round2 = (n) => Math.round(n * 100) / 100

let idCounter = 0

export function nextId() {
  return ++idCounter
}

export function rekeyStrokes(strokes) {
  return (Array.isArray(strokes) ? strokes : []).map((s, i) => ({ ...s, id: -(i + 1) }))
}

// C1-smooth midpoint Quadratic Bezier closed contour serializer (zero straight-line polygon jaggies!).
export function getSvgPathFromStroke(rings) {
  let d = ''
  for (const ring of rings) {
    const len = ring.length
    if (len < 3) continue
    const last = ring[len - 1]
    const first = ring[0]
    d += `M${round1((last[0] + first[0]) / 2)},${round1((last[1] + first[1]) / 2)}`
    for (let i = 0; i < len; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % len]
      d += `Q${round1(a[0])},${round1(a[1])} ${round1((a[0] + b[0]) / 2)},${round1((a[1] + b[1]) / 2)}`
    }
    d += 'Z'
  }
  return d
}

// Shared vertical chisel dimensions for highlighter single-tap stamp & cursor (100% WYSIWYG match).
export function highlighterStampMetrics(size) {
  const h = Math.max(12, Number(size) || 26)
  const w = Math.max(6, Math.round(h * 0.34))
  const rx = Math.round(Math.min(3.5, w * 0.42) * 10) / 10
  return { w, h, rx }
}

// Straighten tiny touchdown/lift-off micro-hooks on wide flat-cap highlighters so a small landing
// wobble or sideways dip never bends a 26px-wide stroke into a semicircular arc at the start or end cap.
// Purely local to the first/last ~10px -> 0.000000px drift on the already-drawn stroke body!
function trimChiselEndHooks(points) {
  if (points.length < 3) return points
  let out = points

  // 1. Straighten touchdown micro-jitter within first 10px
  const START_WIN = 10
  let startAnchor = -1
  for (let i = 1; i < out.length; i++) {
    if (Math.hypot(out[i][0] - out[0][0], out[i][1] - out[0][1]) >= START_WIN) {
      startAnchor = i
      break
    }
  }
  if (startAnchor >= 2) {
    out = [out[0], ...out.slice(startAnchor)]
  }

  // 2. If the remaining initial segment (<= 14px) is a sharp sideways/backward touchdown twitch (> 65 deg
  //    off the true glide direction), drop the landing twitch point so the chisel starts with a flat butt cap.
  if (out.length >= 3) {
    const d01 = Math.hypot(out[1][0] - out[0][0], out[1][1] - out[0][1])
    if (d01 <= 14) {
      let refIdx = -1
      for (let i = 2; i < out.length; i++) {
        if (Math.hypot(out[i][0] - out[1][0], out[i][1] - out[1][1]) >= 10) {
          refIdx = i
          break
        }
      }
      if (refIdx >= 2) {
        const dx1 = out[1][0] - out[0][0]
        const dy1 = out[1][1] - out[0][1]
        const dx2 = out[refIdx][0] - out[1][0]
        const dy2 = out[refIdx][1] - out[1][1]
        const l1 = Math.hypot(dx1, dy1)
        const l2 = Math.hypot(dx2, dy2)
        if (l1 > 0.5 && l2 > 0.5 && (dx1 * dx2 + dy1 * dy2) / (l1 * l2) < 0.42) {
          out = out.slice(1)
        }
      }
    }
  }

  // 3. Straighten lift-off micro-hook within last 8px
  const END_WIN = 8
  const last = out[out.length - 1]
  let endAnchor = -1
  for (let i = out.length - 2; i >= 0; i--) {
    if (Math.hypot(last[0] - out[i][0], last[1] - out[i][1]) >= END_WIN) {
      endAnchor = i
      break
    }
  }
  if (endAnchor >= 0 && endAnchor <= out.length - 3) {
    out = [...out.slice(0, endAnchor + 1), last]
  }
  return out
}

// Purely local Quadratic Bezier centerline path for uniform-width pens (fineliner & highlighter).
// Uses strictly local smoothing with ZERO global RDP so already-drawn segments stay 100% rock-solid
// while drawing (never shaking/wriggling!). When `sharpCorners` is true (highlighter), hard local turns
// (>= ~60 deg over a local +/-2 chord) emit crisp corner vertices (`L corner`) instead of rounded arcs,
// and micro touchdown/lift hooks are straightened so flat `butt` caps never curve into round ends.
export function centerlinePath(points, opts = {}) {
  if (!Array.isArray(points) || points.length < 2) return ''
  const sharpCorners = typeof opts === 'object' && opts !== null ? Boolean(opts.sharpCorners) : false
  const src = sharpCorners ? trimChiselEndHooks(points) : points
  const pts =
    src.length >= 3
      ? stabilizePoints(src, { step: sharpCorners ? 4.5 : 2.6, passes: 2 })
      : src
  if (pts.length < 2) return ''
  if (pts.length === 2) {
    return `M${round2(pts[0][0])},${round2(pts[0][1])}L${round2(pts[1][0])},${round2(pts[1][1])}`
  }
  let d = `M${round2(pts[0][0])},${round2(pts[0][1])}`
  const m0x = (pts[0][0] + pts[1][0]) / 2
  const m0y = (pts[0][1] + pts[1][1]) / 2
  d += `L${round2(m0x)},${round2(m0y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const cur = pts[i]
    const next = pts[i + 1]
    const mx = (cur[0] + next[0]) / 2
    const my = (cur[1] + next[1]) / 2
    let isCorner = false
    if (sharpCorners) {
      const mPrev = pts[Math.max(0, i - 2)]
      const mNext = pts[Math.min(pts.length - 1, i + 2)]
      const dx1 = cur[0] - mPrev[0]
      const dy1 = cur[1] - mPrev[1]
      const dx2 = mNext[0] - cur[0]
      const dy2 = mNext[1] - cur[1]
      const l1 = Math.hypot(dx1, dy1)
      const l2 = Math.hypot(dx2, dy2)
      if (l1 > 4 && l2 > 4) {
        const dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2)
        if (dot < 0.5) isCorner = true
      }
    }
    if (isCorner) {
      d += `L${round2(cur[0])},${round2(cur[1])}L${round2(mx)},${round2(my)}`
    } else {
      d += `Q${round2(cur[0])},${round2(cur[1])} ${round2(mx)},${round2(my)}`
    }
  }
  const end = pts[pts.length - 1]
  d += `L${round2(end[0])},${round2(end[1])}`
  return d
}

export function strokePath(pen, size, points, isComplete = true, shape = undefined) {
  const preset = PEN_BY_ID[pen] || PEN_BY_ID.pen
  const realPressure = !preset.ignorePressure && shape?.simulatePressure === false
  const opts = preset.options(size, { realPressure })
  const outline = getStroke(points, {
    ...opts,
    ...(preset.ignorePressure || shape?.simulatePressure === undefined
      ? null
      : { simulatePressure: shape.simulatePressure }),
    ...(shape?.taper === undefined ? null : { taperStart: shape.taper, taperEnd: shape.taper }),
    ...(shape?.nibAngle === undefined ? null : { nibAngle: shape.nibAngle }),
    last: isComplete,
  })
  return getSvgPathFromStroke(outline)
}

export function strokeAvgTilt(stroke) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length) return 0
  let sum = 0
  for (let i = 0; i < pts.length; i++) sum += pts[i][3] || 0
  return sum / pts.length
}

// Compute effective opacity for graphite pencil strokes based on average stylus pressure & tilt shading.
export function pencilEffectiveOpacity(stroke) {
  const base = stroke?.opacity ?? 0.9
  if (!stroke || stroke.pen !== 'pencil' || !stroke.points?.length) return base
  let pSum = 0
  let tSum = 0
  for (let i = 0; i < stroke.points.length; i++) {
    pSum += stroke.points[i][2] ?? 0.5
    tSum += stroke.points[i][3] ?? 0
  }
  const avgP = pSum / stroke.points.length
  const avgT = Math.min(1, Math.max(0, tSum / stroke.points.length))
  // If no hardware pressure AND no tilt (pure mouse), keep base opacity.
  if (stroke.shape?.simulatePressure !== false && avgT <= 0.01) return base
  const pressureScale =
    stroke.shape?.simulatePressure === false ? 0.45 + Math.min(1, Math.max(0, avgP)) * 0.6 : 1
  const tiltSoften = 1 - avgT * 0.48
  return Math.max(0.22, Math.min(1, base * pressureScale * tiltSoften))
}

export function dotRadius(size) {
  return Math.max(0.75, size / 2)
}

export function polylinePath(points) {
  if (!points || points.length === 0) return ''
  if (points.length === 1) {
    return `M${round2(points[0][0])} ${round2(points[0][1])} l0.01 0.01`
  }
  let d = `M${round2(points[0][0])} ${round2(points[0][1])}`
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2
    const my = (points[i][1] + points[i + 1][1]) / 2
    d += ` Q${round2(points[i][0])} ${round2(points[i][1])} ${round2(mx)} ${round2(my)}`
  }
  const last = points[points.length - 1]
  d += ` L${round2(last[0])} ${round2(last[1])}`
  return d
}

// Partition strokes into ink runs paired with all subsequent eraser strokes that cut through them.
export function eraseLayers(strokes) {
  const list = Array.isArray(strokes) ? strokes : []
  const eraserIndices = list.map((s, i) => (s?.erase ? i : -1)).filter((i) => i >= 0)
  const layers = []
  let ink = []
  list.forEach((s, i) => {
    if (!s || s.pen === 'text') return
    if (s.erase) {
      if (ink.length) {
        layers.push({ ink, erasers: eraserIndices.filter((e) => e > i - 1) })
        ink = []
      }
      return
    }
    ink.push(i)
  })
  if (ink.length) layers.push({ ink, erasers: [] })
  return layers
}

export function runPoints(from, to, pressure = 0.5) {
  const run = Math.hypot(to[0] - from[0], to[1] - from[1])
  const steps = Math.max(1, Math.round(run / 3))
  const out = []
  for (let i = 1; i <= steps; i++) {
    const f = i / steps
    out.push([
      from[0] + (to[0] - from[0]) * f,
      from[1] + (to[1] - from[1]) * f,
      pressure,
    ])
  }
  return out
}

export function distSqPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 0.0001) {
    const ex = px - ax
    const ey = py - ay
    return ex * ex + ey * ey
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq
  if (t < 0) t = 0
  else if (t > 1) t = 1
  const cx = ax + t * dx
  const cy = ay + t * dy
  const ex = px - cx
  const ey = py - cy
  return ex * ex + ey * ey
}

export function buildHitEntry(stroke, author, hitKey) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length || stroke.erase || stroke.pen === 'text') return null
  const radius = Math.max(9, (stroke.size || 4) * 0.65 + 6)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0]
    const y = pts[i][1]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return {
    hitKey,
    stroke,
    author,
    radiusSq: radius * radius,
    minX: minX - radius,
    minY: minY - radius,
    maxX: maxX + radius,
    maxY: maxY + radius,
  }
}

export function pointHitsEntry(bx, by, entry) {
  if (bx < entry.minX || bx > entry.maxX || by < entry.minY || by > entry.maxY) return false
  const pts = entry.stroke.points
  if (pts.length === 1) {
    const dx = bx - pts[0][0]
    const dy = by - pts[0][1]
    return dx * dx + dy * dy <= entry.radiusSq
  }
  for (let i = 0; i < pts.length - 1; i++) {
    if (distSqPointToSegment(bx, by, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= entry.radiusSq) {
      return true
    }
  }
  return false
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

export function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orient(ax, ay, bx, by, cx, cy)
  const o2 = orient(ax, ay, bx, by, dx, dy)
  const o3 = orient(cx, cy, dx, dy, ax, ay)
  const o4 = orient(cx, cy, dx, dy, bx, by)
  if ((o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0)) return true
  return false
}

// Exact whole-stroke hit test for Object Eraser: catches both direct touches and fast swipes across a stroke.
export function strokeHitsSegment(stroke, ax, ay, bx, by, radius = 10) {
  const pts = stroke?.points
  if (!Array.isArray(pts) || !pts.length || stroke.erase || stroke.pen === 'text') return false
  const tiltPad = stroke.pen === 'pencil' ? strokeAvgTilt(stroke) * 10 : 0
  const pad = Math.max(4, radius) + (stroke.size || 4) * 0.5 + tiltPad
  const padSq = pad * pad

  const segMinX = Math.min(ax, bx) - pad
  const segMaxX = Math.max(ax, bx) + pad
  const segMinY = Math.min(ay, by) - pad
  const segMaxY = Math.max(ay, by) + pad

  if (pts.length === 1) {
    const [px, py] = pts[0]
    if (px < segMinX || px > segMaxX || py < segMinY || py > segMaxY) return false
    return distSqPointToSegment(px, py, ax, ay, bx, by) <= padSq
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const x0 = pts[i][0]
    const y0 = pts[i][1]
    const x1 = pts[i + 1][0]
    const y1 = pts[i + 1][1]
    if (Math.max(x0, x1) < segMinX || Math.min(x0, x1) > segMaxX) continue
    if (Math.max(y0, y1) < segMinY || Math.min(y0, y1) > segMaxY) continue
    if (segmentsIntersect(ax, ay, bx, by, x0, y0, x1, y1)) return true
    if (
      distSqPointToSegment(ax, ay, x0, y0, x1, y1) <= padSq ||
      distSqPointToSegment(bx, by, x0, y0, x1, y1) <= padSq ||
      distSqPointToSegment(x0, y0, ax, ay, bx, by) <= padSq ||
      distSqPointToSegment(x1, y1, ax, ay, bx, by) <= padSq
    ) {
      return true
    }
  }
  return false
}
