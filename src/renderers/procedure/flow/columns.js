// @ts-check
// ============================================================
//  src/renderers/procedure/flow/columns.js — shared frame-to-real & stage-title box helpers
//
//  Used by procedure/flow (Mainline-first), relationship/graph, and justification/tree.
//  The legacy ELK column layouter was removed when Mainline-first became the sole engine (issue 190).
// ============================================================

import { textEm } from '../../fact/cardGeometry.js'
import { STAGE_PAD, STAGE_TITLE_FONT } from './metrics.js'

/** The box of a stage title, in the frame: where a link must not run */
export const titleBoxOf = (box, label, vertical) => {
  const w = Math.min(box.w - STAGE_PAD * 2, textEm(label) * STAGE_TITLE_FONT + 4)
  return vertical
    ? { x: box.x + STAGE_PAD - 2, y: box.y + 7, w, h: 18 }
    : { x: box.x + 7, y: box.y + STAGE_PAD - 2, w: 18, h: w }
}

/** Flush top-left Scheme C bookmark bounding box for mainline stage bands. */
export const bookmarkBoxOf = (box, label) => {
  const w = Math.min(box.w - 8, Math.ceil(textEm(label) * 12) + 34)
  return { x: box.x, y: box.y + 1, w, h: 22 }
}

/** Turn the frame's geometry into the real one (a transpose when the picture runs left to right) */
export function toReal(frame, vertical) {
  const T = vertical ? (pt) => pt : ([x, y]) => [y, x]
  const R = vertical ? (r) => r : (r) => ({ ...r, x: r.y, y: r.x, w: r.h, h: r.w })
  const placed = new Map([...frame.placed].map(([id, r]) => [id, R(r)]))
  const stageBoxes = frame.boxes.map((b) => R(b))
  const connections = frame.connections.map((c) => ({
    ...c,
    points: c.points.map(T),
    labelAt: c.labelAt ? (vertical ? c.labelAt : { x: c.labelAt.y, y: c.labelAt.x }) : null,
    labelSize: c.labelSize ? (vertical ? c.labelSize : { width: c.labelSize.height, height: c.labelSize.width }) : null,
  }))
  const size = vertical ? { width: frame.width, height: frame.height } : { width: frame.height, height: frame.width }
  return { placed, stageBoxes, connections, size }
}
