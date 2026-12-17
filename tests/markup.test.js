import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  buildHitEntry,
  centerlinePath,
  dotRadius,
  eraseLayers,
  ERASER_SIZES,
  highlighterStampMetrics,
  nearestPresetIndex,
  OPACITY_PRESETS,
  PEN_BY_ID,
  pencilEffectiveOpacity,
  PENS,
  pointHitsEntry,
  rekeyStrokes,
  SIZE_LABELS,
  stabilizePoints,
  stepPresetSize,
  strokeHitsSegment,
  strokePath,
  toSvg,
} from '../engine/index.js'
import { adaptColorForTheme, adaptStrokeForTheme, colorOf, DARK_INK, LIGHT_INK } from '../utils/colors.js'
import { clusters, inkCount, isTextStroke, layerColor } from '../utils/clusters.js'
import { resolveStrokePoints } from '../utils/anchors.js'
import { createStrokeFilter } from '../utils/oneEuro.js'

test('four distinct pens cover graphite tilt pencil, pressure pen, uniform fineliner, and multiply highlighter', () => {
  assert.deepEqual(
    PENS.map((p) => p.id),
    ['pencil', 'pen', 'fineliner', 'highlighter'],
  )
  assert.deepEqual(
    PENS.map((p) => p.shortcut),
    ['1', '2', '3', '4'],
  )
  assert.equal(PENS.some((p) => 'key' in p), false, 'legacy letter pen shortcuts should be removed')
  assert.equal(PEN_BY_ID.pencil.defaultOpacity, 1)
  assert.equal(PEN_BY_ID.pencil.texture, 'graphite')
  assert.equal(PEN_BY_ID.fineliner.ignorePressure, true)
  assert.equal(PEN_BY_ID.highlighter.blend, 'multiply')

  // Real hardware pressure changes width for normal pen
  const lightPen = strokePath(
    'pen',
    10,
    [
      [0, 0, 0.15],
      [40, 0, 0.15],
      [80, 0, 0.15],
    ],
    true,
    { simulatePressure: false },
  )
  const heavyPen = strokePath(
    'pen',
    10,
    [
      [0, 0, 0.95],
      [40, 0, 0.95],
      [80, 0, 0.95],
    ],
    true,
    { simulatePressure: false },
  )
  assert.notEqual(lightPen, heavyPen)

  // Fineliner stays strictly uniform regardless of pressure
  const lightFine = strokePath(
    'fineliner',
    4,
    [
      [0, 0, 0.15],
      [40, 0, 0.15],
      [80, 0, 0.15],
    ],
    true,
    { simulatePressure: false },
  )
  const heavyFine = strokePath(
    'fineliner',
    4,
    [
      [0, 0, 0.95],
      [40, 0, 0.95],
      [80, 0, 0.95],
    ],
    true,
    { simulatePressure: false },
  )
  assert.equal(lightFine, heavyFine)

  // Pencil tilt dramatically widens stroke even under light shading pressure and supports azimuth anisotropy
  const uprightPencil = strokePath(
    'pencil',
    3,
    [
      [0, 50, 0.25, 0],
      [40, 50, 0.25, 0],
      [80, 50, 0.25, 0],
    ],
    true,
    { simulatePressure: false },
  )
  const tiltedPerp = strokePath(
    'pencil',
    3,
    [
      [0, 50, 0.25, 0.9, Math.PI / 2],
      [40, 50, 0.25, 0.9, Math.PI / 2],
      [80, 50, 0.25, 0.9, Math.PI / 2],
    ],
    true,
    { simulatePressure: false },
  )
  const tiltedParallel = strokePath(
    'pencil',
    3,
    [
      [0, 50, 0.25, 0.9, 0],
      [40, 50, 0.25, 0.9, 0],
      [80, 50, 0.25, 0.9, 0],
    ],
    true,
    { simulatePressure: false },
  )
  const ySpan = (pathStr) => {
    const ys = [...pathStr.matchAll(/,(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]))
    return Math.max(...ys) - Math.min(...ys)
  }
  assert.ok(ySpan(tiltedPerp) > ySpan(uprightPencil) * 4, 'tilted pencil should widen dramatically (>4x upright)')
  assert.ok(ySpan(tiltedPerp) > ySpan(tiltedParallel) * 1.4, 'perpendicular shading should be wider than parallel drag')

  const opUpright = pencilEffectiveOpacity({
    pen: 'pencil',
    opacity: 0.9,
    shape: { simulatePressure: false },
    points: [[0, 0, 0.8, 0]],
  })
  const opTilted = pencilEffectiveOpacity({
    pen: 'pencil',
    opacity: 0.9,
    shape: { simulatePressure: false },
    points: [[0, 0, 0.8, 0.9]],
  })
  assert.ok(opTilted < opUpright)

  // Whole-stroke object eraser catches fast crossing swipes and misses distant swipes
  const line = { id: 9, pen: 'fineliner', size: 2.5, points: [[10, 50, 0.5], [110, 50, 0.5]] }
  assert.equal(strokeHitsSegment(line, 60, 10, 60, 90, 8), true)
  assert.equal(strokeHitsSegment(line, 10, 10, 110, 10, 8), false)

  // Every pen & eraser defines exactly 5 fixed size presets (no stepless sizing)
  assert.equal(SIZE_LABELS.length, 5)
  assert.equal(ERASER_SIZES.length, 5)
  assert.equal(OPACITY_PRESETS.length, 4)
  for (const p of PENS) {
    assert.equal(p.sizes.length, 5, `${p.id} should have 5 preset sizes`)
    assert.ok(p.sizes.includes(p.defaultSize), `${p.id} defaultSize should be one of its 5 presets`)
  }
  assert.equal(nearestPresetIndex(PEN_BY_ID.pen.sizes, 5), 2)
  assert.equal(stepPresetSize(PEN_BY_ID.pen.sizes, 5, 1), PEN_BY_ID.pen.sizes[3])
  assert.equal(stepPresetSize(PEN_BY_ID.pen.sizes, PEN_BY_ID.pen.sizes[0], -1), PEN_BY_ID.pen.sizes[0])

  // Pen produces a single C1-smooth Quadratic Bezier closed contour (no disconnected L trapezoids)
  assert.ok(heavyPen.includes('Q'), 'pen outline should use smooth Quadratic Bezier curves')
  assert.equal((heavyPen.match(/Z/g) || []).length, 1, 'pen outline should be a single continuous closed contour')

  // Fineliner & highlighter render as smooth Quadratic Bezier centerlines with round vs flat caps
  const fineCenter = centerlinePath([
    [0, 0, 0.5],
    [25, 12, 0.5],
    [60, 4, 0.5],
    [95, 22, 0.5],
  ])
  assert.ok(fineCenter.includes('Q'))
  const fineSvg = toSvg(
    [{ id: 11, pen: 'fineliner', color: '#111111', size: 2.5, opacity: 1, points: [[0, 0, 0.5], [25, 12, 0.5], [60, 4, 0.5]] }],
    200,
    100,
  )
  assert.ok(fineSvg.includes('fill="none"') && fineSvg.includes('stroke-linecap="round"'))
  const hiSvg = toSvg(
    [{ id: 12, pen: 'highlighter', color: '#fff01f', size: 26, opacity: 0.72, points: [[0, 0, 0.5], [30, 0, 0.5], [70, 0, 0.5]] }],
    200,
    100,
  )
  assert.ok(hiSvg.includes('fill="none"') && hiSvg.includes('stroke-linecap="butt"'))
  assert.ok(hiSvg.includes('stroke-linejoin="miter"') && hiSvg.includes('stroke-miterlimit="2.2"'))

  // Highlighter single tap exports vertical rounded-rect chisel stamp matching cursor dimensions (NOT a circle)
  const hiTap = toSvg(
    [{ id: 13, pen: 'highlighter', color: '#fff01f', size: 26, opacity: 0.72, points: [[100, 60, 0.5]] }],
    200,
    120,
  )
  const hiMetrics = highlighterStampMetrics(26)
  assert.ok(hiTap.includes(`<rect `) && hiTap.includes(`width="${hiMetrics.w}"`) && hiTap.includes(`height="${hiMetrics.h}"`))
  assert.equal(hiTap.includes('<circle'), false)

  // Highlighter hard 90-degree L-corner keeps crisp vertex join (no Q rounding at the corner)
  const hiCornerPts = []
  for (let i = 0; i <= 15; i++) hiCornerPts.push([10 + i * 6, 20, 0.5])
  for (let i = 1; i <= 15; i++) hiCornerPts.push([100, 20 + i * 6, 0.5])
  const hiCornerD = centerlinePath(hiCornerPts, { sharpCorners: true })
  assert.ok(hiCornerD.includes('L100,20') || /L99\.\d+,20|L100,20\.\d+/.test(hiCornerD), `expected sharp corner vertex in ${hiCornerD}`)
  assert.equal(hiCornerD.includes('Q100,20'), false, 'hard 90-deg highlighter corner must not round with Q')

  // Highlighter trims tiny (<7px) touchdown jitter hook so wide flat `butt` start cap never rounds into an arc
  const hiHookPts = [
    [100, 100, 0.5],
    [100.4, 102.2, 0.5],
    [101.2, 103.8, 0.5],
    [118, 100, 0.5],
    [148, 100, 0.5],
    [180, 100, 0.5],
  ]
  const hiHookD = centerlinePath(hiHookPts, { sharpCorners: true })
  assert.equal(hiHookD.includes(',102.2'), false, 'start touchdown micro-hook must be straightened for flat highlighter start')
  assert.equal(hiHookD.includes(',103.8'), false, 'start touchdown micro-hook y-offset must be trimmed')

  // Isotropic 2D One-Euro filter keeps exact X/Y symmetry on diagonal lines and tracks fast sweeps with low lag
  const oe = createStrokeFilter()
  const p0 = oe.filter(100, 100, 0.5, 10)
  const pDiag = oe.filter(110, 110, 0.5, 18)
  assert.equal(pDiag.x, pDiag.y, 'isotropic 2D filter must never distort diagonal X/Y symmetry')
  assert.ok(pDiag.x > p0.x && pDiag.x < 110, 'slow diagonal movement should be damped')
  const pFast = oe.filter(280, 280, 0.8, 26)
  assert.ok(pFast.x > 215, 'fast movement should track with low lag')

  // Strictly local spatial stabilizer attenuates slow diagonal jitter while guaranteeing:
  //   1) ZERO already-drawn shaking as new points append (prefix drift === 0!)
  //   2) >92% radius preservation on fast 240Hz small handwriting loops ("e") with zero collapse!
  const wobblyDiag = []
  const oeSlow = createStrokeFilter({ minCutoff: 3.8, beta: 0.16, dCutoff: 3.0 })
  for (let i = 0; i <= 80; i++) {
    const base = i * 2.5
    const jitter = Math.sin(i * 1.1) * 1.6
    const r = oeSlow.filter(base + jitter, base - jitter, 0.5, i * 16.7)
    wobblyDiag.push([r.x, r.y, 0.5])
  }
  const rawDiag = Array.from({ length: 81 }, (_, i) => {
    const base = i * 2.5
    const jitter = Math.sin(i * 1.1) * 1.6
    return [base + jitter, base - jitter, 0.5]
  })
  const stabilized = stabilizePoints(wobblyDiag)
  const rmsErr = (pts) => {
    const sum = pts.reduce((acc, [x, y]) => acc + Math.pow((x - y) / Math.SQRT2, 2), 0)
    return Math.sqrt(sum / pts.length)
  }
  assert.ok(rmsErr(stabilized) < rmsErr(rawDiag) * 0.65, 'One-Euro + local stabilizer should noticeably attenuate slow diagonal wobble')

  // Growing highlighter stroke must NEVER shake/alter its already-drawn prefix!
  const growPts = Array.from({ length: 40 }, (_, i) => [20 + i * 8, 100 + Math.sin(i * 0.25) * 18, 0.5])
  const hiPartial = centerlinePath(growPts.slice(0, 25), { sharpCorners: true })
  const hiFull = centerlinePath(growPts, { sharpCorners: true })
  const prefixCmds = hiPartial.split(/(?=[MLQ])/).slice(0, -6).join('')
  assert.ok(hiFull.startsWith(prefixCmds), 'already-drawn highlighter prefix must stay 100% immutable as stroke extends')

  // Highlighter touchdown sideways micro-hook (<10px) is straightened/dropped so flat butt cap never rounds,
  // while an intentional >= 25px L-shape corner stays intact.
  const hookedHi = centerlinePath(
    [
      [100, 100, 0.5],
      [100, 106, 0.5],
      [100, 110, 0.5],
      [115, 110, 0.5],
      [140, 110, 0.5],
      [170, 110, 0.5],
    ],
    { sharpCorners: true },
  )
  assert.ok(hookedHi.startsWith('M100,110'), `sideways 10px touchdown twitch should drop to clean flat start, got: ${hookedHi}`)
  const realLHi = centerlinePath(
    [
      [100, 100, 0.5],
      [100, 112, 0.5],
      [100, 126, 0.5],
      [120, 126, 0.5],
      [150, 126, 0.5],
    ],
    { sharpCorners: true },
  )
  assert.ok(realLHi.startsWith('M100,100'), `intentional 26px L-stroke start must be preserved, got: ${realLHi}`)

  // Fast 240Hz small "e" loop (100ms, R=10px) must keep >92% of original radius (zero shrinking!)
  const fastLoop = []
  const oeFast = createStrokeFilter({ minCutoff: 3.8, beta: 0.16, dCutoff: 3.0 })
  for (let i = 0; i <= 24; i++) {
    const ang = (i / 24) * Math.PI * 2
    const r = oeFast.filter(100 + Math.cos(ang) * 10, 100 + Math.sin(ang) * 10, 0.5, i * 4.17)
    fastLoop.push([r.x, r.y, 0.5])
  }
  const stabLoop = stabilizePoints(fastLoop)
  const cx = stabLoop.reduce((s, p) => s + p[0], 0) / stabLoop.length
  const cy = stabLoop.reduce((s, p) => s + p[1], 0) / stabLoop.length
  const avgR = stabLoop.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / stabLoop.length
  assert.ok(avgR > 9.2, `fast 240Hz 100ms e-loop radius should stay >92% of 10px, got ${avgR.toFixed(2)}`)

  // SVG export includes graphite grain filter when pencil strokes exist
  const pencilSvg = toSvg([{ id: 10, pen: 'pencil', color: '#111111', size: 3, opacity: 0.85, points: [[0, 0, 0.5], [30, 10, 0.5]] }], 200, 100)
  assert.ok(pencilSvg.includes('id="gm-graphite"'))
})

