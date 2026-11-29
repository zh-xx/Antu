// @ts-check
// ============================================================
//  src/renderers/relationship/graph/ConnectionLayerNode.jsx — the link layer (a decoration node)
//
//  Every relation of the graph is drawn here, in one SVG, from the geometry layout.js already
//  computed (`points` / `d` / `dCurve` where the layout has a curved drawing of the line / `labelAt`). This file computes no geometry of its own,
//  apart from the tie of a guarantee to the claim it secures (secures.js).
//
//  Hiding a kind of relation is done here, by not drawing it: the layout is never asked again, so
//  nothing moves when the reader switches a kind off, and the exported picture shows what the
//  screen shows. While an entity is looked at (`litEntity`), the relations that touch it stay and
//  the rest fade.
//
//  The layer sits before the entities, so an entity always covers a line that runs behind it. It
//  takes no mouse events. Paint goes on as attributes (palette.js).
// ============================================================

import { memo, useMemo } from 'react'
import { relationPaint, DIM_OPACITY } from './palette.js'
import { useTheme } from '../../../theme/ThemeContext.jsx'
import { securesTies, lookedAt } from './secures.js'

/**
 * @typedef {{
 *   id: string,
 *   relationId: string,
 *   from: string,
 *   to: string,
 *   kind: string,
 *   directed: boolean,
 *   secures?: string | null,
 *   claimId?: string,
 *   label?: string,
 *   points: number[][],
 *   d: string,
 *   dCurve?: string,
 *   faint?: boolean,
 *   labelAt: { x: number, y: number },
 *   labelSize: { width: number, height: number },
 * }} RelationConnection
 * @typedef {{
 *   connections: RelationConnection[],
 *   width: number,
 *   height: number,
 *   hiddenKinds?: string[],
 *   showLabels: boolean,
 *   curved: boolean,
 *   litEntity?: string | null,
 * }} ConnectionLayerNodeData
 * @type {(props: { id?: string, data: ConnectionLayerNodeData }) => import('react').ReactNode}
 */
const ConnectionLayerNode = memo(function ConnectionLayerNode({ data }) {
  const { connections, width, height, hiddenKinds = [], showLabels, curved, litEntity = null } = data
  const { theme } = useTheme()

  const visible = useMemo(() => connections.filter((c) => !hiddenKinds.includes(c.kind)), [connections, hiddenKinds])
  const kindsDrawn = useMemo(() => [...new Set(visible.filter((c) => c.directed).map((c) => c.kind))], [visible])
  // A tie joins a guarantee to the claim it secures. Drawn for every guarantee, the ties made a busy
  // picture busier and some ran a long way; so it shows while one of the guarantee's two parties is
  // looked at, which is when the reader asks "what is this guarantee for". Both lines must be on show.
  const ties = useMemo(() => {
    if (litEntity === null) return []
    const ids = new Set(visible.map((c) => c.id))
    const mine = new Set(connections.filter((c) => c.from === litEntity || c.to === litEntity).map((c) => c.id))
    return securesTies(connections, Infinity).filter((t) => mine.has(t.id) && ids.has(t.id) && ids.has(t.claimId))
  }, [connections, visible, litEntity])

  // Looking at an entity: its relations stay, and so do the claims its guarantees secure; the rest fade
  const shown = useMemo(() => (litEntity === null ? null : lookedAt(connections, litEntity).lines), [connections, litEntity])
  // A faint relation (the focus view's, between parties other than the centre) is drawn lighter and thinner
  const opacityOf = (c) => (shown === null || shown.has(c.relationId) ? 1 : DIM_OPACITY) * (c.faint ? 0.6 : 1)

  return (
    <div className="antu-rlinks">
      <svg className="antu-rlinks-svg" width={width} height={height} aria-hidden="true">
        <defs>
          {kindsDrawn.map((k) => (
            <marker
              key={k}
              id={`antu-rarrow-${k}`}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="9"
              markerHeight="9"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path
                d="M 1.5 2 L 8.5 5 L 1.5 8"
                fill="none"
                stroke={relationPaint(k, theme).stroke}
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          ))}
        </defs>

        {visible.map((c) => {
          const p = relationPaint(c.kind, theme)
          const d = curved && c.dCurve ? c.dCurve : c.d
          const marker = c.directed ? `url(#antu-rarrow-${c.kind})` : undefined
          return (
            <g key={c.id} className={`antu-rlink k-${c.kind}`} opacity={opacityOf(c)}>
              <path d={d} fill="none" stroke={p.stroke} strokeWidth={c.faint ? Math.max(1, p.width * 0.75) : p.width} strokeDasharray={p.dash} markerEnd={marker} />
              {/* A double line: a pale one down the middle of a wide one */}
              {p.double && <path d={d} fill="none" stroke={theme.color.bg} strokeWidth={p.width - 2.4} />}
            </g>
          )
        })}

        {ties.map((t) => (
          <g key={`tie:${t.id}`} className="antu-rtie">
            <line x1={t.from[0]} y1={t.from[1]} x2={t.to[0]} y2={t.to[1]} stroke={relationPaint('guarantee', theme).stroke} strokeWidth={1.2} strokeDasharray="2 3" />
            <circle cx={t.to[0]} cy={t.to[1]} r={3.2} fill={relationPaint('guarantee', theme).stroke} />
          </g>
        ))}
      </svg>

      {showLabels &&
        visible.map((c) => (
          <span
            key={c.id}
            className={`antu-rlabel k-${c.kind}`}
            style={{ left: c.labelAt.x, top: c.labelAt.y, width: c.labelSize.width, height: c.labelSize.height, opacity: opacityOf(c) }}
          >
            {c.label}
          </span>
        ))}
    </div>
  )
})

export default ConnectionLayerNode
