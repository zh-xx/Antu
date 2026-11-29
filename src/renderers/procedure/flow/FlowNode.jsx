// @ts-check
// ============================================================
//  src/renderers/procedure/flow/FlowNode.jsx — one node of the flowchart
//
//  Two dimensions, never mixed (spec/procedure/schema-draft.md §4.3):
//    kind    fixes the **shape**: start / end pills, step box, decision diamond,
//            document with a wavy bottom, note with a folded corner
//    outcome fixes the **colour**: positive green, negative red, neutral grey (with the States switch, one of four
//    states read from kind and outcome, palette.js)
//
//  The size comes from metrics.js through layout.js (data.w / data.h); this file never
//  decides a size of its own. The outline is drawn in SVG because a diamond, a wavy bottom
//  and a folded corner cannot be made with CSS borders; the text sits on top in HTML so it
//  wraps and clamps like the rest of the interface.
//
//  Detail works like the fact card's: hover peeks, click pins, the overlay covers the canvas
//  rather than resizing anything, so no node ever moves.
// ============================================================

import { memo, useContext } from 'react'
import { PreviewContext } from '../../../shell/previewContext.js'
import { SOURCE_TYPE_KEYS, labelOf } from '../../../core/labels.js'
import { useLang } from '../../../shell/LangContext.jsx'
import { nodePaint } from './palette.js'
import { shortDetail, wordsOf } from './metrics.js'
import { useTheme } from '../../../theme/ThemeContext.jsx'

/** Inset of the outline from the node box, so a 1.5px stroke is not clipped at the edge */
const INSET = 1

/**
 * The outline of one shape, as SVG children. w / h are the node's design size.
 * Paint goes on as attributes (see palette.js for why not CSS).
 */
function Outline({ kind, outcome, w, h, theme, states, isSpine = false }) {
  const p = nodePaint(kind, outcome, theme, states)
  const isDark = theme.scheme === 'dark'
  const isPlainStep = kind !== 'start' && kind !== 'end' && kind !== 'note'
  const spineAccent = isSpine && isPlainStep && !p.dash
  const baseStroke = !isDark && isPlainStep && !isSpine && !p.dash ? theme.color.ink2 : p.stroke
  const baseWidth = spineAccent ? Math.max(p.width ?? 1.0, isDark ? 1.15 : 1.35) : (p.width ?? 0.95)
  const paint = { fill: p.fill, stroke: baseStroke, strokeWidth: baseWidth, ...(p.dash ? { strokeDasharray: p.dash } : {}) }
  const rim = theme.color.rim && theme.color.rim !== 'transparent' ? theme.color.rim : null
  const x = INSET
  const y = INSET
  const W = w - INSET * 2
  const H = h - INSET * 2
  const rectRx = theme.radius.company ?? 1
  const rimLine = (rx, accent = false) => {
    if (!rim && !accent) return null
    const pad = accent ? Math.max(rectRx, 1) : Math.min(W / 4, Math.max(rx, 4))
    return (
      <line
        className="antu-pn-rim"
        x1={x + pad}
        y1={y + 0.75}
        x2={x + W - pad}
        y2={y + 0.75}
        stroke={accent ? theme.color.side1 : rim}
        strokeWidth={accent ? 1.5 : 1}
      />
    )
  }
  switch (kind) {
    case 'start':
      return (
        <>
          <rect className="antu-pn-shape" {...paint} x={x} y={y} width={W} height={H} rx={H / 2} />
          {rimLine(H / 2)}
        </>
      )
    case 'end':
      // Single fine-line capsule: distinguished functionally from start by fill/stroke & state, no decorative double ring
      return (
        <>
          <rect className="antu-pn-shape" {...paint} strokeWidth={Math.max(p.width ?? 1.15, 1.15)} x={x} y={y} width={W} height={H} rx={H / 2} />
          {rimLine(H / 2)}
        </>
      )
    case 'decision':
      return (
        <polygon
          className="antu-pn-shape"
          {...paint}
          stroke={spineAccent && isDark ? theme.color.side1 : paint.stroke}
          points={`${w / 2},${y} ${w - INSET},${h / 2} ${w / 2},${h - INSET} ${x},${h / 2}`}
        />
      )
    case 'document': {
      // A box whose bottom edge is one wave: down on the left half, up on the right
      const wave = 7
      const c = Math.max(2, rectRx)
      const bottom = y + H - wave
      return (
        <>
          <path
            className="antu-pn-shape" {...paint}
            d={
              `M ${x} ${y + c} Q ${x} ${y} ${x + c} ${y} L ${x + W - c} ${y} Q ${x + W} ${y} ${x + W} ${y + c} ` +
              `L ${x + W} ${bottom} C ${x + W * 0.75} ${bottom - wave * 1.6} ${x + W * 0.5} ${bottom - wave * 0.2} ` +
              `${x + W * 0.5} ${bottom + wave * 0.4} S ${x + W * 0.2} ${bottom + wave * 1.8} ${x} ${bottom} Z`
            }
          />
          {rimLine(c, spineAccent && isDark)}
        </>
      )
    }
    case 'note': {
      // Folded top-right corner: explanation, not a step of the flow
      const f = 14
      return (
        <>
          <path
            className="antu-pn-shape" {...paint}
            d={`M ${x} ${y} L ${x + W - f} ${y} L ${x + W} ${y + f} L ${x + W} ${y + H} L ${x} ${y + H} Z`}
          />
          <path className="antu-pn-fold" fill="none" stroke={p.fold} strokeWidth={0.9} d={`M ${x + W - f} ${y} L ${x + W - f} ${y + f} L ${x + W} ${y + f}`} />
        </>
      )
    }
    default:
      return (
        <>
          <rect className="antu-pn-shape" {...paint} x={x} y={y} width={W} height={H} rx={rectRx} />
          {rimLine(rectRx, spineAccent && isDark)}
        </>
      )
  }
}

