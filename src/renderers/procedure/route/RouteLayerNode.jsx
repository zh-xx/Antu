// @ts-check
// ============================================================
//  src/renderers/procedure/route/RouteLayerNode.jsx — the whole route map, as one layer
//
//  The stage bands, the line with its stations, their labels, the branches hanging below and the arcs
//  under them. One decoration layer (1×1 to React Flow, drawn at full size inside); paint is given as SVG
//  attributes so the exported picture keeps it. The lists under the picture are the shared line layer's
//  (relationship/LineLayerNode.jsx). A station and a hanging box carry the node's detail as a tooltip.
// ============================================================

import { memo } from 'react'
import LineLayerNode from '../../relationship/LineLayerNode.jsx'
import { useTheme } from '../../../theme/ThemeContext.jsx'
import { stateOf, statePaint } from '../flow/palette.js'

/** A polyline through points as an SVG path, without the points that add no turn (a repeated or collinear one) */
const poly = (pts) => {
  const out = []
  for (const q of pts) {
    const n = out.length
    if (n && out[n - 1][0] === q[0] && out[n - 1][1] === q[1]) continue
    if (n > 1 && ((out[n - 2][0] === out[n - 1][0] && out[n - 1][0] === q[0]) || (out[n - 2][1] === out[n - 1][1] && out[n - 1][1] === q[1]))) out.pop()
    out.push(q)
  }
  return out.map((q, i) => `${i ? 'L' : 'M'} ${q[0]} ${q[1]}`).join(' ')
}

const arrowId = (c) => `antu-rt-arrow-${c.replace(/[^0-9a-z]/gi, '')}`

/**
 * @typedef {{ x: number, y: number, w: number, h: number }} RouteRect
 * @typedef {{ x: number, y: number, w: number, h: number, text: string }} RouteMore
 * @typedef {{
 *   id: string,
 *   kind: string,
 *   outcome: string,
 *   label: string,
 *   detail?: string,
 *   x: number,
 *   y: number,
 *   w: number,
 *   h: number,
 * }} RouteBox
 * @typedef {{
 *   from: string,
 *   fromX: number,
 *   cx: number,
 *   topY: number,
 *   cond?: string,
 *   more?: RouteMore | null,
 *   tail: { type: string, to: string, asArc?: boolean },
 *   boxes: RouteBox[],
 * }} RouteHang
 * @typedef {{
 *   id: string,
 *   kind: string,
 *   outcome: string,
 *   x: number,
 *   y: number,
 *   label: string,
 *   detail?: string,
 *   actor?: string,
 *   labelBox: RouteRect,
 * }} RouteStation
 * @typedef {{
 *   kind: string,
 *   cond?: string,
 *   start: string,
 *   fromX: number,
 *   fromY?: number,
 *   out: number,
 *   into: number,
 *   depth: number,
 *   toX: number,
 * }} RouteArc
 * @typedef {{ x: number, w: number, label: string }} RouteBand
 * @typedef {{ x: number, y: number, w: number, h: number, text: string, sub: string }} RouteEmpty
 * @typedef {{ x: number, y: number, w: number, h: number, titleAt: [number, number], title: string }} RouteFrame
 * @typedef {{ x: number, y: number, w: number, main: string, sub?: string, tone?: string }} RouteText
 * @typedef {{
 *   width: number,
 *   height: number,
 *   top: number,
 *   bandBottom: number,
 *   lineY: number,
 *   lineFrom: number,
 *   lineTo: number,
 *   bands: RouteBand[],
 *   stations: RouteStation[],
 *   hangs: RouteHang[],
 *   arcs: RouteArc[],
 *   showLabels?: boolean,
 *   showStates?: boolean,
 *   empties: RouteEmpty[],
 *   frames: RouteFrame[],
 *   texts: RouteText[],
 * }} RouteLayerNodeData
 * @type {(props: { id?: string, data: RouteLayerNodeData }) => import('react').ReactNode}
 */
