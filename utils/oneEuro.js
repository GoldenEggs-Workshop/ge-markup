// Adaptive One-Euro Filter (Casiez et al., CHI 2012) for stylus & mouse strokes.
// Eliminates high-frequency hand jitter at low speeds while keeping near-zero latency during fast strokes.

function smoothingFactor(dt, cutoff) {
  const r = 2 * Math.PI * cutoff * dt
  return r / (r + 1)
}

function createAxisFilter(minCutoff, beta, dCutoff) {
  let xPrev = null
  let dxPrev = 0
  return {
    reset() {
      xPrev = null
      dxPrev = 0
    },
    filter(x, dt) {
      if (xPrev === null) {
        xPrev = x
        dxPrev = 0
        return x
      }
      const dx = (x - xPrev) / dt
      const aD = smoothingFactor(dt, dCutoff)
      const dxHat = aD * dx + (1 - aD) * dxPrev
      const cutoff = minCutoff + beta * Math.abs(dxHat)
      const a = smoothingFactor(dt, cutoff)
      const xHat = a * x + (1 - a) * xPrev
      xPrev = xHat
      dxPrev = dxHat
      return xHat
    },
  }
}

export function createStrokeFilter({ minCutoff = 3.0, beta = 0.06, dCutoff = 4.0 } = {}) {
  const fx = createAxisFilter(minCutoff, beta, dCutoff)
  const fy = createAxisFilter(minCutoff, beta, dCutoff)
  let lastTs = 0
  let pPrev = null

  return {
    reset() {
      fx.reset()
      fy.reset()
      lastTs = 0
      pPrev = null
    },
    filter(x, y, pressure, ts = 0) {
      let dt = 1 / 120
      if (lastTs > 0 && ts > lastTs) {
        dt = Math.max(0.002, Math.min(0.05, (ts - lastTs) / 1000))
      }
      if (ts > 0) lastTs = ts
      const sx = fx.filter(x, dt)
      const sy = fy.filter(y, dt)
      let sp = pressure
      if (typeof pressure === 'number') {
        sp = pPrev === null ? pressure : pPrev * 0.42 + pressure * 0.58
        pPrev = sp
      }
      return { x: sx, y: sy, pressure: sp }
    },
  }
}
