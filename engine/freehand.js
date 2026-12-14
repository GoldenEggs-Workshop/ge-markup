// Pure-JS freehand stroke polygon outline generator (adapted from drawesome, MIT).
// Supports [x, y, pressure], [x, y, pressure, tilt], and [x, y, pressure, tilt, azimuth] for pencil shading.

const FAST = 26
const RESPONSE_DISTANCE = 14
const MIN_RADIUS = 0.4
const TAPER_FLOOR = 0.2
const TAPER_TIP = 0.1
const OVERLAP = 0.35

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

function noise(from) {
  let h = (Math.round(from[0] * 16) * 374761393 + Math.round(from[1] * 16) * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return () => {
    h = (h + 1831565813) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function add(ring, into) {
  let twice = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    twice += a[0] * b[1] - b[0] * a[1]
  }
  into.push(twice < 0 ? ring.reverse() : ring)
}

function disc(cx, cy, r, into) {
  const steps = Math.max(
    10,
    Math.min(40, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.12 / r)))),
  )
  const rr = r / Math.cos(Math.PI / steps)
  const ring = []
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    ring.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr])
  }
  add(ring, into)
}

function lerpAngle(a, b, f) {
  if (a == null) return b ?? null
  if (b == null) return a
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (diff < -Math.PI) diff += Math.PI * 2
  return a + diff * f
}