const RouteLayerNode = memo(function RouteLayerNode({ data }) {
  const { theme } = useTheme()
  const f = theme.flow
  const LINE = f.link.main.stroke
  const RED = f.outcome.negative.stroke
  const GREY = f.link.plain.stroke
  const { width, height, top, bandBottom, bands, lineY, lineFrom, lineTo, stations, hangs, arcs, showLabels = true, showStates = false } = data
  // A node's paint: by its outcome, or with the States switch by its state (palette.js); `normal` keeps the outcome's
  const paintOf = (kind, o) => {
    const st = showStates ? stateOf(kind, o) : 'normal'
    return st === 'normal' ? f.outcome[showStates ? 'neutral' : o] ?? f.outcome.neutral : statePaint(st, theme)
  }
  const isPlain = (kind, o) => (showStates ? stateOf(kind, o) === 'normal' : o === 'neutral')
  const colours = [...new Set([RED, GREY, LINE])]
  return (
    <div className="antu-rt-layer" style={{ width, height }}>
      <LineLayerNode data={{ ...data, links: [], pills: [], blocks: [], showLabels }} />
      <svg width={width} height={height} className="antu-rt-svg" aria-hidden="true">
        <defs>
          {colours.map((c) => (
            <marker key={c} id={arrowId(c)} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M 1.5 2 L 8.5 5 L 1.5 8" fill="none" stroke={c} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          ))}
        </defs>
        {bands.map((b, i) => (
          <rect key={`b${i}`} x={b.x} y={top} width={b.w} height={bandBottom - top} rx={theme.radius.group} fill={f.stage.fill} stroke={f.stage.stroke} />
        ))}
        <line x1={lineFrom} x2={lineTo} y1={lineY} y2={lineY} stroke={LINE} strokeWidth={5} strokeLinecap="round" />
        {hangs.map((h, i) => {
          const first = h.boxes[0]
          const startX = h.fromX
          const startY = lineY + 16
          const parts = []
          if (first) {
            parts.push(<path key="in" d={poly([[startX, startY], [startX, lineY + 38], [h.cx, lineY + 38], [h.cx, first.y - 2]])} fill="none" stroke={RED} strokeWidth={2} markerEnd={`url(#${arrowId(RED)})`} />)
          }
          h.boxes.forEach((b, j) => {
            const bp = paintOf(b.kind, b.outcome)
            const c = bp.stroke
            if (j > 0) {
              const p = h.boxes[j - 1]
              parts.push(<path key={`a${j}`} d={`M ${h.cx} ${p.y + p.h} L ${h.cx} ${b.y - 2}`} fill="none" stroke={GREY} strokeWidth={1.6} markerEnd={`url(#${arrowId(GREY)})`} />)
            }
            parts.push(<rect key={`r${j}`} x={b.x} y={b.y} width={b.w} height={b.h} rx={b.kind === 'end' ? Math.min(b.h / 2, 22) : 8} fill={b.kind === 'end' || (showStates && !isPlain(b.kind, b.outcome)) ? bp.fill : theme.color.bg} stroke={isPlain(b.kind, b.outcome) && b.kind !== 'end' ? theme.color.ink4 : c} strokeWidth={1.6} strokeDasharray={b.kind === 'end' || showStates ? bp.dash : undefined} />)
          })
          if (h.more) {
            const last = /** @type {RouteBox} */ (h.boxes.at(-1))
            parts.push(<path key="m" d={`M ${h.cx} ${last.y + last.h} L ${h.cx} ${h.more.y - 2}`} fill="none" stroke={GREY} strokeWidth={1.6} strokeDasharray="3 3" />)
            parts.push(<rect key="mr" x={h.more.x} y={h.more.y} width={h.more.w} height={h.more.h} rx={theme.radius.group} fill={f.stage.fill} stroke={theme.color.ink4} strokeDasharray="4 3" />)
          }
          if (h.tail.type === 'return' && h.boxes.length && !h.tail.asArc) {
            const last = /** @type {RouteBox} */ (h.boxes.at(-1))
            const to = /** @type {RouteStation} */ (stations.find((s) => s.id === h.tail.to))
            const sx = last.x + last.w
            const sy = last.y + last.h / 2
            // Straight up into the station when nothing is in the way: right, then up beside the station's own
            // line (7 px off it), one turn. Round the station's branches (or past a box) only when it must
            const side = to.x >= sx + 17 ? to.x - 7 : null
            const blocked = (x) => hangs.some((g) => g.boxes.some((b) => b.x - 2 < x && x < b.x + b.w + 2 && b.y < sy && b.y + b.h > lineY + 14 && b !== last))
            const direct = side !== null && !hangs.some((g) => g.from === to.id) && !blocked(side)
            const rx = Math.max(sx + 22, to.x + 34)
            parts.push(<path key="ret" d={poly(direct ? [[sx, sy], [side, sy], [side, lineY + 14]] : [[sx, sy], [rx, sy], [rx, lineY + 38], [to.x, lineY + 38], [to.x, lineY + 14]])} fill="none" stroke={RED} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" markerEnd={`url(#${arrowId(RED)})`} />)
          }
          return <g key={`h${i}`}>{parts}</g>
        })}
        {arcs.map((a, i) => {
          const colour = a.kind === 'jump' ? GREY : RED
          // Down out of the station (or out of the last box), round the hanging branches, under them, and up into the target
          const d = poly(
            a.start === 'box'
              ? [[a.fromX, a.fromY], [a.out, a.fromY], [a.out, a.depth], [a.into, a.depth], [a.into, lineY + 38], [a.toX, lineY + 38], [a.toX, lineY + 14]]
              : [[a.fromX, lineY + 16], [a.fromX, lineY + 38], [a.out, lineY + 38], [a.out, a.depth], [a.into, a.depth], [a.into, lineY + 38], [a.toX, lineY + 38], [a.toX, lineY + 14]],
          )
          return <path key={`c${i}`} d={d} fill="none" stroke={colour} strokeWidth={2} strokeDasharray={a.kind === 'jump' ? undefined : '6 4'} strokeLinejoin="round" markerEnd={`url(#${arrowId(colour)})`} />
        })}
        {stations.map((s) => {
          const c = paintOf(s.kind, s.outcome).stroke
          if (s.kind === 'decision') return <path key={s.id} d={`M ${s.x} ${s.y - 17} L ${s.x + 17} ${s.y} L ${s.x} ${s.y + 17} L ${s.x - 17} ${s.y} Z`} fill={f.outcome.neutral.fill} stroke={LINE} strokeWidth={2.6} />
          if (s.kind === 'start') return <circle key={s.id} cx={s.x} cy={s.y} r={11} fill={LINE} stroke={theme.color.bg} strokeWidth={3} />
          if (s.kind === 'end') return <rect key={s.id} x={s.x - 11} y={s.y - 11} width={22} height={22} rx={4} fill={isPlain(s.kind, s.outcome) ? theme.color.ink : c} stroke={theme.color.bg} strokeWidth={3} />
          if (s.kind === 'document') return <rect key={s.id} x={s.x - 8} y={s.y - 10} width={16} height={20} rx={3} fill={theme.color.bg} stroke={c} strokeWidth={3} />
          return <circle key={s.id} cx={s.x} cy={s.y} r={9} fill={theme.color.bg} stroke={c} strokeWidth={3} strokeDasharray={s.kind === 'note' ? '3 3' : undefined} />
        })}
      </svg>
      {stations.map((s) => (
        <div key={`l${s.id}`} className={`antu-rt-label${s.kind === 'decision' ? ' is-decision' : ''}`} data-id={s.id} title={s.detail || undefined} style={{ left: s.labelBox.x, top: s.labelBox.y, width: s.labelBox.w, height: s.labelBox.h }}>
          {s.actor && <div className="antu-rt-actor">{s.actor}</div>}
          <div>{s.label}</div>
        </div>
      ))}
      {bands.map((b, i) => (
        <div key={`bt${i}`} className="antu-rt-band" style={{ left: b.x, top: top + 6, width: b.w }}>
          {b.label}
        </div>
      ))}
      {hangs.flatMap((h, i) => [
        ...h.boxes.map((b) => (
          <div key={`hb${i}${b.id}`} className={`antu-rt-box${b.kind === 'end' ? ' is-end' : ''}`} data-id={b.id} title={b.detail || undefined} style={{ left: b.x, top: b.y, width: b.w, height: b.h, color: b.kind === 'end' ? paintOf(b.kind, b.outcome).stroke : undefined }}>
            <span>{b.label}</span>
          </div>
        )),
        ...(h.more ? [<div key={`hm${i}`} className="antu-rt-more" style={{ left: h.more.x, top: h.more.y, width: h.more.w, height: h.more.h }}>{h.more.text}</div>] : []),
        ...(showLabels && h.cond ? [<span key={`hc${i}`} className="antu-rt-cond is-hang" style={{ left: h.cx, top: h.topY - 22 }}>{h.cond}</span>] : []),
      ])}
      {showLabels &&
        arcs
          .filter((a) => a.cond)
          .map((a, i) => (
            <span key={`ac${i}`} className={`antu-rt-cond${a.kind === 'loop' ? ' is-loop' : ''}`} style={{ left: (a.out + a.into) / 2, top: a.depth }}>
              {a.cond}
            </span>
          ))}
    </div>
  )
})

export default RouteLayerNode