test('strokePath generates closed SVG polygon paths for points and single dots', () => {
  const pathStr = strokePath('pen', 6, [
    [10, 10, 0.5],
    [40, 20, 0.6],
    [80, 35, 0.5],
  ])
  assert.ok(pathStr.startsWith('M'))
  assert.ok(pathStr.endsWith('Z'))

  const dotPath = strokePath('pen', 4, [[15, 15, 0.5]])
  assert.ok(dotPath.startsWith('M'))
  assert.equal(dotRadius(6), 3)
})

test('eraseLayers partitions ink runs and attaches subsequent erasers only', () => {
  const strokes = [
    { id: 1, pen: 'pen', size: 6, color: '#111', opacity: 1, points: [[0, 0, 0.5], [20, 20, 0.5]] },
    { id: 2, pen: 'pen', size: 20, color: '#000', opacity: 1, points: [[5, 5, 0.5], [15, 15, 0.5]], erase: true },
    { id: 3, pen: 'highlighter', size: 24, color: '#fff01f', opacity: 0.72, points: [[30, 30, 0.5], [50, 50, 0.5]] },
  ]
  const layers = eraseLayers(strokes)
  assert.equal(layers.length, 2)
  assert.deepEqual(layers[0], { ink: [0], erasers: [1] })
  assert.deepEqual(layers[1], { ink: [2], erasers: [] })

  const svg1 = toSvg(strokes, 400, 300, '#ffffff')
  assert.ok(svg1.includes('<mask id="e0"'))
  assert.ok(svg1.includes('viewBox="0 0 400 300"'))

  const svg2 = toSvg(
    [
      ...strokes,
      { id: 4, pen: 'text', color: '#2563eb', size: 15, opacity: 1, points: [[50, 60, 0.5]], text: '你好<世界>' },
    ],
    { w: 400, h: 300 },
    { background: 'transparent', includeText: true },
  )
  assert.ok(svg2.includes('viewBox="0 0 400 300"'))
  assert.ok(svg2.includes('你好&lt;世界&gt;'))

  // Dark canvas highlighter switches to luminous screen blend instead of invisible multiply
  const darkHiSvg = toSvg(
    [{ id: 3, pen: 'highlighter', size: 24, color: '#fff01f', opacity: 0.72, points: [[30, 30, 0.5], [90, 30, 0.5]] }],
    { w: 200, h: 100 },
    { background: '#151519' },
  )
  assert.ok(darkHiSvg.includes('mix-blend-mode:screen'))
})

