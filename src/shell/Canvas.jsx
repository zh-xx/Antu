// @ts-check
// ============================================================
//  src/shell/Canvas.jsx —— the canvas shell
//
//  Everything "unrelated to which diagram is drawn" lives here, written once:
//    the viewport (the React Flow container), zoom limits, pan extents,
//    the minimap, re-fitting on resize, writing node sizes back.
//
//  A renderer hands over only a graph and its own overlay content; it **never touches
//  React Flow**. That way adding a second rendering kind needs not one word rewritten here.
//
//  Node events (hover, click, pane click) are passed in by the renderer, because
//  "what a click should do" is the rendering kind's own business; this only forwards them.
// ============================================================

import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ReactFlow, Background, Controls, MiniMap, Panel, PanOnScrollMode, getViewportForBounds, useNodesState, useEdgesState } from '@xyflow/react'

import { useLang } from './LangContext.jsx'
import { useTheme, themeVars } from '../theme/ThemeContext.jsx'
import { applyThemeTokens } from '../theme/themeTokens.js'
import { FIT_PADDING, fitWidthZoom, fitZoom, insetViewport, mergeInsets } from '../core/canvas.js'
import { EXPORT_CLASS, exportPng as runExportPng, renderPng } from './exportPng.js'
import { ShownSpecContext, useEnv, useUi, useViewValue } from './env.js'
import { nodesOfItem, pinTargetOf } from '../core/items.js'
import { placeDock } from './dockPlace.js'
import { frames } from './printPaper.js'
import { usePrintHost } from './printHost.js'
import { readSpecPref, specKeyOf, writeSpecPref } from './prefs.js'
import { measureChromeInsets } from './chromeInsets.js'
import { stampHostNode } from './hostAttrs.js'

/** React Flow's minimap width plus its border, until one has been measured */
const MINIMAP_WIDTH = 202

/** Shared empty style: an absent `style` prop is not a new object on every render */
const NO_STYLE = {}

/**
 * The capsule's width on one line, whether or not it is wrapped now: its items side by side with their margins
 * (the separators have some), the gaps between them, its padding and border. (A wrapped bar's own width says
 * nothing about how wide it would be unwrapped.)
 */
