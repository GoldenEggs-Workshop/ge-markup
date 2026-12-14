// Pen presets for the freehand stroke engine (adapted from drawesome, MIT).
// Preserves exact stroke math parameters for backward-compatible rendering of saved strokes.

const contrast = (t) => t * t * (3 - 2 * t)

export const PENS = [
  {
    id: 'pencil',
    name: '铅笔',
    enName: 'Pencil',
    key: 'c',
    defaultSize: 1,
    defaultOpacity: 0.85,
    options: (size) => ({
      size,
      thinning: 0.5,
      streamline: 0.5,
      simulatePressure: true,
      variance: 0.85,
    }),
  },
  {
    id: 'pen',
    name: '签字笔',
    enName: 'Pen',
    key: 'p',
    defaultSize: 6,
    defaultOpacity: 1,
    options: (size) => ({
      size,
      thinning: 0.5,
      streamline: 0.5,
      simulatePressure: true,
      easing: contrast,
      variance: 0.3,
    }),
  },
  {
    id: 'fineliner',
    name: '针管笔',
    enName: 'Fineliner',
    key: 'f',
    defaultSize: 2,
    defaultOpacity: 1,
    options: (size) => ({
      size,
      thinning: 0,
      streamline: 0.55,
      simulatePressure: false,
    }),
  },
  {
    id: 'marker',
    name: '马克笔',
    enName: 'Marker',
    key: 'm',
    defaultSize: 18,
    defaultOpacity: 1,
    options: (size) => ({
      size,
      thinning: 0.12,
      streamline: 0.5,
      simulatePressure: true,
      variance: 0.5,
    }),
  },
  {
    id: 'highlighter',
    name: '荧光笔',
    enName: 'Highlighter',
    key: 'h',
    defaultSize: 28,
    defaultOpacity: 0.75,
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
  {
    id: 'brush',
    name: '画刷',
    enName: 'Brush',
    key: 'b',
    defaultSize: 14,
    defaultOpacity: 1,
    options: (size) => ({
      size,
      thinning: 0.42,
      streamline: 0.55,
      simulatePressure: true,
      openAt: 0.5,
      easing: contrast,
      taperStart: 0,
      taperEnd: size * 1.15,
      variance: 0.9,
    }),
  },
  {
    id: 'fountain',
    name: '钢笔',
    enName: 'Fountain Pen',
    key: 'g',
    defaultSize: 8,
    defaultOpacity: 1,
    options: (size) => ({
      size,
      nibAngle: 45,
      nibContrast: 0.85,
      thinning: 0.1,
      streamline: 0.5,
      simulatePressure: true,
      variance: 0.45,
    }),
  },
]

export const PEN_BY_ID = Object.fromEntries(PENS.map((p) => [p.id, p]))
export const NARROW_PEN_IDS = ['pencil', 'pen', 'marker', 'highlighter', 'brush']
