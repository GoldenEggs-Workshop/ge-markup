// Palette & theme-adaptive ink helpers for @goldeneggs/markup.

export const LIGHT_INK = '#111111'
export const DARK_INK = '#f2f1ef'

// Consistent presence palette across pages (readable on both light and dark surfaces).
export const PEOPLE_COLORS = [
  '#e5484d',
  '#0588f0',
  '#2b9a66',
  '#ef5f00',
  '#d6409f',
  '#12a594',
  '#a35829',
  '#3e63dd',
]

// Page overlay swatches (9 colors; index 0 adapts automatically between light and dark themes).
export const SITE_SWATCHES_LIGHT = [
  LIGHT_INK, // 曜石墨（深色模式自动反白）
  '#6b7280', // 石墨灰
  '#e5484d', // 朱砂红
  '#ea580c', // 柿子橙
  '#d97706', // 琥珀金
  '#16a34a', // 松叶绿
  '#0d9488', // 青碧
  '#2563eb', // 钴蓝
  '#7c3aed', // 靛紫
]

export const SITE_SWATCHES_DARK = [
  DARK_INK,  // 暖纸白（浅色模式自动反黑）
  '#a1a1aa', // 银霜灰
  '#ff6369', // 珊瑚红
  '#fb923c', // 落日橙
  '#fbbf24', // 明黄
  '#4ade80', // 薄荷绿
  '#2dd4bf', // 松石青
  '#60a5fa', // 天青蓝
  '#a78bfa', // 丁香紫
]

// Image/document swatches (content itself does not invert with theme; includes both black and white).
export const IMAGE_SWATCHES = [
  LIGHT_INK,
  '#ffffff',
  '#e5484d',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#a855f7',
]

// Deterministic person color; skips colors already taken by other layers in the same scope.
export function colorOf(openId = '', taken = []) {
  let h = 0
  for (const ch of String(openId)) h = (h * 31 + ch.codePointAt(0)) >>> 0
  const start = h % PEOPLE_COLORS.length
  for (let i = 0; i < PEOPLE_COLORS.length; i++) {
    const c = PEOPLE_COLORS[(start + i) % PEOPLE_COLORS.length]
    if (!taken.includes(c)) return c
  }
  return PEOPLE_COLORS[start]
}

export function parseHexRgb(color) {
  if (typeof color !== 'string') return null
  const hex = color.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ]
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ]
  }
  return null
}

export function isPaleHex(color) {
  const rgb = parseHexRgb(color)
  if (!rgb) return false
  const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
  return l / 255 > 0.72
}

// Neutral ink auto-inversion for page overlays when switching between light and dark themes.
export function adaptColorForTheme(color, theme, adaptive = false) {
  if (!adaptive || !color) return color
  const rgb = parseHexRgb(color)
  if (!rgb) return color
  const [r, g, b] = rgb
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const isNeutral = max - min <= 20
  if (theme === 'dark') {
    if (isNeutral && max <= 64) return DARK_INK
    if (isNeutral && max <= 125) return '#a1a1aa'
  } else {
    if (isNeutral && min >= 220) return LIGHT_INK
  }
  return color
}

export function adaptStrokeForTheme(stroke, theme, adaptive = false) {
  if (!adaptive || !stroke || stroke.erase) return stroke
  const nextColor = adaptColorForTheme(stroke.color, theme, true)
  return nextColor === stroke.color ? stroke : { ...stroke, color: nextColor }
}
