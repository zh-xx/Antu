import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { traceFlowNode, walkthroughOrder } from '../src/renderers/procedure/flow/trace.js'
import { layoutProcedureAsync } from '../src/renderers/procedure/flow/layoutAsync.js'

test('traceFlowNode: traces upstream ancestors and downstream descendants without pulling in unrelated sibling branches', () => {
  const connections = [
    { id: 'e1', from: 'start', to: 'decide', kind: 'main' },
    { id: 'e2', from: 'decide', to: 'ok_step', kind: 'main' },
    { id: 'e3', from: 'ok_step', to: 'ok_end', kind: 'main' },
    { id: 'e4', from: 'decide', to: 'err_step', kind: 'branch' },
    { id: 'e5', from: 'err_step', to: 'err_end', kind: 'branch' },
  ]

  const t = traceFlowNode(connections, 'ok_step')
  assert.ok(t)
  assert.deepEqual([...t.upstreamNodes].sort(), ['decide', 'start'])
  assert.deepEqual([...t.downstreamNodes].sort(), ['ok_end'])
  assert.deepEqual([...t.nodes].sort(), ['decide', 'ok_end', 'ok_step', 'start'])
  assert.deepEqual([...t.edges].sort(), ['e1', 'e2', 'e3'])
  assert.equal(t.nodes.has('err_step'), false)
  assert.equal(t.nodes.has('err_end'), false)
  assert.equal(t.edges.has('e4'), false)
  assert.equal(t.edges.has('e5'), false)
})

test('traceFlowNode: includes back-edges touching focus or inside traced subgraph without infinite cycle traversal', () => {
  const connections = [
    { id: 'e1', from: 'start', to: 'pay', kind: 'main' },
    { id: 'e2', from: 'start', to: 'dispute', kind: 'branch' },
    { id: 'e3', from: 'dispute', to: 'negotiate', kind: 'branch' },
    { id: 'e4', from: 'negotiate', to: 'pay', kind: 'back' },
    { id: 'e5', from: 'negotiate', to: 'terminate', kind: 'branch' },
  ]

  const t = traceFlowNode(connections, 'negotiate')
  assert.ok(t)
  assert.ok(t.edges.has('e4'), 'back edge from negotiate to pay is traced')
  assert.ok(t.nodes.has('pay'), 'target of back edge from focus is included')
  assert.ok(t.nodes.has('terminate'), 'downstream branch from negotiate is included')
  assert.ok(t.nodes.has('start') && t.nodes.has('dispute'), 'upstream ancestors are included')
})

test('traceFlowNode: returns null for empty or null focusId', () => {
  assert.equal(traceFlowNode([], null), null)
  assert.equal(traceFlowNode([], ''), null)
})

test('walkthroughOrder: puts mainline spine first, excludes notes, and orders remaining nodes by layer and position', () => {
  const nodes = [
    { id: 'n_note', position: { x: 400, y: 0 }, data: { layer: 0, node: { kind: 'note' } } },
    { id: 'b2', position: { x: 200, y: 200 }, data: { layer: 3, node: { kind: 'end' } } },
    { id: 's1', position: { x: 0, y: 0 }, data: { layer: 0, node: { kind: 'start' } } },
    { id: 'b1', position: { x: 200, y: 100 }, data: { layer: 2, node: { kind: 'step' } } },
    { id: 's2', position: { x: 0, y: 100 }, data: { layer: 1, node: { kind: 'step' } } },
    { id: 's3', position: { x: 0, y: 200 }, data: { layer: 2, node: { kind: 'end' } } },
  ]
  assert.deepEqual(walkthroughOrder(nodes, ['s1', 's2', 's3']), ['s1', 's2', 's3', 'b1', 'b2'])
})

test('purchase-contract example: walkthrough covers every non-note node and trace succeeds on every step', async () => {
  const spec = JSON.parse(readFileSync(new URL('../examples/procedure/02-purchase-contract.zh-CN.json', import.meta.url), 'utf8'))
  const layout = await layoutProcedureAsync(spec, { detail: false, stages: true, rules: false }, 'vertical')
  const order = walkthroughOrder(layout.nodes, layout.spine)
  assert.equal(order.length, layout.nodes.filter((n) => n.data?.node?.kind !== 'note').length)
  assert.ok(order.length >= 10)
  for (const id of order) {
    const tr = traceFlowNode(layout.connections, id)
    assert.ok(tr && tr.nodes.has(id) && tr.nodes.size >= 2, `trace for ${id} includes connected nodes`)
  }
})
