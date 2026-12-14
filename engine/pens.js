// Four genuinely distinct annotation pens for @goldeneggs/markup:
//   - pencil:      physical Canvas 2D micro-graphite particle brush + pressure + tilt shading (>50 deg ONLY)
//   - pen:         smooth single-contour Quadratic Bezier pressure-sensitive ink (NO tilt)
//   - fineliner:   razor-smooth Quadratic Bezier centerline uniform technical pen (NO pressure, NO tilt)
//   - highlighter: silky Quadratic Bezier chisel multiply highlighter (NO pressure, NO tilt)

const contrast = (t) => t * t * (3 - 2 * t)
const stylusEase = (t) => Math.pow(Math.max(0, Math.min(1, t)), 0.85)

export const SIZE_LABELS = ['极细', '细', '中', '粗', '极粗']
export const ERASER_SIZES = [12, 18, 24, 32, 42]
export const OPACITY_PRESETS = [0.3, 0.55, 0.8, 1]

export const PENS = [
  {
    id: 'pencil',
    name: '铅笔',
    enName: 'Pencil',
    key: 'c',
    shortcut: '1',
    sizes: [1.5, 3, 5, 7.5, 11],
    defaultSize: 3,
    defaultOpacity: 1,
    texture: 'graphite',
    supportsTilt: true,
    tiltSpread: 3.8,
    tiltMinSide: 9.5,
    options: (size, { realPressure = false } = {}) => ({
      size,
      thinning: realPressure ? 0.5 : 0.42,
      streamline: realPressure ? 0.35 : 0.46,
      simulatePressure: !realPressure,
      easing: realPressure ? stylusEase : contrast,
      variance: 0.4,
      tiltSpread: 3.8,
      tiltMinSide: 9.5,
    }),
  },
  {
    id: 'pen',
    name: '普通笔',
    enName: 'Pen',
    key: 'p',
    shortcut: '2',
    sizes: [2, 3.5, 5, 8, 13],
    defaultSize: 5,
    defaultOpacity: 1,
    renderKind: 'fill',
    options: (size, { realPressure = false } = {}) => ({
      size,
      thinning: realPressure ? 0.68 : 0.42,
      streamline: realPressure ? 0.48 : 0.54,
      simulatePressure: !realPressure,
      easing: realPressure ? stylusEase : contrast,
      variance: 0,
    }),
  },
  {
    id: 'fineliner',
    name: '针管笔',
    enName: 'Fineliner',
    key: 'f',
    shortcut: '3',
    sizes: [1.5, 2.5, 3.5, 5, 7],
    defaultSize: 2.5,
    defaultOpacity: 1,
    renderKind: 'stroke',
    linecap: 'round',
    linejoin: 'round',
    ignorePressure: true,
    options: (size) => ({
      size,
      thinning: 0,
      streamline: 0.55,
      simulatePressure: false,
      variance: 0,
    }),
  },
  {
    id: 'highlighter',
    name: '荧光笔',
    enName: 'Highlighter',
    key: 'h',
    shortcut: '4',
    sizes: [14, 20, 26, 34, 44],
    defaultSize: 26,
    defaultOpacity: 0.72,
    defaultColor: '#fff01f',
    blend: 'multiply',
    renderKind: 'stroke',
    linecap: 'butt',
    linejoin: 'miter',
    miterlimit: 2.2,
    ignorePressure: true,
    options: (size) => ({
      size,
      thinning: 0,
      streamline: 0.58,
      simulatePressure: false,
      flatEnds: true,
    }),
  },
]

export const PEN_BY_ID = Object.fromEntries(PENS.map((p) => [p.id, p]))
export const NARROW_PEN_IDS = ['pencil', 'pen', 'fineliner', 'highlighter']

export function nearestPresetIndex(presets, value) {
  if (!Array.isArray(presets) || !presets.length) return 0
  let best = 0
  let diff = Math.abs(presets[0] - value)
  for (let i = 1; i < presets.length; i++) {
    const d = Math.abs(presets[i] - value)
    if (d < diff) {
      diff = d
      best = i
    }
  }
  return best
}

export function stepPresetSize(presets, current, delta) {
  if (!Array.isArray(presets) || !presets.length) return current
  const idx = nearestPresetIndex(presets, current)
  const next = Math.max(0, Math.min(presets.length - 1, idx + delta))
  return presets[next]
}
