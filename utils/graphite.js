// Procedural GPU-cached organic cold-press paper-tooth graphite texture tiles for 120fps pencil rendering.
// Replaces slow CPU <feTurbulence> filters with seamless 128x128 tiled PNG <pattern> fills.
import { parseHexRgb } from './colors.js'

const TILE = 128
const tileCache = new Map()

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function tileValueNoise(x, y, period, seed) {
  const gx = (x / TILE) * period
  const gy = (y / TILE) * period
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

export function graphiteKey(color, shading = false) {
  return `${String(color || '#111111').toLowerCase()}|${shading ? 's' : 't'}`
}

export function getGraphiteTile(color, shading = false) {
  if (typeof document === 'undefined') return null
  const key = graphiteKey(color, shading)
  const cached = tileCache.get(key)
  if (cached) return cached

  const rgb = parseHexRgb(color) || [17, 17, 17]
  const canvas = document.createElement('canvas')
  canvas.width = TILE
  canvas.height = TILE
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const img = ctx.createImageData(TILE, TILE)
  const data = img.data
  const seed = shading ? 29 : 11

  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      // Multi-scale seamless cold-press paper grain: broad tooth + fine fiber + crisp 1px graphite flecks
      const tooth = tileValueNoise(x, y, 16, seed)
      const fiber = tileValueNoise(x, y, 42, seed + 37)
      const fleck = hash2(x, y, seed + 101)
      const v = tooth * 0.34 + fiber * 0.34 + fleck * 0.32

      let a
      if (shading) {
        // Broad side-of-lead shading: open transparent paper valleys + crisp dry graphite ridges
        a = v < 0.44 ? 0 : Math.min(1, Math.pow((v - 0.44) / 0.46, 0.85)) * 0.86
      } else {
        // Upright 2B pencil tip: dense organic graphite with tiny bright paper pores
        a = v < 0.24 ? 0.08 : Math.min(1, 0.22 + (v - 0.24) * 1.32)
      }

      const idx = (y * TILE + x) * 4
      data[idx] = rgb[0]
      data[idx + 1] = rgb[1]
      data[idx + 2] = rgb[2]
      data[idx + 3] = Math.round(a * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const url = canvas.toDataURL('image/png')
  if (tileCache.size >= 48) {
    const firstKey = tileCache.keys().next().value
    if (firstKey) tileCache.delete(firstKey)
  }
  tileCache.set(key, url)
  return url
}
