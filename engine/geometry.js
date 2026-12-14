// Geometry, SVG path conversion, eraser layer partitioning, and hit-testing utilities.
import { getStroke } from './freehand.js'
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

export function getSvgPathFromStroke(rings) {
  let d = ''
  for (const ring of rings) {
    if (ring.length < 3) continue
    d += `M${round1(ring[0][0])},${round1(ring[0][1])}`
    for (let i = 1; i < ring.length; i++) {
      d += `L${round1(ring[i][0])},${round1(ring[i][1])}`
    }
    d += 'Z'
  }
  return d
}

export function strokePath(pen, size, points, isComplete = true, shape = undefined) {
  const preset = PEN_BY_ID[pen] || PEN_BY_ID.pen
  const realPressure = shape?.simulatePressure === false
  const opts = preset.options(size, { realPressure })
  const outline = getStroke(points, {
    ...opts,
    ...(shape?.simulatePressure === undefined ? null : { simulatePressure: shape.simulatePressure }),
    ...(shape?.taper === undefined ? null : { taperStart: shape.taper, taperEnd: shape.taper }),
    ...(shape?.nibAngle === undefined ? null : { nibAngle: shape.nibAngle }),
    last: isComplete,
  })
  return getSvgPathFromStroke(outline)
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
