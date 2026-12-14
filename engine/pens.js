// Streamlined, restrained pen presets for @goldeneggs/markup.
// Keeps only the two genuinely distinct annotation tools:
//   - pen: pressure-sensitive ink pen (hardware stylus pressure + velocity fallback for mouse)
//   - highlighter: chisel-tip multiply highlighter that never obscures underlying text

const contrast = (t) => t * t * (3 - 2 * t)
const stylusEase = (t) => Math.pow(Math.max(0, Math.min(1, t)), 0.85)

export const PENS = [
  {
    id: 'pen',
    name: '画笔',
    enName: 'Pen',
    key: 'p',
    defaultSize: 5,
    defaultOpacity: 1,
    options: (size, { realPressure = false } = {}) => ({
      size,
      // Real hardware stylus gets a wider expressive dynamic range; mouse gets subtle natural taper.
      thinning: realPressure ? 0.72 : 0.45,
      streamline: realPressure ? 0.42 : 0.5,
      simulatePressure: !realPressure,
      easing: realPressure ? stylusEase : contrast,
      variance: realPressure ? 0.12 : 0.28,
    }),
  },
  {
    id: 'highlighter',
    name: '荧光笔',
    enName: 'Highlighter',
    key: 'h',
    defaultSize: 26,
    defaultOpacity: 0.72,
    defaultColor: '#fff01f',
    blend: 'multiply',
    options: (size) => ({
      size,
      thinning: 0,
      streamline: 0.6,
      simulatePressure: false,
      flatEnds: true,
    }),
  },
]

export const PEN_BY_ID = Object.fromEntries(PENS.map((p) => [p.id, p]))
export const NARROW_PEN_IDS = ['pen', 'highlighter']
