// Stroke clustering, ink counting, layer representative color, and relative time formatting.
import { colorOf } from './colors.js'

export function isTextStroke(s) {
  return (
    !!s &&
    s.pen === 'text' &&
    typeof s.text === 'string' &&
    s.text.trim().length > 0 &&
    Array.isArray(s.points) &&
    s.points.length > 0
  )
}

export function inkCount(strokes) {
  return (strokes || []).filter((s) => s && !s.erase).length
}

export function layerColor(layer) {
  const tally = {}
  for (const s of layer?.strokes || []) {
    if (!s || s.erase || s.pen === 'highlighter') continue
    tally[s.color] = (tally[s.color] || 0) + 1
  }
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]
  return top ? top[0] : colorOf(layer?.open_id || '')
}

// Group nearby strokes vertically into annotation clusters for sidebar jump links.
export function clusters(strokes, gap = 56) {
  const boxes = []
  for (const s of strokes || []) {
    if (!s || s.erase || !s.points?.length) continue
    let t = Infinity
    let b = -Infinity
    let l = Infinity
    let r = -Infinity
    for (const [x, y] of s.points) {
      if (y < t) t = y
      if (y > b) b = y
      if (x < l) l = x
      if (x > r) r = x
    }
    const pad = (s.size || 4) / 2
    boxes.push({ top: t - pad, bottom: b + pad, left: l - pad, right: r + pad, count: 1 })
  }
  boxes.sort((a, b) => a.top - b.top)
  const out = []
  for (const box of boxes) {
    const last = out[out.length - 1]
    if (last && box.top <= last.bottom + gap) {
      last.bottom = Math.max(last.bottom, box.bottom)
      last.left = Math.min(last.left, box.left)
      last.right = Math.max(last.right, box.right)
      last.count++
    } else {
      out.push({ ...box })
    }
  }
  return out
}

export function formatShortTime(iso, now = Date.now()) {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diff = Math.max(0, now - ts)
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins}分钟前`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}天前`
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}
