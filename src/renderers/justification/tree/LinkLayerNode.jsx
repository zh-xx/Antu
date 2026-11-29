// @ts-check
// ============================================================
//  src/renderers/justification/tree/LinkLayerNode.jsx — the link layer (a decoration node)
//
//  Every link of the tree is drawn here, in one SVG, from the geometry layout.js already computed
//  (`points` / `d` / `dCurve` / `labelAt`). This file computes no geometry of its own.
//
//  While a node is looked at (`litLines`), the links of its chain stay and the rest fade. Stance is paint
//  only (palette.js): support is the plain line, opposition red and dashed, a norm's basis violet and
//  dotted, so switching nothing ever moves a line and the exported picture shows what the screen shows.
//
//  The layer sits before the nodes, so a node always covers a line that runs behind it. It takes no
//  mouse events. Paint goes on as attributes.
// ============================================================

import { memo, useMemo } from 'react'
import { stancePaint, DIM_OPACITY } from './palette.js'
import { useTheme } from '../../../theme/ThemeContext.jsx'

/**
 * @typedef {{
 *   id: string,
 *   from: string,
 *   to: string,
 *   fromNode: string,
 *   toNode: string,
 *   stance: string,
 *   label?: string | null,
 *   points: number[][],
 *   d: string,
 *   dCurve?: string,
 *   labelAt: { x: number, y: number },
 *   labelSize: { width: number, height: number },
 * }} JustificationLink
 * @typedef {{
 *   connections: JustificationLink[],
 *   width: number,
 *   height: number,
 *   showLabels: boolean,
 *   curved: boolean,
 *   litLines?: Set<string> | null,
 * }} LinkLayerNodeData
 * @type {(props: { id?: string, data: LinkLayerNodeData }) => import('react').ReactNode}
 */
const LinkLayerNode = memo(function LinkLayerNode({ data }) {
  const { theme } = useTheme()
  const { connections, width, height, showLabels, curved, litLines = null } = data
  const stancesDrawn = useMemo(() => [...new Set(connections.map((c) => c.stance))], [connections])
  const opacityOf = (c) => (litLines === null || litLines.has(c.id) ? 1 : DIM_OPACITY)

  return (
    <div className="antu-jlinks">
      <svg className="antu-jlinks-svg" width={width} height={height} aria-hidden="true">
        <defs>
          {stancesDrawn.map((s) => (
            <marker
              key={s}
              id={`antu-jarrow-${s}`}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="8"
              markerHeight="8"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path
                d="M 1.5 2 L 8.5 5 L 1.5 8"
                fill="none"
                stroke={stancePaint(s, theme).stroke}
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          ))}
        </defs>

        {connections.map((c) => {
          const p = stancePaint(c.stance, theme)
          return (
            <g key={c.id} className={`antu-jlink s-${c.stance}`} opacity={opacityOf(c)}>
              <path
                d={curved ? c.dCurve : c.d}
                fill="none"
                stroke={p.stroke}
                strokeWidth={p.width}
                strokeDasharray={p.dash}
                markerEnd={`url(#antu-jarrow-${c.stance})`}
              />
            </g>
          )
        })}
      </svg>

      {showLabels &&
        connections
          .filter((c) => c.label && c.labelAt)
          .map((c) => (
            <span
              key={c.id}
              className={`antu-rlabel antu-jlabel s-${c.stance}`}
              style={{ left: c.labelAt.x, top: c.labelAt.y, width: c.labelSize.width, height: c.labelSize.height, opacity: opacityOf(c) }}
            >
              {c.label}
            </span>
          ))}
    </div>
  )
})

export default LinkLayerNode