test('theme adaptive ink inverts neutral colors only when adaptive is true', () => {
  assert.equal(adaptColorForTheme(LIGHT_INK, 'dark', true), DARK_INK)
  assert.equal(adaptColorForTheme(DARK_INK, 'light', true), LIGHT_INK)
  assert.equal(adaptColorForTheme('#e5484d', 'dark', true), '#e5484d')
  assert.equal(adaptColorForTheme(LIGHT_INK, 'dark', false), LIGHT_INK)

  const st = { id: 1, pen: 'pen', color: LIGHT_INK, size: 4, opacity: 1, points: [[1, 1, 0.5]] }
  assert.equal(adaptStrokeForTheme(st, 'dark', true).color, DARK_INK)
})

test('hit-testing, clustering, rekeying, and colorOf work deterministically', () => {
  const stroke = { id: 1, pen: 'pen', color: '#2563eb', size: 6, opacity: 1, points: [[10, 10, 0.5], [100, 10, 0.5]] }
  const entry = buildHitEntry(stroke, { name: '张三' }, 'k1')
  assert.equal(pointHitsEntry(50, 12, entry), true)
  assert.equal(pointHitsEntry(50, 60, entry), false)

  const notes = [
    stroke,
    { id: 2, pen: 'text', color: '#111111', size: 15, opacity: 1, points: [[20, 200, 0.5]], text: '改这里' },
  ]
  assert.equal(isTextStroke(notes[1]), true)
  assert.equal(inkCount(notes), 2)
  assert.equal(layerColor({ open_id: 'u1', strokes: notes }), '#2563eb')
  assert.equal(clusters(notes, 40).length, 2)
  assert.deepEqual(rekeyStrokes(notes).map((s) => s.id), [-1, -2])

  const c1 = colorOf('alice')
  const c2 = colorOf('alice', [c1])
  assert.notEqual(c1, c2)

  // resolveStrokePoints must preserve pencil tilt (p[3]) and azimuth (p[4]) on cross-screen scaling & DOM anchor shift
  const tiltedPencil = {
    id: 99,
    pen: 'pencil',
    color: '#111111',
    size: 3,
    opacity: 1,
    points: [
      [100, 50, 0.4, 0.85, 1.25],
      [200, 100, 0.5, 0.9, -0.75],
    ],
  }
  const scaled = resolveStrokePoints(tiltedPencil, { w: 1000, h: 500 }, { w: 500, h: 250 }, null)
  assert.deepEqual(scaled.points, [
    [50, 25, 0.4, 0.85, 1.25],
    [100, 50, 0.5, 0.9, -0.75],
  ])
})