/**
 * @typedef {{ id: string, name?: string, type?: string, quote?: string }} FlowSource
 * @typedef {{
 *   kind: string,
 *   outcome?: string,
 *   label: string,
 *   detail?: string,
 * }} FlowSpecNode
 * @typedef {{
 *   node: FlowSpecNode,
 *   w: number,
 *   h: number,
 *   textW: number,
 *   cut?: boolean,
 *   ruleCount?: number,
 *   lit?: boolean,
 *   dim?: boolean,
 *   focused?: boolean,
 *   states?: boolean,
 *   isSpine?: boolean,
 *   stageLabel?: string,
 *   actorNames: string[],
 *   sources: FlowSource[],
 *   showDetail?: boolean,
 *   vertical: boolean,
 *   layer: number,
 * }} FlowNodeData
 * @type {(props: { id: string, data: FlowNodeData }) => import('react').ReactNode}
 */
const FlowNode = memo(function FlowNode({ id, data }) {
  const { node, w, h, textW, cut = false, ruleCount = 0, lit = false, dim = false, focused = false, states = false, isSpine, stageLabel, actorNames, sources, showDetail, vertical, layer } = data
  const { hoveredId, pinnedId, pin, unpin } = useContext(PreviewContext)
  const { t, lang } = useLang()
  const { theme } = useTheme()

  const isPinned = pinnedId === id
  const showPreview = !pinnedId && hoveredId === id
  const open = isPinned || showPreview
  const kind = node.kind
  const outcome = node.outcome || 'neutral'
  const detail = (showDetail || kind === 'note') && node.detail ? (kind === 'note' ? String(node.detail).replace(/\s*\n\s*/g, ' ') : shortDetail(node.detail).text) : ''

  // The overlay pops towards where there is room, the same rule as the fact card: the first
  // layer has nothing before it along the flow, so it opens after; the rest open before and
  // leave what follows visible.
  const side = vertical ? (layer === 0 ? 'below' : 'above') : layer === 0 ? 'right' : 'left'

  return (
    <div
      className={`antu-pn k-${kind} o-${outcome}${isSpine ? ' is-spine' : ''}${lit ? ' is-lit' : ''}${dim ? ' is-dim' : ''}${focused ? ' is-focused' : ''}`}
      style={{ width: w, height: h }}
      role="button"
      tabIndex={0}
      aria-label={node.label}
      aria-expanded={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (isPinned) unpin()
          else pin(id)
        } else if (e.key === 'Escape') {
          unpin()
        }
      }}
    >
      <svg className="antu-pn-svg" width={w} height={h} aria-hidden="true">
        <Outline kind={kind} outcome={outcome} w={w} h={h} theme={theme} states={states} isSpine={Boolean(isSpine)} />
      </svg>

      {/* The text column is exactly as wide as metrics.js measured it, so the lines break where the box was sized for */}
      <div className="antu-pn-body" style={{ width: textW }}>
        <div className="antu-pn-label">{wordsOf(node.label).map((word, i) => (
          <span key={i} className="antu-pn-word">{word}</span>
        ))}</div>
        {detail && <div className="antu-pn-detail">{detail}</div>}
      </div>

      {/* A note says what it is: a small tag in its corner, so it is not read as a step */}
      {kind === 'note' && <span className="antu-pn-tag" aria-hidden="true">{t('flow.noteTag')}</span>}

      {/* The node shows part of its text: the rest is in the popover */}
      {cut && <span className="antu-pn-more" aria-hidden="true">⋯</span>}

      {/* An end the rules lead to says how many: the table below lists them under its name */}
      {ruleCount > 0 && <span className="antu-pn-rules">{t('flow.ruleBadge', { n: ruleCount })}</span>}

      {open && (
        <div
          className={['antu-preview', 'nowheel', 'nopan', side, isPinned ? 'pinned' : ''].filter(Boolean).join(' ')}
        >
          {isPinned && (
            <button
              className="antu-preview-close"
              title={t('common.close')}
              onClick={(e) => {
                e.stopPropagation()
                unpin()
              }}
            >
              ×
            </button>
          )}

          {isPinned && (
            <>
              {stageLabel && <div className="antu-preview-time">{stageLabel}</div>}
              <div className="antu-preview-title">{node.label}</div>
              {actorNames.length > 0 && (
                <div className="antu-preview-actors">
                  {actorNames.map((n) => (
                    <span key={n} className="antu-actor-tag">
                      {n}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          {node.detail && <div className="antu-preview-text">{node.detail}</div>}

          {isPinned && sources.length > 0 && (
            <>
              <div className="antu-preview-sub">{t('card.sources', { n: sources.length })}</div>
              {sources.map((s) => (
                <div key={s.id} className="antu-source">
                  <div className="antu-source-name">
                    {s.name}
                    <span className="antu-source-type">{labelOf(SOURCE_TYPE_KEYS, s.type, lang)}</span>
                  </div>
                  {s.quote && <div className="antu-source-quote">{s.quote}</div>}
                </div>
              ))}
            </>
          )}

          {/* Provenance is never hidden behind "open it": hover already gives one line */}
          {!isPinned && (
            <div className={`antu-preview-src${sources.length ? '' : ' is-none'}`}>
              {sources.length
                ? t('card.sourcesList', { n: sources.length, names: sources.map((s) => s.name).join(' · ') })
                : t('card.sourcesUnlisted')}
            </div>
          )}

          {showPreview && <div className="antu-preview-hint">{t('flow.previewHint')}</div>}
        </div>
      )}
    </div>
  )
})

export default FlowNode
