import type { DefineComponent, Plugin } from 'vue'

export type PenId = 'pencil' | 'pen' | 'fineliner' | 'highlighter'

export type StrokePoint =
  | [number, number, number]
  | [number, number, number, number]
  | [number, number, number, number, number]

export interface StrokeAnchor {
  id: string
  rx: number
  ry: number
  aw: number
  ah: number
}

export interface MarkupStroke {
  id: number | string
  pen: PenId | 'text'
  color: string
  size: number
  opacity: number
  points: StrokePoint[]
  erase?: boolean
  text?: string
  shape?: {
    simulatePressure?: boolean
    taper?: number
    nibAngle?: number
  }
  anchor?: StrokeAnchor
}

export interface BoardSize {
  w: number
  h: number
}

export interface MarkupLayer {
  open_id: string
  name?: string
  avatar?: string
  board?: BoardSize
  strokes: MarkupStroke[]
  updated_at?: string
}

export interface PeerCursor {
  peerKey?: string
  open_id?: string
  name?: string
  color?: string
  x: number
  y: number
  board?: BoardSize
}

export interface PenPreset {
  id: PenId
  name: string
  enName: string
  key: string
  sizes: number[]
  defaultSize: number
  defaultOpacity: number
  defaultColor?: string
  texture?: 'graphite'
  tiltSpread?: number
  ignorePressure?: boolean
  blend?: 'multiply'
  options: (size: number, ctx?: { realPressure?: boolean }) => Record<string, unknown>
}

export declare const PENS: PenPreset[]
export declare const PEN_BY_ID: Record<PenId, PenPreset>
export declare const NARROW_PEN_IDS: PenId[]
export declare const SIZE_LABELS: string[]
export declare const ERASER_SIZES: number[]
export declare const OPACITY_PRESETS: number[]
export declare function nearestPresetIndex(presets: number[], value: number): number
export declare function stepPresetSize(presets: number[], current: number, delta: number): number
export declare function pencilEffectiveOpacity(stroke: MarkupStroke): number
export declare function segmentsIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean
export declare function strokeHitsSegment(stroke: MarkupStroke, ax: number, ay: number, bx: number, by: number, radius?: number): boolean
export declare const LIGHT_INK: string
export declare const DARK_INK: string
export declare const PEOPLE_COLORS: string[]
export declare const SITE_SWATCHES_LIGHT: string[]
export declare const SITE_SWATCHES_DARK: string[]
export declare const IMAGE_SWATCHES: string[]

export declare function getStroke(raw: StrokePoint[], options?: Record<string, unknown>): number[][][]
export declare function getSvgPathFromStroke(points: number[][], closed?: boolean): string
export declare function runPoints(points: StrokePoint[], start?: number, end?: number): number[][]
export declare function distSqPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number
export declare function buildHitEntry(stroke: MarkupStroke, author: Record<string, any>, hitKey: string): Record<string, any> | null
export declare function pointHitsEntry(x: number, y: number, entry: Record<string, any>): boolean
export declare function centerlinePath(points: StrokePoint[], streamline?: number | Record<string, unknown>): string
export declare function strokePath(pen: string, size: number, points: StrokePoint[], isComplete?: boolean, shape?: MarkupStroke['shape']): string
export declare function dotRadius(size: number): number
export declare function polylinePath(points: StrokePoint[]): string
export declare function eraseLayers(strokes: MarkupStroke[]): Array<{ ink: number[]; erasers: number[] }>
export declare function nextId(): number
export declare function rekeyStrokes(strokes: MarkupStroke[]): MarkupStroke[]
export declare function toSvg(
  strokes: MarkupStroke[],
  widthOrBoard: number | BoardSize,
  heightOrOpts?: number | string | { background?: string; includeText?: boolean; fallbackTextColor?: string },
  maybeBackground?: string,
): string

export declare function colorOf(openId?: string, taken?: string[]): string
export declare function parseHexRgb(hex: string): [number, number, number] | null
export declare function isPaleHex(hex: string): boolean
export declare function adaptColorForTheme(color: string, theme: 'light' | 'dark', adaptive?: boolean): string
export declare function adaptStrokeForTheme(stroke: MarkupStroke, theme: 'light' | 'dark', adaptive?: boolean): MarkupStroke
export declare function captureAnchor(point: StrokePoint, overlayEl: Element | null): StrokeAnchor | null
export declare function resolveStrokePoints(
  stroke: MarkupStroke,
  layerBoard: BoardSize | undefined,
  currentBoard: BoardSize | undefined,
  overlayEl: Element | null,
): MarkupStroke
export declare function isTextStroke(s: MarkupStroke | null | undefined): boolean
export declare function inkCount(strokes: MarkupStroke[] | null | undefined): number
export declare function layerColor(layer: Pick<MarkupLayer, 'open_id' | 'strokes'>): string
export declare function clusters(strokes: MarkupStroke[], gap?: number): Array<{ top: number; bottom: number; left: number; right: number; count: number }>
export declare function formatShortTime(iso?: string, now?: number): string
export declare function useDrawing(initial?: MarkupStroke[]): Record<string, any>

export declare const AnnotateControls: DefineComponent<{
  editing?: boolean
  hideLayers?: boolean
  persistentCount?: number
  peerCount?: number
  myCount?: number
  showClear?: boolean
  editLabel?: string
  doneLabel?: string
  editTitle?: string
  doneTitle?: string
  showLayersTitle?: string
  hideLayersTitle?: string
  clearTitle?: string
  shortcut?: boolean
  suppressed?: boolean
  modalSelector?: string
}>
export declare const BarSlider: DefineComponent<Record<string, any>>
export declare const DrawSurface: DefineComponent<Record<string, any>>
export declare const MarkupCanvas: DefineComponent<Record<string, any>>
export declare const MarkupToolbar: DefineComponent<Record<string, any>>
export declare const MorphBar: DefineComponent<Record<string, any>>
export declare const PeerCursors: DefineComponent<Record<string, any>>
export declare const PenIcon: DefineComponent<Record<string, any>>
export declare const StrokeAuthorPill: DefineComponent<Record<string, any>>
export declare const TextNotesLayer: DefineComponent<Record<string, any>>

export declare const GeMarkup: Plugin
export default GeMarkup