function oneLineWidth(bar) {
  const px = (style, keys) => keys.reduce((s, k) => s + (parseFloat(style[k]) || 0), 0)
  const cs = getComputedStyle(bar)
  const items = [...bar.children].filter((c) => getComputedStyle(c).position !== 'absolute')
  const gap = parseFloat(cs.columnGap) || 0
  const width = items.reduce((s, c) => s + c.getBoundingClientRect().width + px(getComputedStyle(c), ['marginLeft', 'marginRight']), 0)
  return Math.ceil(width + gap * Math.max(items.length - 1, 0) + px(cs, ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']))
}

/** Zoom-in ceiling. It used to be 1:1, on the grounds that "zooming further only
 *  stretches the same pixels": true of the information content, false for
 *  readability, since with every field on the on-screen text is only 8px.
 *  The ceiling only exists to prevent absurd zoom levels. */
const MAX_ZOOM = 3

/** The pan range leaves this much on all four sides of the content: panning stops at the edge instead of sliding into blank space */
const PAN_PAD = 160

/**
 * React Flow v13 treats a numeric `padding` as CSS pixels (not a ratio) and a `"N%"` string as per-side percentage
 * of the viewport. Converting `FIT_PADDING` (total scale `1 / (1 + FIT_PADDING)`) to per-side percent keeps React
 * Flow's `getViewportForBounds` / `fitBounds` / `fitView` aligned with `fitZoom` in `src/core/canvas.js`.
 * @type {`${number}%`}
 */
const RF_FIT_PADDING = /** @type {`${number}%`} */ (`${((FIT_PADDING / (2 * (1 + FIT_PADDING))) * 100).toFixed(2)}%`)

/** The whole picture as one empty node, for the minimap alone (see miniGhost below) */
const MiniGhost = () => null
const MINI_GHOST_ID = '__minimap__'
const miniGhost = ({ width, height }) => ({
  id: MINI_GHOST_ID,
  type: 'miniGhost',
  position: { x: 0, y: 0 },
  width: Math.max(1, width),
  height: Math.max(1, height),
  draggable: false,
  selectable: false,
  connectable: false,
  focusable: false,
  data: {},
  style: { pointerEvents: 'none', visibility: 'hidden' },
})


/** The element an item's node stands at: a canvas node, or a row of the flowchart's rule table (`rule:<id>`) */
const selectorOf = (id) =>
  id.startsWith('rule:')
    ? `[data-pin-id="${CSS.escape(id)}"]`
    : `[data-antu="node"][data-id="${CSS.escape(id)}"]`

export default function Canvas({
  ref,
  graph,
  // Optional: without it the graph itself is the fit key (see the fit effect below)
  fitKey = graph,
  fitWidth = false,
  fitSelf = false,
  fitMinZoom = 0,
  fitMaxZoom = 0,
  nodeTypes,
  showGrid = false,
  // Optional: a renderer that has no CSS variables to set leaves it out
  style = NO_STYLE,
  children,
  // Optional: a renderer with no hover / click handling (the route map) leaves them out
  onNodeMouseEnter = /** @type {((event: any, node: any) => void) | undefined} */ (undefined),
  onNodeMouseLeave = /** @type {((event: any, node: any) => void) | undefined} */ (undefined),
  onNodeClick = /** @type {((event: any, node: any) => void) | undefined} */ (undefined),
  onPaneClick = /** @type {(() => void) | undefined} */ (undefined),
}) {
  // Nodes must live in writable state: React Flow writes the measured sizes back onto
  // the nodes via onNodesChange, and everything that depends on size (the MiniMap and
  // the like) relies on that write-back.
  const { ariaLabels, t } = useLang()
  // The spec now drawn (App provides it through ShownSpecContext), so the shell can key its own per-diagram choices
  const shownSpec = useContext(ShownSpecContext)
  // The decoration layers are declared 1×1 (see fact/timeline/nodes.js), so the minimap saw nothing of a picture drawn
  // only by layers (the route map, the relation path): one empty node as large as the picture gives it its extent
  const allNodeTypes = useMemo(() => ({ ...nodeTypes, miniGhost: MiniGhost }), [nodeTypes])
  const { theme } = useTheme()
  // The shell keeps one light look in every theme; a dark theme darkens it (shellVars in theme/ThemeContext.jsx)
  const dark = theme.scheme === 'dark'
  const shell = { dots: dark ? theme.color.dots : '#e8ebef', miniMask: dark ? 'rgba(10, 13, 18, 0.62)' : undefined }
  const miniColor = (node) => (node.id === MINI_GHOST_ID ? (dark ? theme.color.miniGhost : '#eef1f5') : dark ? theme.color.mini : '#cbd5e1')
  const [nodes, setNodes, onNodesChange] = useNodesState(
    [miniGhost(graph.size), ...graph.nodes].map((n) => stampHostNode(n, MINI_GHOST_ID)),
  )
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges)

  useEffect(() => {
    // Replacing the whole set wipes React Flow's runtime state, of which selected
    // must survive: it weights the selected node (z-index 1000), and once wiped, a
    // pinned overlay is covered by a neighbouring card.
    // measured is kept for a node of the same id and type (issue #182). Without it every rebuild (a hover, a
    // paint-only switch) left the node with no size until React Flow measured it again, and it hides a node it has
    // not measured: the node vanished under the pointer, the pointer then hit the pane, the hover cleared, the
    // graph was rebuilt, and so on, a flicker. A card whose height really changed is measured again by React Flow's
    // own resize observer on the node, so the old size is only what shows until then.
    setNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]))
      return [miniGhost(graph.size), ...graph.nodes].map((n) => {
        const old = prevById.get(n.id)
        let next = stampHostNode(n, MINI_GHOST_ID)
        if (!old) return next
        if (old.measured && old.type === n.type) next = { ...next, measured: old.measured }
        return old.selected ? { ...next, selected: true } : next
      })
    })
    setEdges(graph.edges)
  }, [graph, setNodes, setEdges])

  // `fitKey` says when the *layout* changed. Without it every new graph object re-fits, which is
  // right for a view switch but wrong for paint-only changes (a lit box while hovering a rule row):
  // they rebuilt the graph and threw a zoomed-in reader back to the overview (issue #21).
  //
  // The graph changed, so the viewport must be fitted again, or the bottom is cut
  // off-screen. fitView only runs once on init; this covers the later ones. Later fits
  // animate, so the view slides over instead of flashing (the first open does not
  // animate, otherwise the page moves by itself the moment it appears).
  const rfRef = useRef(/** @type {import('@xyflow/react').ReactFlowInstance<any, any> | null} */ (null))
  // Fit to the size the layout computed (graph.size), not to what React Flow can measure: the decoration
  // layers are declared 1×1 (see fact/timeline/nodes.js), so their real extent — a group box wider than
  // its nodes — never reached fitView's bounds and was cut off (issue #42). graph.size is also what
  // fitZoom and the pan limits use, so the three now agree.
  // Whether fit() has placed the picture yet. The first attempt is made one frame after mount, which can come before
  // React Flow hands over its instance (onInit); fit() then did nothing, and the page stayed at React Flow's default
  // viewport, only centred by the pan limits (a long chronicle opened at its very top, with no margin). onInit runs the
  // first fit when that happened.
  const fittedRef = useRef(false)
  const { drawn, fitInsets: hostFitInsets } = useEnv()
  // Fit clears the label card and the dock (issue 166): measure chrome, then let a host's fitInsets replace sides
  const fitArea = (el) => {
    if (!el?.clientWidth || !el?.clientHeight) return null
    const insets = mergeInsets(measureChromeInsets(el), hostFitInsets)
    return insetViewport(el.clientWidth, el.clientHeight, insets)
  }
  /**
   * @param {number} [duration]
   * @param {{ readable?: boolean }} [opts]  `readable: true` (opening / kind change): keep fitMinZoom so
   *   wide flows stay readable and scroll sideways. Explicit fitView (button / host) omits it so the
   *   whole diagram fits (issue 166).
   */
  const fit = (duration = 300, { readable = false } = {}) => {
    const { width, height } = graph.size
    if (!rfRef.current) return
    fittedRef.current = true
    // A diagram read top to bottom (fitWidth) opens at the zoom that fits its width (never above
    // 1:1), scrolled to the top; one shorter than the screen is centred instead.
    const el = canvasRef.current
    const area = fitArea(el)
    if (fitWidth && width && height && area) {
      const zoom = fitWidthZoom(graph.size, area)
      const pad = (area.height * FIT_PADDING) / 4
      const y =
        height * zoom + pad * 2 <= area.height ? area.top + (area.height - height * zoom) / 2 : area.top + pad
      rfRef.current.setViewport({ x: area.left + (area.width - width * zoom) / 2, y, zoom }, { duration })
      return
    }
    // A wide or tall picture (fitMinZoom: the procedure route map and flowchart) does not shrink
    // below a readable zoom on open: whichever axis fits centres inside the safe area, and the
    // overflowing axis starts from the leading edge so the reader scrolls. An explicit fitView
    // skips this so the whole diagram is on screen.
    if (readable && fitMinZoom && width && height && area) {
      const whole = fitZoom(graph.size, area)
      if (whole < fitMinZoom) {
        const zoom = fitMinZoom
        const x =
          width * zoom + 16 <= area.width
            ? area.left + (area.width - width * zoom) / 2
            : area.left + (area.width * FIT_PADDING) / 4
        const y =
          height * zoom + 16 <= area.height
            ? area.top + (area.height - height * zoom) / 2
            : area.top + (area.height * FIT_PADDING) / 4
        rfRef.current.setViewport({ x, y, zoom }, { duration })
        return
      }
    }
    // A small picture does not open enlarged to fill the screen (fitMaxZoom: the relationship graph and focus view):
    // the text stays about the size it was drawn at, centred, and the rest of the screen is left empty
    if (fitMaxZoom && width && height && area) {
      const whole = Math.min(area.width / (width * (1 + FIT_PADDING)), area.height / (height * (1 + FIT_PADDING)))
      if (whole > fitMaxZoom) {
        const zoom = fitMaxZoom
        rfRef.current.setViewport(
          {
            x: area.left + (area.width - width * zoom) / 2,
            y: area.top + (area.height - height * zoom) / 2,
            zoom,
          },
          { duration },
        )
        return
      }
    }
    // The same placement fitBounds makes, but from the element's own size: React Flow measures its container with an
    // observer of its own that can lag a frame or more behind a host's resize (a panel that goes from full screen to
    // a split), and fitBounds fitted that old width — the picture came out cut off on the right. No zoom floor here
    // either: minZoom is state that follows the same resize one render later, and a stale floor would clamp the fit.
    // Insets keep the fitted picture clear of the label card and the dock capsule (issue 166).
    if (width && height && area) {
      const to = getViewportForBounds({ x: 0, y: 0, width, height }, area.width, area.height, 0.01, MAX_ZOOM, RF_FIT_PADDING)
      rfRef.current.setViewport({ ...to, x: to.x + area.left, y: to.y + area.top }, { duration })
      return
    }
    if (width && height) rfRef.current.fitBounds({ x: 0, y: 0, width, height }, { padding: RF_FIT_PADDING, duration })
    else rfRef.current.fitView({ padding: RF_FIT_PADDING, duration })
  }
  const firstFitRef = useRef(true)
  // whether the first fit has run: a host's select and focus wait for it (held by the command bus till then)
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    // Wait one frame so React Flow measures the new sizes first
    const id = requestAnimationFrame(() => {
      const first = firstFitRef.current
      // Opening and kind changes use the readable floor; the fit-view button and host fitView do not
      fit(first ? 0 : 300, { readable: true })
      // An async layout (relationship #181, flowchart issue 330) may first paint an empty placeholder.
      // Do not settle `ready` / release held select·focus until there is a real content box; keep
      // `first` so the next fitKey (the finished layout) still counts as the opening fit.
      if (!(graph.size?.width > 0 || graph.size?.height > 0)) return
      firstFitRef.current = false
      // the diagram is on the screen and fitted: a host waiting on `ready` may now take its picture
      if (first) {
        drawn()
        setPlaced(true)
      }
    })
    return () => cancelAnimationFrame(id)
  }, [fitKey ?? graph])

  /** @type {[[number, number], [number, number]]} */
  const translateExtent = useMemo(
    () => [
      [-PAN_PAD, -PAN_PAD],
      [graph.size.width + PAN_PAD, graph.size.height + PAN_PAD],
    ],
    [graph],
  )

  // Measure the real size of the canvas container to compute the zoom at which the
  // whole diagram just fits
  const canvasRef = useRef(/** @type {HTMLElement | null} */ (null))
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setCanvasSize({ width, height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The zoom floor is the factor at which the whole diagram just fits: shrinking below
  // a full overview is not allowed, or it becomes a small patch in the middle of the
  // window surrounded by blank space.
  // It is computed with the same function as fitView so the two numbers cannot drift
  // apart (see core/canvas.js).
  // On paper the reader cannot scroll: the whole diagram has to be inside the printable area,
  // so the readable zoom floor the kinds use on screen does not apply while printing (issue 123).
  const [printing, setPrinting] = useState(false)
  const minZoom = useMemo(() => {
    if (printing) return 0.01
    const { width, height } = canvasSize
    if (!width || !height) return 0.1
    // Same clear area fit() uses, so the floor cannot leave content under the chrome
    const area = fitArea(canvasRef.current) || { width, height }
    return Math.max(fitZoom(graph.size, area), 0.05)
  }, [printing, canvasSize, graph, hostFitInsets])

  // The whole picture into the sheet, ignoring the kind's own fit rules: a route map opens at a
  // readable zoom on screen and the reader scrolls sideways, but that would crop the paper.
  const fitPaper = (area) => {
    const rf = rfRef.current
    if (!rf || !area) return
    const { width, height } = graph.size
    if (width && height) {
      const to = getViewportForBounds({ x: 0, y: 0, width, height }, area.width, area.height, 0.01, MAX_ZOOM, RF_FIT_PADDING)
      rf.setViewport(to, { duration: 0 })
      return
    }
    rf.fitView({ padding: RF_FIT_PADDING, duration: 0 })
  }

  // Why export lives here: it has to grab the .react-flow__viewport node, and this is
  // the only place in the project that knows what the canvas DOM looks like and how
  // large the content is (graph.size).
  // A renderer only receives an exportPng method and still never touches React Flow
  // (see docs/fact/rendering.md §10).
  /** @param {{ title?: string }} [opts] */
  const exportPng = ({ title } = {}) => runExportPng({ rootEl: canvasRef.current, graph, title, background: theme.color.exportBg })
  /** Pan/zoom smoothly to centre a single diagram node (used by guided walkthrough; issue 350). */
  const focusNode = (id) => {
    const rf = rfRef.current
    if (!rf || !id) return
    const target = graph.nodes.find((n) => n.id === id)
    if (!target || !target.position) return
    const w = target.data?.w ?? target.width ?? 144
    const h = target.data?.h ?? target.height ?? 56
    const cx = target.position.x + w / 2
    const cy = target.position.y + h / 2
    const curZoom = typeof rf.getZoom === 'function' ? rf.getZoom() : 1
    rf.setCenter(cx, cy, { zoom: Math.max(curZoom, 1.05), duration: 260 })
  }
  const fitView = () => fitRef.current?.()
  useImperativeHandle(
    ref,
    () => ({ exportPng, focusNode, fitView }),
    [graph],
  )

  // A host that mounted the diagram (src/embed/) asks the canvas for these two; on the viewer page nobody does
  const { commands } = useEnv()
  // the latest fit, read when the command comes
  const fitRef = useRef(fit)
  fitRef.current = fit

  // The Print action (src/shell/printHost.js) needs the diagram's size and the way back to a
  // fitted picture. Print only exists on the viewer page, and this is where the canvas registers.
  const printHost = usePrintHost()
  useEffect(() => {
    if (!printHost) return undefined
    printHost.attach({
      size: graph.size,
      // The sheet's printable area is set on the app root (styles.css), then the canvas is fitted
      // to it: one frame for the CSS to land, another for the resize to be measured.
      prepare: async (area) => {
        const app = /** @type {HTMLElement | null} */ (canvasRef.current?.closest('.antu-app') ?? null)
        if (!app) return
        setPrinting(true)
        app.style.setProperty('--antu-print-w', `${area.width}px`)
        app.style.setProperty('--antu-print-h', `${area.height}px`)
        app.dataset.printPrep = ''
        await frames(2)
        fitPaper(area)
      },
      finish: () => {
        const app = /** @type {HTMLElement | null} */ (canvasRef.current?.closest('.antu-app') ?? null)
        if (app) {
          delete app.dataset.printPrep
          app.style.removeProperty('--antu-print-w')
          app.style.removeProperty('--antu-print-h')
        }
        setPrinting(false)
        frames(1).then(() => fitRef.current(0))
      },
    })
    return () => printHost.attach(null)
  }, [printHost, graph])

  useEffect(() => {
    const offFit = commands.on('fitView', () => fitRef.current(300))
    /** @param {{ pixelRatio?: number }} [opts] */
    const onExportPng = ({ pixelRatio } = {}) => renderPng({ rootEl: canvasRef.current, graph, pixelRatio, background: theme.color.exportBg })
    const offPng = commands.on('exportPng', onExportPng)
    return () => {
      offFit()
      offPng()
    }
  }, [commands, graph])

  // A host names items of its spec (issue 164): `select` pins the card of one as a click would, `focus` brings it
  // into view, `highlight` rings them. An item is found among the canvas nodes the way `select` events name them
  // back (core/items.js); a rule of the flowchart is a row of its table, found by its `data-pin-id`.
  const { highlight } = useEnv()
  const latestRef = useRef(
    /** @type {{ spec: object | null, graph: any, minZoom: number }} */ ({ spec: null, graph: null, minZoom: 0 }),
  )
  latestRef.current = { spec: shownSpec, graph, minZoom }
  useEffect(() => {
    if (!placed) return undefined
    const elementOf = (id) => canvasRef.current?.querySelector(selectorOf(id))
    const markSelected = (target) =>
      setNodes((prev) => prev.map((n) => (!!n.selected === (n.id === target) ? n : { ...n, selected: n.id === target })))
    /** A held select/focus can land before React Flow paints the node; retry a few frames (issue 335). */
    let selectRetry = 0
    let focusRetry = 0
    let selectRaf = 0
    let focusRaf = 0
    const offSelect = commands.on('select', (id) => {
      // a kind no reader can pin anything in (the route map) has nobody to answer
      if (!commands.has('pin')) return false
      if (id === null) {
        if (selectRaf) cancelAnimationFrame(selectRaf)
        selectRaf = 0
        selectRetry = 0
        commands.run('pin', null)
        markSelected(null)
        return true
      }
      const { spec, graph: g } = latestRef.current
      const target = pinTargetOf(spec, g.nodes, id)
      if (!target) return false
      if (!elementOf(target)) {
        // Held select is flushed once when the handler registers; if the card is not in the DOM yet
        // the pin would be lost — retry briefly instead of answering false forever.
        if (selectRetry < 60) {
          selectRetry += 1
          selectRaf = requestAnimationFrame(() => commands.run('select', id))
        }
        return false
      }
      selectRetry = 0
      commands.run('pin', target)
      markSelected(target)
      return true
    })
    const offFocus = commands.on('focus', (id) => {
      const { spec, graph: g, minZoom: floor } = latestRef.current
      const el = nodesOfItem(spec, g.nodes, id).map(elementOf).find(Boolean)
      const rf = rfRef.current
      const box = canvasRef.current?.getBoundingClientRect()
      if (!el || !rf || !box?.width) {
        if (typeof id === 'string' && nodesOfItem(spec, g.nodes, id).length && focusRetry < 60) {
          focusRetry += 1
          focusRaf = requestAnimationFrame(() => commands.run('focus', id))
        }
        return false
      }
      focusRetry = 0
      const rect = el.getBoundingClientRect()
      const zoom = rf.getZoom()
      const centre = rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      // the zoom stays, unless the item would not fit in the window at it
      const fits = Math.min((box.width * 0.9 * zoom) / rect.width, (box.height * 0.9 * zoom) / rect.height)
      rf.setCenter(centre.x, centre.y, { zoom: Math.max(Math.min(zoom, fits), floor), duration: 300 })
      return true
    })
    return () => {
      if (selectRaf) cancelAnimationFrame(selectRaf)
      if (focusRaf) cancelAnimationFrame(focusRaf)
      offSelect()
      offFocus()
    }
  }, [placed, commands, setNodes])
  const marked = useSyncExternalStore(highlight.subscribe, highlight.get)
  // the ring is the theme's own colour, and an export (which marks the app with EXPORT_CLASS) leaves it out
  const markCss = useMemo(() => {
    const selectors = marked
      .flatMap((id) => nodesOfItem(shownSpec, graph.nodes, id))
      .map(selectorOf)
    if (!selectors.length) return ''
    return `.antu-app:not(.${EXPORT_CLASS}) :is(${selectors.join(', ')}) { outline: 3px solid var(--antu-accent, var(--antu-side1)); outline-offset: 4px; }`
  }, [marked, shownSpec, graph])

  // The pieces of the shell a host may turn off (`mount(…, { ui })`); all on for the viewer page
  const showZoom = useUi('zoom')
  const showMinimap = useUi('minimap')
  const showCapsule = useUi('capsule')
  // Wheel / drag pan the diagram unless the host turns them off (a chat card: the conversation must still scroll)
  const panOnScroll = useUi('panOnScroll')
  const panOnDrag = useUi('panOnDrag')

  // The dock fold (issue 200): resolved like every other view state, so a host may open it folded or lock it.
  // A reader's click writes `dockFolded`; a locked one has no control, so a locked-folded dock is hidden whole.
  const { prefs } = useEnv()
  const specKey = specKeyOf(shownSpec)
  // The fold is remembered per diagram (issue 236), in a map from the diagram's content key to the fold.
  const dockFold = useViewValue('shell.dockFolded', readSpecPref(prefs, 'dockFolded', specKey) === true, false)
  const [dockFolded, setDockFolded] = useState(dockFold.value === true)
  const dockLocked = dockFold.locked
  const canFold = !dockLocked
  const dockVisible = showCapsule && !(dockLocked && dockFolded)
  const toggleDockFold = () => {
    const next = !dockFolded
    setDockFolded(next)
    dockFold.touch()
    writeSpecPref(prefs, 'dockFolded', specKey, next)
  }

  // Where the capsule goes on this width, and whether the minimap gives way to it (shell/dockPlace.js)
  const [dock, setDock] = useState(
    /** @type {{ left: number | null, maxWidth: number | null, hideMinimap: boolean }} */ ({ left: null, maxWidth: null, hideMinimap: false }),
  )
  const minimapWidthRef = useRef(MINIMAP_WIDTH)
  useLayoutEffect(() => {
    const el = canvasRef.current
    if (!el || !dockVisible) return undefined
    const place = () => {
      // folded, the bar is not rendered: measure the one open button instead, so the minimap can come back
      const bar = el.querySelector('.antu-dock-capsule .antu-dock-bar')
      const open = el.querySelector('.antu-dock-capsule .antu-dock-open')
      const natural = bar ? oneLineWidth(bar) : open ? Math.ceil(open.getBoundingClientRect().width) : 0
      if (!natural || !el.clientWidth) return
      const box = el.getBoundingClientRect()
      const zoom = showZoom ? el.querySelector('.react-flow__controls') : null
      const mini = /** @type {HTMLElement | null} */ (el.querySelector('.react-flow__minimap'))
      if (mini?.offsetWidth) minimapWidthRef.current = mini.offsetWidth
      const next = placeDock({
        width: el.clientWidth,
        natural,
        zoomRight: zoom ? zoom.getBoundingClientRect().right - box.left : null,
        minimapWidth: showMinimap ? minimapWidthRef.current : null,
      })
      setDock((prev) => (prev.left === next.left && prev.maxWidth === next.maxWidth && prev.hideMinimap === next.hideMinimap ? prev : next))
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    const target = el.querySelector('.antu-dock-capsule .antu-dock-bar') || el.querySelector('.antu-dock-capsule .antu-dock-open')
    if (target) ro.observe(target)
    return () => ro.disconnect()
    // Not on `children`: it is a new element on every render (a hover re-renders), and measuring again then
    // cost some forty style reads each time. The observer already sees the capsule change size when its
    // content does. `dockFolded` is on the list because the bar unmounts then and the button takes its place.
  }, [dockVisible, showZoom, showMinimap, dockFolded])
  const dockStyle = dock.left == null
    ? undefined
    // (a React Flow panel has a margin of its own; `left` is already measured from the canvas edge)
    : { left: dock.left, marginLeft: 0, transform: 'none', ...(dock.maxWidth != null ? { '--antu-dock-max': `${dock.maxWidth}px` } : {}) }

  // Host colour overlays (issue 293); empty on the viewer page
  const { themeTokens: tokenStore } = useEnv()
  const hostTokens = useSyncExternalStore(tokenStore.subscribe, tokenStore.get)

  // The theme reaches the diagram only: its CSS variables sit on the viewport (the layer the export clones), not on the
  // app root, so the shell round it keeps one look in every theme. Host tokens overlay after the named theme.
  useEffect(() => {
    const viewport = /** @type {HTMLElement | null} */ (canvasRef.current?.querySelector('.react-flow__viewport') ?? null)
    if (!viewport) return
    const vars = applyThemeTokens(themeVars(theme), hostTokens, theme.id)
    for (const [k, v] of Object.entries(vars)) viewport.style.setProperty(k, v)
  }, [theme, graph, hostTokens])

  return (
    <main
      className={`antu-canvas${showGrid ? ' show-grid' : ''}`}
      ref={canvasRef}
      style={style}
    >
      {markCss && <style>{markCss}</style>}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={allNodeTypes}
        forceColorMode={dark ? 'dark' : 'light'}
        ariaLabelConfig={ariaLabels}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        // Both trackpad and mouse should feel right, following the usual convention
        // "scroll = pan, with a modifier = zoom":
        //   two-finger swipe / wheel         → pan (panOnScroll), unless the host set ui.panOnScroll false
        //   pinch / Ctrl(Cmd)+wheel          → zoom (zoomOnPinch, a path independent of the wheel)
        //   press and drag                   → pan (unless ui.panOnDrag is false)
        // When panOnScroll is off, zoomOnScroll stays off so the wheel reaches the page (a chat card).
        // preventScrolling must follow: xyflow's zoom-on-scroll handler still calls preventDefault on
        // plain wheel events unless it is false, which would block the host page from scrolling.
        panOnScroll={panOnScroll}
        panOnScrollMode={PanOnScrollMode.Free}
        panOnScrollSpeed={1}
        preventScrolling={panOnScroll}
        zoomOnScroll={false}
        zoomOnPinch
        panOnDrag={panOnDrag}
        translateExtent={translateExtent}
        onInit={(inst) => {
          rfRef.current = inst
          if (!fittedRef.current) requestAnimationFrame(() => fit(0, { readable: true }))
        }}
        onNodeMouseEnter={onNodeMouseEnter}
        onNodeMouseLeave={onNodeMouseLeave}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        // A diagram whose content is mostly decoration layers (fitSelf: the relation path) is
        // fitted to graph.size by fit() alone, not to the boxes React Flow can measure.
        // A width-fitted diagram is placed by fit() alone: React Flow's own initial fit runs once the nodes are
        // measured, which can come after fit() and would shrink a long column back to the whole
        fitView={!fitWidth && !fitSelf}
        fitViewOptions={{ padding: RF_FIT_PADDING, ...(fitMaxZoom ? { maxZoom: fitMaxZoom } : {}) }}
        minZoom={minZoom}
        maxZoom={MAX_ZOOM}
      >
        {/* The shell (dot grid, zoom, minimap, dock) is not themed: only the diagram is; its variables are set on the viewport below */}
        <Background gap={20} color={shell.dots} />
        {/* The padding must match the initial fit, or clicking the button once makes the zoom jump */}
        {showZoom && <Controls showInteractive={false} onFitView={() => fit(300)} />}
        {/* The display controls float centred below the canvas: the zoom controls are bottom left and the minimap bottom right, so the three do not collide */}
        {dockVisible && (
          <Panel position="bottom-center" className={`antu-dock-capsule${canFold && !dockFolded ? ' has-fold' : ''}${dock.maxWidth != null ? ' is-wrapped' : ''}`} style={dockStyle}>
            {dockFolded ? (
              // Folded: the renderer's bar is not drawn; one capsule-styled button at the same spot opens it again
              <button className="antu-dock-open" onClick={toggleDockFold} aria-expanded={false} title={t('dock.display')} aria-label={t('dock.display')}>
                {/* sliders: the usual "display options" mark, kept beside the words */}
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
                  <circle cx="6" cy="4.5" r="1.5" fill="currentColor" />
                  <circle cx="10.5" cy="8" r="1.5" fill="currentColor" />
                  <circle cx="5.5" cy="11.5" r="1.5" fill="currentColor" />
                </svg>
                {t('dock.display')}
              </button>
            ) : (
              <>
                {children}
                {/* The renderer's bar is its own, so the fold control is drawn here: absolutely at the right
                    inside the capsule, with `has-fold` giving the bar room for it */}
                {canFold && (
                  <span className="antu-dock-fold-wrap">
                    <span className="antu-dock-sep" />
                    <button className="antu-dock-fold" onClick={toggleDockFold} aria-expanded title={t('dock.fold')} aria-label={t('dock.fold')}>
                      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3.5 5.5 8 10.5l4.5-5" />
                      </svg>
                    </button>
                  </span>
                )}
              </>
            )}
          </Panel>
        )}
        {showMinimap && !(dockVisible && dock.hideMinimap) && <MiniMap pannable zoomable nodeColor={miniColor} maskColor={shell.miniMask} />}
      </ReactFlow>
    </main>
  )
}
