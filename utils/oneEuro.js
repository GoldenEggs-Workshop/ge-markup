// True Isotropic 2D One-Euro Filter (Casiez et al., CHI 2012) for Apple Pencil & mouse strokes.
// Uses ONE shared 2D speed cutoff for both X and Y so diagonal strokes never suffer asymmetric X/Y phase wobble.

function smoothingFactor(dt, cutoff) {
  const r = 2 * Math.PI * cutoff * dt
  return r / (r + 1)
}

export function createStrokeFilter({ minCutoff = 1.8, beta = 0.015, dCutoff = 2.5 } = {}) {
  let xPrev = null
  let yPrev = null
  let speedPrev = 0
  let pPrev = null
  let lastTs = 0

  return {
    reset() {
      xPrev = null
      yPrev = null
      speedPrev = 0
      pPrev = null
      lastTs = 0
    },
    filter(x, y, pressure, ts = 0) {
      if (xPrev === null) {
        xPrev = x
        yPrev = y
        speedPrev = 0
        pPrev = typeof pressure === 'number' ? pressure : null
        if (ts > 0) lastTs = ts
        return { x, y, pressure }
      }

      let dt = 1 / 120
      if (lastTs > 0 && ts > lastTs) {
        dt = Math.max(0.004, Math.min(0.05, (ts - lastTs) / 1000))
      }
      if (ts > 0) lastTs = ts

      // Isotropic 2D Euclidean velocity -> identical smoothing factor on X and Y (zero diagonal distortion!)
      const speed = Math.hypot(x - xPrev, y - yPrev) / dt
      const aD = smoothingFactor(dt, dCutoff)
      const speedHat = aD * speed + (1 - aD) * speedPrev
      speedPrev = speedHat

      const cutoff = minCutoff + beta * speedHat
      const a = smoothingFactor(dt, cutoff)
      const sx = a * x + (1 - a) * xPrev
      const sy = a * y + (1 - a) * yPrev
      xPrev = sx
      yPrev = sy

      let sp = pressure
      if (typeof pressure === 'number') {
        sp = pPrev === null ? pressure : pPrev * 0.5 + pressure * 0.5
        pPrev = sp
      }
      return { x: sx, y: sy, pressure: sp }
    },
  }
}