function walk(points, streamline, step) {
  const t = 0.15 + (1 - streamline) * 0.85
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
    if (seg === 0) continue
    let d = step - carry
    while (d <= seg) {
      const f = d / seg
      along += step
      const aTilt = a[3] > 0 ? a[3] : 0
      const bTilt = b[3] > 0 ? b[3] : 0
      const aAz = typeof a[4] === 'number' ? a[4] : null
      const bAz = typeof b[4] === 'number' ? b[4] : null
      out.push({
        p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
        pressure: b[2] >= 0 ? b[2] : 0.5,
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
  if (dist(tail.p, last) > 0.01) {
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

export function getStroke(raw, options = {}) {
  const {
    size = 16,
    thinning = 0.5,
    streamline = 0.5,
    easing = (t) => t,
    simulatePressure = true,
    taperStart = 0,
    taperEnd = 0,
    variance = 0,
    nibAngle = 0,
    nibContrast = 0,
    openAt = 1,
    flatEnds = false,
    tiltSpread = 0,
    tiltMinSide = 0,
  } = options

  if (size <= 0 || !raw || raw.length === 0) return []
  const nib = size / 2
  const rings = []
  // Keep vertex count lean for long strokes on mobile/iPad while preserving smooth curves.
  const step = Math.max(2.2, Math.min(5, nib * 0.7))
  const pts = walk(raw, streamline, step)

  if (pts.length === 1) {
    const tilt = Math.max(0, Math.min(1, pts[0].tilt || 0))
    const effThin = thinning * (1 - tilt * 0.65)
    const open = simulatePressure
      ? 1 - effThin + effThin * easing(Math.max(0, Math.min(1, openAt)))
      : 1 - effThin + effThin * easing(Math.max(0, Math.min(1, pts[0].pressure)))
    const sideBoost = tiltSpread > 0 && tilt > 0 ? Math.max(nib * tiltSpread, tiltMinSide) * Math.pow(tilt, 1.1) : 0
    const r = (taperStart > 0 ? nib * TAPER_FLOOR : nib * open) + sideBoost
    disc(pts[0].p[0], pts[0].p[1], Math.max(MIN_RADIUS, r), rings)
    return rings
  }

  const total = pts[pts.length - 1].along
  let scale = 1
  let fadeIn = taperStart
  let fadeOut = taperEnd
  let bite = thinning
  let pulse = () => 1

  if (variance > 0) {
    const rnd = noise(raw[0])
    scale = 1 + (rnd() - 0.5) * 0.2 * variance
    fadeIn = taperStart * (0.55 + rnd() * 0.9)
    fadeOut = taperEnd * (0.55 + rnd() * 0.9)
    bite = Math.min(1, thinning * (0.7 + rnd() * 0.62))
    const phase1 = rnd() * Math.PI * 2
    const phase2 = rnd() * Math.PI * 2
    const phase3 = rnd() * Math.PI * 2
    const wave1 = 60 + rnd() * 90
    const wave2 = 26 + rnd() * 28
    const wave3 = 11 + rnd() * 10
    const depth = 0.115 * variance
    pulse = (along) =>
      1 +
      depth *
        (Math.sin(along / wave1 + phase1) * 0.5 +
          Math.sin(along / wave2 + phase2) * 0.32 +
          Math.sin(along / wave3 + phase3) * 0.18)
  }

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
    const tilt = Math.max(0, Math.min(1, pts[i].tilt || 0))
    const effBite = bite * (1 - tilt * 0.65)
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
          // Broadest when sweeping perpendicular to the pencil barrel, narrower when dragging along the barrel.
          const sinDiff = Math.abs(Math.sin(Math.atan2(dy, dx) - pts[i].azimuth))
          dirFactor = 0.42 + 0.58 * sinDiff
        }
      }
      const sideBoost = Math.max(nib * tiltSpread, tiltMinSide) * Math.pow(tilt, 1.1) * dirFactor
      r += sideBoost
    }
    r *= scale * pulse(pts[i].along)
    if (nibContrast > 0) {
      const span = Math.max(2, Math.round(nib / step))
      const prev = pts[Math.max(0, i - span)]
      const next = pts[Math.min(pts.length - 1, i + span)]
      const dx = next.p[0] - prev.p[0]
      const dy = next.p[1] - prev.p[1]
      const l = Math.hypot(dx, dy)
      if (l > 0) {
        const a = Math.atan2(dy, dx) - (nibAngle * Math.PI) / 180
        r *= 1 - nibContrast * (1 - Math.abs(Math.sin(a)))
      }
    }
    radius[i] = r
  }

  const win = Math.max(1, Math.round(nib / step))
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

  const inLen = Math.min(fadeIn, total * 0.5)
  const outLen = Math.min(fadeOut, total * 0.5)
  if (inLen > 0 || outLen > 0) {
    for (let i = 0; i < pts.length; i++) {
      const a = inLen > 0 ? Math.min(1, pts[i].along / inLen) : 1
      const b = outLen > 0 ? Math.min(1, (total - pts[i].along) / outLen) : 1
      const t = Math.min(a, b)
      const s = Math.pow(t, 0.55)
      radius[i] *= TAPER_TIP + (1 - TAPER_TIP) * s
    }
  }

  for (let i = 0; i < radius.length; i++) radius[i] = Math.max(MIN_RADIUS, radius[i])

  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i].p
    const [x1, y1] = pts[i + 1].p
    const dx = x1 - x0
    const dy = y1 - y0
    const l = Math.hypot(dx, dy)
    if (l === 0) continue
    const nx = -dy / l
    const ny = dx / l
    const ex = (dx / l) * OVERLAP
    const ey = (dy / l) * OVERLAP
    const ax = x0 - ex
    const ay = y0 - ey
    const bx = x1 + ex
    const by = y1 + ey
    const r0 = radius[i]
    const r1 = radius[i + 1]
    add(
      [
        [ax + nx * r0, ay + ny * r0],
        [bx + nx * r1, by + ny * r1],
        [bx - nx * r1, by - ny * r1],
        [ax - nx * r0, ay - ny * r0],
      ],
      rings,
    )
    const dxPrev = x0 - (pts[i - 1]?.p[0] ?? x0 - dx)
    const dyPrev = y0 - (pts[i - 1]?.p[1] ?? y0 - dy)
    const lPrev = Math.hypot(dxPrev, dyPrev) || 1
    const turn = Math.abs(Math.atan2(dy / l, dx / l) - Math.atan2(dyPrev / lPrev, dxPrev / lPrev))
    const bend = Math.min(turn, Math.PI * 2 - turn)
    const cap = i === 0 && !flatEnds
    if (cap || (i > 0 && Math.max(r0, r1) * bend > 0.28) || Math.abs(r1 - r0) > 0.7) {
      disc(x0, y0, r0, rings)
    }
  }

  if (!flatEnds) {
    const end = pts[pts.length - 1]
    disc(end.p[0], end.p[1], radius[radius.length - 1], rings)
  }

  return rings
}
