// Pure-JS continuous single-contour variable-width freehand outline generator.
// Produces one clean closed boundary loop (left hull + end cap + right hull + start cap)
// ready for C1-smooth midpoint Quadratic Bezier serialization — zero jagged trapezoids!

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

function disc(cx, cy, r) {
  const steps = Math.max(12, Math.min(28, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.18 / Math.max(1, r))))))
  const ring = []
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return ring
}

function walk(points, streamline, step) {
  const t = 0.18 + (1 - streamline) * 0.82
  const smooth = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const p = smooth[smooth.length - 1]
    const pTilt = p[3] ?? 0
    const cTilt = points[i][3] ?? 0
    const pAz = typeof p[4] === 'number' ? p[4] : null
    const cAz = typeof points[i][4] === 'number' ? points[i][4] : null
    smooth.push([
      p[0] + (points[i][0] - p[0]) * t,
      p[1] + (points[i][1] - p[1]) * t,
      points[i][2],
      pTilt + (cTilt - pTilt) * 0.4,
      lerpAngle(pAz, cAz, 0.4),
    ])
  }
  const speed = [0]
  for (let i = 1; i < smooth.length; i++) speed.push(dist(smooth[i], smooth[i - 1]))

  const out = []
  let along = 0
  out.push({
    p: [smooth[0][0], smooth[0][1]],
    pressure: smooth[0][2] >= 0 ? smooth[0][2] : 0.5,
    tilt: smooth[0][3] > 0 ? smooth[0][3] : 0,
    azimuth: typeof smooth[0][4] === 'number' ? smooth[0][4] : null,
    speed: speed[0],
    along: 0,
  })
  let carry = 0
  for (let i = 1; i < smooth.length; i++) {
    const a = smooth[i - 1]
    const b = smooth[i]
    const seg = dist(a, b)
    if (seg < 0.001) continue
    let d = step - carry
    while (d <= seg) {
      const f = d / seg
      along += step
      const aTilt = a[3] > 0 ? a[3] : 0
      const bTilt = b[3] > 0 ? b[3] : 0
      const aAz = typeof a[4] === 'number' ? a[4] : null
      const bAz = typeof b[4] === 'number' ? b[4] : null
      const aP = a[2] >= 0 ? a[2] : 0.5
      const bP = b[2] >= 0 ? b[2] : 0.5
      out.push({
        p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
        pressure: aP + (bP - aP) * f,
        tilt: aTilt + (bTilt - aTilt) * f,
        azimuth: lerpAngle(aAz, bAz, f),
        speed: speed[i],
        along,
      })
      d += step
    }
    carry = seg - (d - step)
  }
  const last = smooth[smooth.length - 1]
  const tail = out[out.length - 1]
  if (dist(tail.p, last) > 0.25) {
    out.push({
      p: [last[0], last[1]],
      pressure: last[2] >= 0 ? last[2] : 0.5,
      tilt: last[3] > 0 ? last[3] : 0,
      azimuth: typeof last[4] === 'number' ? last[4] : null,
      speed: speed[speed.length - 1],
      along: tail.along + dist(tail.p, last),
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
    streamline = 0.5,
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
  const step = Math.max(1.6, Math.min(3.8, nib * 0.65))
  const pts = walk(raw, streamline, step)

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

  // Smooth radius envelope to prevent abrupt pressure bulges
  const win = Math.max(1, Math.min(4, Math.round(nib / step)))
  for (let pass = 0; pass < 2; pass++) {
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

  // Compute unit tangents along the spine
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

    // Check for sharp direction reversals (hairpin corners) and add clean rounded corner wrap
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
            // Turning toward +normal (left inside, right outside)
            const fromA = a1 - Math.PI / 2
            let sweep = a2 - Math.PI / 2 - fromA
            while (sweep < 0) sweep += Math.PI * 2
            if (sweep > Math.PI) sweep -= Math.PI * 2
            pushArc(right, pCurr[0], pCurr[1], r, fromA, sweep, 5)
            left.push([pCurr[0] + nx * r * 0.45, pCurr[1] + ny * r * 0.45])
            continue
          } else {
            // Turning toward -normal (right inside, left outside)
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

  // Assemble ONE single continuous closed contour: startCap -> left -> endCap -> reversed right
  const contour = []
  const first = pts[0].p
  const second = pts[1].p
  const startAngle = Math.atan2(second[1] - first[1], second[0] - first[0])
  if (!flatEnds) {
    // Sweep around start cap from right[0] (startAngle - PI/2) through back (startAngle - PI) to left[0] (startAngle - 3PI/2)
    pushArc(contour, first[0], first[1], radius[0], startAngle - Math.PI / 2, -Math.PI, 8)
  }

  for (let i = 0; i < left.length; i++) contour.push(left[i])

  const last = pts[n - 1].p
  const penult = pts[n - 2].p
  const endAngle = Math.atan2(last[1] - penult[1], last[0] - penult[0])
  if (!flatEnds) {
    // Sweep around end cap from left[last] (endAngle + PI/2) through front (endAngle) to right[last] (endAngle - PI/2)
    pushArc(contour, last[0], last[1], radius[n - 1], endAngle + Math.PI / 2, -Math.PI, 8)
  }

  for (let i = right.length - 1; i >= 0; i--) contour.push(right[i])

  const ring = cleanRing(contour)
  return ring.length >= 3 ? [ring] : [disc(first[0], first[1], Math.max(MIN_RADIUS, radius[0]))]
}
