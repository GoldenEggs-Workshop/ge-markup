// Serialize freehand strokes (and optional text notes) to standalone SVG markup.
import {
  centerlinePath,
  dotRadius,
  eraseLayers,
  highlighterStampMetrics,
  pencilEffectiveOpacity,
  polylinePath,
  strokeAvgTilt,
  strokePath,
} from './geometry.js'
import { PEN_BY_ID } from './pens.js'
import { isPaleHex } from '../utils/colors.js'
import { renderPencilRunToPngDataUrl } from '../utils/pencilCanvas.js'

function graphiteFilterDefs() {
  const box = 'x="-2%" y="-2%" width="104%" height="104%" color-interpolation-filters="sRGB"'
  return (
    `<filter id="gm-graphite" ${box}>` +
    '<feTurbulence type="fractalNoise" baseFrequency="0.68" numOctaves="2" seed="3" result="n"/>' +
    '<feComponentTransfer in="n" result="g"><feFuncA type="linear" slope="2.6" intercept="-0.55"/></feComponentTransfer>' +
    '<feComposite in="SourceGraphic" in2="g" operator="in"/>' +
    '</filter>' +
    `<filter id="gm-graphite-shade" ${box}>` +
    '<feTurbulence type="fractalNoise" baseFrequency="0.52" numOctaves="3" seed="7" result="n"/>' +
    '<feComponentTransfer in="n" result="g"><feFuncA type="linear" slope="3.4" intercept="-1.18"/></feComponentTransfer>' +
    '<feComposite in="SourceGraphic" in2="g" operator="in"/>' +
    '</filter>'
  )
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function strokeMarkup(stroke, onDark = false) {
  const preset = PEN_BY_ID[stroke.pen] || PEN_BY_ID.pen
  const isMultiply = preset.blend === 'multiply'
  const style = isMultiply ? ` style="mix-blend-mode:${onDark ? 'screen' : 'multiply'}"` : ''
  const size = stroke.size || preset.defaultSize || 4
  const color = esc(stroke.color || '#111111')

  // Uniform-width pens (fineliner & highlighter) export as clean C1-smooth Quadratic Bezier centerlines.
  if (preset.renderKind === 'stroke') {
    const baseOpacity = stroke.opacity ?? preset.defaultOpacity ?? 1
    const opacity = isMultiply && onDark ? Math.round(baseOpacity * 0.65 * 100) / 100 : baseOpacity
    const isHighlighter = preset.id === 'highlighter'
    const d = centerlinePath(stroke.points, { sharpCorners: isHighlighter })
    if (d) {
      const join = preset.linejoin || 'round'
      const miter = preset.miterlimit ? ` stroke-miterlimit="${preset.miterlimit}"` : ''
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${size}" stroke-opacity="${opacity}" stroke-linecap="${preset.linecap || 'round'}" stroke-linejoin="${join}"${miter}${style}/>`
    }
    if (stroke.points?.length) {
      const [x, y] = stroke.points[0]
      if (isHighlighter) {
        const { w, h, rx } = highlighterStampMetrics(size)
        const x0 = Math.round((x - w / 2) * 10) / 10
        const y0 = Math.round((y - h / 2) * 10) / 10
        return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="${rx}" fill="${color}" fill-opacity="${opacity}"${style}/>`
      }
      return `<circle cx="${x}" cy="${y}" r="${dotRadius(size)}" fill="${color}" fill-opacity="${opacity}"${style}/>`
    }
    return ''
  }

  const isGraphite = preset.texture === 'graphite'
  const isShading = isGraphite && strokeAvgTilt(stroke) > 0.22
  const filter = isGraphite ? ` filter="url(#${isShading ? 'gm-graphite-shade' : 'gm-graphite'})"` : ''
  const opacity = isGraphite ? pencilEffectiveOpacity(stroke) : (stroke.opacity ?? 1)
  const paint = `fill="${color}" fill-opacity="${opacity}"${style}${filter}`
  const d = strokePath(stroke.pen, size, stroke.points, true, stroke.shape)
  if (d) return `<path d="${d}" ${paint}/>`
  if (stroke.points?.length) {
    const [x, y] = stroke.points[0]
    return `<circle cx="${x}" cy="${y}" r="${dotRadius(size)}" ${paint}/>`
  }
  return ''
}

function backgroundMarkup(background, width, height) {
  if (!background || background === 'transparent') return ''
  return `<rect width="${width}" height="${height}" fill="${esc(background)}"/>`
}

function textMarkup(strokes, fallbackColor = '#111111') {
  return strokes
    .filter((s) => s?.pen === 'text' && typeof s.text === 'string' && s.text.trim() && s.points?.length)
    .map((s) => {
      const [x, y] = s.points[0]
      const size = Math.max(12, Math.min(48, s.size || 15))
      const fill = esc(s.color || fallbackColor)
      const lines = String(s.text).split('\n')
      const tspans = lines
        .map((line, i) => `<tspan x="${x}" dy="${i === 0 ? size : Math.round(size * 1.45)}">${esc(line)}</tspan>`)
        .join('')
      return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-family="system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-weight="500">${tspans}</text>`
    })
    .join('')
}

/**
 * Convert strokes into a standalone SVG string.
 * Supports both:
 *   toSvg(strokes, width, height, background?)
 *   toSvg(strokes, { w, h }, { background?, includeText?, fallbackTextColor? })
 */
export function toSvg(strokes, widthOrBoard, heightOrOpts, maybeBackground) {
  let width = 0
  let height = 0
  let background = 'transparent'
  let includeText = false
  let fallbackTextColor = '#111111'
  let rasterizePencil = true

  if (widthOrBoard && typeof widthOrBoard === 'object') {
    width = Number(widthOrBoard.w) || 0
    height = Number(widthOrBoard.h) || 0
    if (heightOrOpts && typeof heightOrOpts === 'object') {
      background = heightOrOpts.background ?? 'transparent'
      includeText = Boolean(heightOrOpts.includeText)
      fallbackTextColor = heightOrOpts.fallbackTextColor || '#111111'
      if (heightOrOpts.rasterizePencil === false) rasterizePencil = false
    } else if (typeof heightOrOpts === 'string') {
      background = heightOrOpts
    }
  } else {
    width = Number(widthOrBoard) || 0
    height = Number(heightOrOpts) || 0
    background = maybeBackground ?? 'transparent'
  }

  const list = Array.isArray(strokes) ? strokes : []
  const layers = eraseLayers(list)
  const onDark = Boolean(background && background !== 'transparent' && !isPaleHex(background))
  let usedVectorPencilFilter = false

  const renderInkIndices = (indices) => {
    const parts = []
    let idx = 0
    while (idx < indices.length) {
      const st = list[indices[idx]]
      if (rasterizePencil && st?.pen === 'pencil') {
        const run = []
        while (idx < indices.length && list[indices[idx]]?.pen === 'pencil') {
          run.push(list[indices[idx]])
          idx++
        }
        const img = renderPencilRunToPngDataUrl(run, width, height)
        if (img) {
          parts.push(
            `<image href="${img.href}" x="${img.x}" y="${img.y}" width="${img.w}" height="${img.h}" preserveAspectRatio="none"/>`,
          )
        } else {
          usedVectorPencilFilter = true
          for (const pStroke of run) {
            const m = strokeMarkup(pStroke, onDark)
            if (m) parts.push(m)
          }
        }
        continue
      }
      if (st?.pen === 'pencil') usedVectorPencilFilter = true
      const m = strokeMarkup(st, onDark)
      if (m) parts.push(m)
      idx++
    }
    return parts.join('')
  }

  const body = layers
    .map((layer, i) => {
      const ink = renderInkIndices(layer.ink)
      if (!ink) return ''
      if (!layer.erasers.length) return ink
      const id = `e${i}`
      const cuts = layer.erasers
        .map((n) => {
          const s = list[n]
          return `<path d="${polylinePath(s.points)}" stroke="#000" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
        })
        .join('')
      return `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>${cuts}</mask><g mask="url(#${id})">${ink}</g>`
    })
    .join('')

  const defs = usedVectorPencilFilter ? `<defs>${graphiteFilterDefs()}</defs>` : ''
  const texts = includeText ? textMarkup(list, fallbackTextColor) : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs}${backgroundMarkup(background, width, height)}${body}${texts}</svg>`
}
