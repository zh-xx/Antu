// @ts-check
// ============================================================
//  src/renderers/procedure/flow/trace.js — upstream/downstream trace & guided walkthrough (issue 350)
//
//  Pure graph helpers, no React, no DOM. Given the laid-out procedure connections and spine:
//    - `traceFlowNode(connections, focusId)` finds every ancestor (upstream) and descendant
//      (downstream) reachable from `focusId`, plus the exact edges along those paths.
//    - `walkthroughOrder(nodes, spine)` builds a deterministic reading order: mainline spine
//      first, then remaining flow steps in layer/position order (notes excluded).
// ============================================================

/**
 * @typedef {{ id: string, from: string, to: string, kind: string }} TraceConnection
 * @typedef {{ id: string, position?: { x: number, y: number }, data?: { layer?: number, node?: { kind?: string } } }} TraceFlowNode
 */

/**
 * Compute upstream ancestors, downstream descendants, and traversed edges for `focusId`.
 * Forward edges (`kind !== 'back'`) are walked upstream and downstream; back-edges (`kind === 'back'`)
 * are included when they start at `focusId` or connect two nodes already in the traced subgraph
 * so return loops read naturally without dragging the entire graph into a cycle.
 *
 * @param {TraceConnection[]} connections
 * @param {string | null | undefined} focusId
 * @returns {{
 *   focusId: string,
 *   nodes: Set<string>,
 *   upstreamNodes: Set<string>,
 *   downstreamNodes: Set<string>,
 *   edges: Set<string>,
 * } | null}
 */
export function traceFlowNode(connections, focusId) {
  if (!focusId || !Array.isArray(connections)) return null

  /** @type {Map<string, TraceConnection[]>} */
  const outForward = new Map()
  /** @type {Map<string, TraceConnection[]>} */
  const inForward = new Map()
  /** @type {TraceConnection[]} */
  const backEdges = []

  for (const c of connections) {
    if (!c || !c.from || !c.to) continue
    if (c.kind === 'back') {
      backEdges.push(c)
      continue
    }
    let outs = outForward.get(c.from)
    if (!outs) {
      outs = []
      outForward.set(c.from, outs)
    }
    outs.push(c)
    let ins = inForward.get(c.to)
    if (!ins) {
      ins = []
      inForward.set(c.to, ins)
    }
    ins.push(c)
  }

  /** @type {Set<string>} */
  const upstreamNodes = new Set()
  /** @type {Set<string>} */
  const downstreamNodes = new Set()
  /** @type {Set<string>} */
  const edges = new Set()

  // BFS upstream (ancestors leading into focusId)
  const upQueue = [focusId]
  const upSeen = new Set([focusId])
  while (upQueue.length) {
    const cur = /** @type {string} */ (upQueue.shift())
    for (const c of inForward.get(cur) ?? []) {
      edges.add(c.id)
      if (!upSeen.has(c.from)) {
        upSeen.add(c.from)
        upstreamNodes.add(c.from)
        upQueue.push(c.from)
      }
    }
  }

  // BFS downstream (descendants reachable from focusId)
  const downQueue = [focusId]
  const downSeen = new Set([focusId])
  while (downQueue.length) {
    const cur = /** @type {string} */ (downQueue.shift())
    for (const c of outForward.get(cur) ?? []) {
      edges.add(c.id)
      if (!downSeen.has(c.to)) {
        downSeen.add(c.to)
        downstreamNodes.add(c.to)
        downQueue.push(c.to)
      }
    }
  }

  /** @type {Set<string>} */
  const nodes = new Set([focusId, ...upstreamNodes, ...downstreamNodes])

  // Include back-edges that touch focusId directly or loop within the traced subgraph
  for (const c of backEdges) {
    if (c.from === focusId || c.to === focusId || (nodes.has(c.from) && nodes.has(c.to))) {
      edges.add(c.id)
      nodes.add(c.from)
      nodes.add(c.to)
    }
  }

  return { focusId, nodes, upstreamNodes, downstreamNodes, edges }
}

/**
 * Deterministic reading sequence for guided walkthrough:
 * 1. Mainline spine nodes in flow order (excluding notes).
 * 2. Remaining non-note flow nodes sorted by layer, then top-to-bottom / left-to-right position.
 *
 * @param {TraceFlowNode[]} layoutNodes
 * @param {string[]} [spine]
 * @returns {string[]}
 */
export function walkthroughOrder(layoutNodes, spine = []) {
  if (!Array.isArray(layoutNodes) || !layoutNodes.length) return []
  const playable = layoutNodes.filter((n) => n?.id && n.data?.node?.kind !== 'note')
  const byId = new Map(playable.map((n) => [n.id, n]))
  /** @type {string[]} */
  const order = []
  const seen = new Set()

  for (const id of spine ?? []) {
    if (byId.has(id) && !seen.has(id)) {
      seen.add(id)
      order.push(id)
    }
  }

  const rest = playable
    .filter((n) => !seen.has(n.id))
    .sort((a, b) => {
      const la = a.data?.layer ?? 0
      const lb = b.data?.layer ?? 0
      if (la !== lb) return la - lb
      const ya = a.position?.y ?? 0
      const yb = b.position?.y ?? 0
      if (Math.abs(ya - yb) > 4) return ya - yb
      return (a.position?.x ?? 0) - (b.position?.x ?? 0)
    })

  for (const n of rest) order.push(n.id)
  return order
}