test('package contains zero React imports and zero native browser pickers or dialogs', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const dirs = ['engine', 'utils', 'components']
  const bad = []
  for (const d of dirs) {
    for (const file of fs.readdirSync(path.join(root, d))) {
      const full = path.join(root, d, file)
      const src = fs.readFileSync(full, 'utf8')
      if (/from\s+['"]react(?:-dom)?(?:\/[^'"]*)?['"]/.test(src)) bad.push(`${d}/${file}:react`)
      if (/<select\b|type=["'](?:date|time|color)["']/i.test(src)) bad.push(`${d}/${file}:native-input`)
      if (/(?<![.\w])(?:window\.)?(?:confirm|alert|prompt)\s*\(/.test(src)) bad.push(`${d}/${file}:native-dialog`)
    }
  }
  // Live DrawSurface must NOT use slow CPU SVG <feTurbulence> filters, captures pointer events on a plain HTML div,
  // and cancels touchstart (matching MarkupToolbar) so quick taps never arm iPadOS Safari's post-tap dead zone.
  const surfaceSrc = fs.readFileSync(path.join(root, 'components', 'DrawSurface.vue'), 'utf8')
  assert.equal(/<feTurbulence\b/.test(surfaceSrc), false)
  assert.ok(surfaceSrc.includes('ref="surfaceEl"'))
  assert.ok(surfaceSrc.includes("addEventListener('touchstart', onSurfaceTouchStart, { passive: false })"))
  assert.ok(surfaceSrc.includes("window.addEventListener('pointermove'"))

  // Toolbar must switch tools instantaneously on pointerdown and cancel touchstart on instant controls.
  const toolbarSrc = fs.readFileSync(path.join(root, 'components', 'MarkupToolbar.vue'), 'utf8')
  assert.ok(toolbarSrc.includes('onInstantDown'))
  assert.ok(toolbarSrc.includes("addEventListener('touchstart', onDockTouchStart, { passive: false })"))

  // Toolbar hover styles must be pointer-event driven ([data-hover]) rather than gated by @media (hover: hover),
  // use restrained barrel silk-screen shortcuts (.gm-pen-key), and never pop floating tooltip bubbles (.gm-tip).
  const css = fs.readFileSync(path.join(root, 'styles', 'markup.css'), 'utf8')
  assert.equal(/@media\s*\(\s*hover\s*:\s*hover\s*\)/.test(css), false)
  assert.ok(css.includes("[data-hover='pen']"))
  assert.ok(css.includes('.gm-pen-key'))
  assert.ok(css.includes('touch-action: manipulation'))
  assert.ok(css.includes('.gm-morph-bar,\n.gm-morph-bar * {\n  touch-action: none;'))
  assert.equal(css.includes('.gm-tip'), false)

  assert.deepEqual(bad, [])
})

test('P0-5: MarkupCanvas emits change immediately on the very first stroke, text note, or erase without firing on initial seed', async () => {
  const { createRenderer, defineComponent, h, nextTick, watch, effectScope } = await import('vue')
  const { parse, compileScript } = await import('@vue/compiler-sfc')
  const { useDrawing } = await import('../utils/useDrawing.js')

  // 1. Direct useDrawing + Vue lazy watch semantics
  const seed = { id: 1, pen: 'pen', color: '#111111', size: 4, opacity: 1, points: [[10, 10, 0.5], [30, 30, 0.5]] }
  const firstStroke = { id: 2, pen: 'pen', color: '#2563eb', size: 4, opacity: 1, points: [[40, 40, 0.5], [80, 40, 0.5]] }
  const emissions = []
  const scope = effectScope()
  let drawing
  scope.run(() => {
    drawing = useDrawing([seed])
    watch(
      () => drawing.strokes.value,
      (next) => emissions.push(next),
    )
  })
  await nextTick()
  assert.equal(emissions.length, 0, 'initial seed must not emit change')

  drawing.commit([...drawing.strokes.value, firstStroke])
  await nextTick()
  assert.equal(emissions.length, 1, 'very first committed stroke must emit change immediately')
  assert.deepEqual(emissions[0].map((s) => s.id), [1, 2])
  scope.stop()

  // 2. Real MarkupCanvas.vue component setup test (compiled via @vue/compiler-sfc, zero swallowed first change)
  const root = path.resolve(import.meta.dirname, '..')
  const canvasPath = path.join(root, 'components', 'MarkupCanvas.vue')
  const sfcSrc = fs.readFileSync(canvasPath, 'utf8')
  assert.equal(sfcSrc.includes('firstStrokeSync'), false, 'firstStrokeSync guard must be removed')

  const { descriptor } = parse(sfcSrc, { filename: canvasPath })
  const compiled = compileScript(descriptor, { id: 'gm-test-canvas', inlineTemplate: false })

  // Stub child components so MarkupCanvas setup() runs identically to production without needing DOM/Canvas
  const Stub = defineComponent({ name: 'Stub', render: () => null })
  const code = compiled.content
    .replace(/from ['"]\.\/DrawSurface\.vue['"]/g, 'from "stub:DrawSurface"')
    .replace(/from ['"]\.\/MarkupToolbar\.vue['"]/g, 'from "stub:MarkupToolbar"')
    .replace(/from ['"]\.\/PeerCursors\.vue['"]/g, 'from "stub:PeerCursors"')
    .replace(/from ['"]\.\/StrokeAuthorPill\.vue['"]/g, 'from "stub:StrokeAuthorPill"')
    .replace(/from ['"]\.\/TextNotesLayer\.vue['"]/g, 'from "stub:TextNotesLayer"')

  // Load MarkupCanvas compiled script with real engine/utils modules and stubbed Vue child components
  const realVue = await import('vue')
  const realEngine = await import('../engine/index.js')
  const realColors = await import('../utils/colors.js')
  const realAnchors = await import('../utils/anchors.js')
  const realClusters = await import('../utils/clusters.js')
  const realUseDrawing = await import('../utils/useDrawing.js')

  const rewritten = code
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]vue['"]/g, 'const {$1} = __deps.vue;')
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]\.\.\/engine\/index\.js['"]/g, 'const {$1} = __deps.engine;')
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]\.\.\/utils\/colors\.js['"]/g, 'const {$1} = __deps.colors;')
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]\.\.\/utils\/anchors\.js['"]/g, 'const {$1} = __deps.anchors;')
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]\.\.\/utils\/clusters\.js['"]/g, 'const {$1} = __deps.clusters;')
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]\.\.\/utils\/useDrawing\.js['"]/g, 'const {$1} = __deps.useDrawing;')
    .replace(/import\s+(\w+)\s+from\s+['"]stub:\w+['"]/g, 'const $1 = __deps.Stub;')
    .replace(/export\s+default\s+/, 'return ')

  const prevWin = globalThis.window
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  try {
    const compDef = new Function('__deps', rewritten)({
      vue: realVue,
      engine: realEngine,
      colors: realColors,
      anchors: realAnchors,
      clusters: realClusters,
      useDrawing: realUseDrawing,
      Stub,
    })

    // Headless renderer so Vue component lifecycle + watchers execute natively
    const noop = () => {}
    const createNode = (tag) => ({ tag, children: [], parentNode: null })
    const renderer = createRenderer({
      patchProp: noop,
      insert: (child, parent) => {
        if (!child || !parent) return
        child.parentNode = parent
        parent.children.push(child)
      },
      remove: noop,
      createElement: (tag) => createNode(tag),
      createText: (t) => createNode(`#text:${t}`),
      createComment: (t) => createNode(`#comment:${t}`),
      setText: noop,
      setElementText: noop,
      parentNode: (node) => node?.parentNode || null,
      nextSibling: () => null,
    })

    const mountWithInitial = async (initialStrokes) => {
      const changes = []
      let exposed = null
      const Harness = defineComponent({
        setup(props, ctx) {
          exposed = compDef.setup(props, ctx)
          return () => null
        },
        props: compDef.props,
        emits: compDef.emits,
      })
      const container = createNode('root')
      const app = renderer.createApp({
        render: () =>
          h(Harness, {
            board: { w: 400, h: 300 },
            initialStrokes,
            editing: true,
            canEdit: true,
            onChange: (next) => changes.push(next),
          }),
      })
      app.mount(container)
      await nextTick()
      return { exposed, changes, unmount: () => app.unmount() }
    }

    // Case A: First stroke commit on empty canvas emits immediately
    {
      const { exposed, changes, unmount } = await mountWithInitial([])
      assert.equal(changes.length, 0, 'mount with empty initialStrokes must not emit change')
      exposed.onSurfaceCommit(firstStroke)
      await nextTick()
      assert.equal(changes.length, 1, '1st stroke commit must emit change')
      assert.deepEqual(changes[0].map((s) => s.id), [2])
      unmount()
    }

    // Case B: First erase on seeded canvas emits immediately
    {
      const { exposed, changes, unmount } = await mountWithInitial([seed])
      assert.equal(changes.length, 0, 'mount with seeded initialStrokes must not emit change')
      exposed.onSurfaceErase([seed.id])
      await nextTick()
      assert.equal(changes.length, 1, '1st erase must emit change')
      assert.deepEqual(changes[0], [])
      unmount()
    }

    // Case C: First text note commit on empty canvas emits immediately
    {
      const { exposed, changes, unmount } = await mountWithInitial([])
      assert.equal(changes.length, 0)
      exposed.draftNote.value = { x: 50, y: 60, text: '首条便签', editId: null, color: '#111111' }
      exposed.commitDraftNote()
      await nextTick()
      assert.equal(changes.length, 1, '1st text note must emit change')
      assert.equal(changes[0].length, 1)
      assert.equal(changes[0][0].pen, 'text')
      assert.equal(changes[0][0].text, '首条便签')
      unmount()
    }
  } finally {
    if (prevWin === undefined) delete globalThis.window
    else globalThis.window = prevWin
  }
})

test('AnnotateControls is exported self-contained with inline SVG icons and zero private modal selectors', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const indexSrc = fs.readFileSync(path.join(root, 'index.js'), 'utf8')
  const compSrc = fs.readFileSync(path.join(root, 'components/AnnotateControls.vue'), 'utf8')
  const dtsSrc = fs.readFileSync(path.join(root, 'types/index.d.ts'), 'utf8')
  assert.match(indexSrc, /import AnnotateControls from '\.\/components\/AnnotateControls\.vue'/)
  assert.match(dtsSrc, /export declare const AnnotateControls:/)
  assert.doesNotMatch(compSrc, /\.mv-root|\.lb|\.m3-scrim|\.m3-btn/)
  assert.match(compSrc, /<svg\b/)
  assert.match(compSrc, /modalSelector/)
})
