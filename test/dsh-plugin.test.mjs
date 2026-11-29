// ============================================================
//  test/dsh-plugin.test.mjs — @zh-xx/antu-dsh Host helpers, manifest, build
// ============================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  readExample,
  readGuide,
  resolveOutPath,
  listExamples,
  runLayout,
  runRender,
  renderPresentation,
  runValidate,
  sessionCwd,
  slugify,
} from '../tools/dsh/src/tools.mjs'
import {
  THEMES,
  ANTU_DIAGRAMS_KIND,
  argsRawOf,
  knownKinds,
  mountOptions,
  parseArgsRaw,
  pickOpening,
  renderFailure,
  resultPath,
  statusOf,
  titleOf,
} from '../tools/dsh/src/card-model.mjs'
import {
  assertEmbedExports,
  beginLoadEmbed,
  resolveRequireAsync,
} from '../tools/dsh/src/require-async.mjs'
import { ANTU_NS, en, zh } from '../tools/dsh/src/locale.mjs'
import { SKILL } from '../tools/dsh/src/skill.mjs'
import { validate, layout } from '../tools/api/validate.mjs'
import { renderHtml } from '../tools/api/html.mjs'
import '../src/renderers/index.js'

/** Shape of DSH ≥ 0.2 ModuleLoader factory require (has .async). */
function makeRequireV02(loader) {
  const requireFn = () => {
    throw new Error('sync require unused in this test')
  }
  requireFn.async = async (spec) => loader(spec)
  return requireFn
}

/** Shape of DSH 0.1.x factory require (no .async). */
function makeRequireV01() {
  return () => {
    throw new Error('sync require unused in this test')
  }
}

const root = JSON.parse(readFileSync('package.json', 'utf8'))
const pkgDir = 'tools/dsh/package'

const MINI = JSON.parse(readFileSync('examples/agent/procedure/1-minimal.en.json', 'utf8'))

test('slugify and resolveOutPath stay under the session cwd', () => {
  assert.equal(slugify('Hello / 世界'), 'Hello-世界')
  // A real folder under tmpdir(): on macOS that is behind a symlink (`/var` → `/private/var`).
  const sessBase = mkdtempSync(join(tmpdir(), 'antu-dsh-sess-'))
  try {
    const sess = realpathSync(sessBase)
    assert.equal(resolveOutPath(undefined, 'Hello', sessBase), join(sess, 'Hello.html'))
    assert.equal(resolveOutPath('out/a.html', 'x', sessBase), join(sess, 'out/a.html'))
    assert.throws(() => resolveOutPath('rel.html', 'x', undefined), /session workspace/)
    assert.throws(() => resolveOutPath('/abs/x.html', 'x', sessBase), /must stay under/)
    assert.throws(() => resolveOutPath('../../.bashrc', 'x', sessBase), /must stay under/)
    assert.throws(() => resolveOutPath('..', 'x', sessBase), /must stay under/)
    // A workspace folder that does not exist yet still resolves through the symlinked parent.
    const later = join(sessBase, 'not-yet')
    assert.equal(resolveOutPath('a.html', 'x', later), join(sess, 'not-yet', 'a.html'))
  } finally {
    rmSync(sessBase, { recursive: true, force: true })
  }

  const base = mkdtempSync(join(tmpdir(), 'antu-dsh-symlink-'))
  try {
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    mkdirSync(ws)
    mkdirSync(outside)
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    // Existing symlink to an outside file
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'evil.html'))
    assert.throws(() => resolveOutPath('evil.html', 'x', ws), /must stay under/)
    // Dangling symlink to a not-yet-existing outside file
    symlinkSync(join(outside, 'new.html'), join(ws, 'dangling.html'))
    assert.throws(() => resolveOutPath('dangling.html', 'x', ws), /must stay under/)
    // Symlinked parent directory pointing outside
    symlinkSync(outside, join(ws, 'linkdir'))
    assert.throws(() => resolveOutPath('linkdir/via.html', 'x', ws), /must stay under/)
    // A link loop is refused, not a stack overflow
    symlinkSync(join(ws, 'loop-b.html'), join(ws, 'loop-a.html'))
    symlinkSync(join(ws, 'loop-a.html'), join(ws, 'loop-b.html'))
    symlinkSync(join(ws, 'self.html'), join(ws, 'self.html'))
    for (const name of ['loop-a.html', 'loop-b.html', 'self.html']) {
      assert.throws(() => resolveOutPath(name, 'x', ws), /too many levels of symbolic links/)
    }
    // Absolute outPath inside the (possibly non-realpath) cwd still accepted
    const absInside = join(ws, 'abs2.html')
    assert.equal(resolveOutPath(absInside, 'x', ws), absInside)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('sessionCwd reads exec.agent.session.header.cwd', () => {
  assert.equal(sessionCwd({ agent: { session: { header: { cwd: '/w' } } } }), '/w')
  assert.equal(sessionCwd({}), undefined)
})

test('readGuide / listExamples / readExample read the agent material by plain name only', () => {
  const root = process.cwd()

  const guide = readGuide(root, 'fact')
  assert.equal(guide.ok, true)
  assert.match(guide.text, /Mechanism notes for an agent/)

  const listed = listExamples(root, 'procedure')
  assert.equal(listed.ok, true)
  assert.ok(
    listed.examples.some((e) => e.file === '1-minimal.en.json' && typeof e.title === 'string' && e.title.length > 0),
  )
  const zh = listExamples(root, 'procedure', 'zh-CN')
  assert.equal(zh.ok, true)
  assert.ok(zh.examples.length > 0)
  assert.ok(zh.examples.every((e) => e.file.endsWith('.zh-CN.json')))
  assert.ok(zh.examples.some((e) => e.file === '1-minimal.zh-CN.json'))

  const one = readExample(root, 'procedure', '1-minimal.en.json')
  assert.equal(one.ok, true)
  assert.equal(JSON.parse(one.text).type, 'procedure')
  assert.equal(readExample(root, 'procedure', '1-minimal.zh-CN.json').ok, true)

  // Unknown types name what is available
  const noGuide = readGuide(root, 'nope')
  assert.equal(noGuide.ok, false)
  assert.match(noGuide.reason, /type "nope"/)
  assert.match(noGuide.reason, /Available: .*fact/)
  const noExamples = listExamples(root, 'nope')
  assert.equal(noExamples.ok, false)
  assert.match(noExamples.reason, /type "nope"/)
  assert.match(noExamples.reason, /Available: .*fact/)

  // Path-like input is refused everywhere: no `..`, no separator, only listed names
  for (const bad of ['../x', 'a/b', '..', '.', 'a\\b', '']) {
    assert.equal(readGuide(root, bad).ok, false, `readGuide(${JSON.stringify(bad)})`)
    assert.equal(listExamples(root, bad).ok, false, `listExamples(${JSON.stringify(bad)})`)
    assert.equal(readExample(root, 'procedure', bad).ok, false, `readExample(file=${JSON.stringify(bad)})`)
  }
  assert.equal(readExample(root, 'procedure', 'missing.json').ok, false)
  assert.equal(readExample(root, '../fact', '1-minimal.en.json').ok, false)
})

test('parseArgsRaw tolerates truncated JSON', () => {
  assert.deepEqual(parseArgsRaw('{"a":1}'), { a: 1 })
  assert.equal(parseArgsRaw('{"a":'), null)
  assert.equal(parseArgsRaw(''), null)
})

test('card model: where the call arguments, the written file and the status come from', () => {
  assert.equal(argsRawOf(null), null)
  assert.equal(argsRawOf({ phase: 'start', argsRaw: '{"spec":1}' }), '{"spec":1}')
  assert.equal(argsRawOf({ phase: 'preparing', argsRaw: '{' }), null)
  assert.equal(argsRawOf({ kind: 'result', call: { argsRaw: '{"a":1}' } }), '{"a":1}')

  assert.equal(resultPath({ kind: 'result', meta: { path: '/w/a.html' } }), '/w/a.html')
  assert.equal(
    resultPath({ kind: 'result', content: [{ type: 'text', text: 'Written: /w/b.html\nSize: 1 KB' }] }),
    '/w/b.html',
  )
  assert.equal(resultPath({ kind: 'result', isError: true, meta: { path: '/w/a.html' } }), null)
  assert.equal(resultPath({ phase: 'start' }), null)

  assert.equal(statusOf('preparing'), 'preparing')
  assert.equal(statusOf('start'), 'running')
  assert.equal(statusOf('end', { isError: true }), 'error')
  assert.equal(statusOf('end', { error: { code: 'interrupted' } }), 'stopped')
  assert.equal(statusOf('end', {}), 'ok')

  assert.equal(titleOf({ title: '  案情  ' }, 'Antu'), '案情')
  assert.equal(titleOf({ title: ' ' }, 'Antu'), 'Antu')
  assert.equal(titleOf(null, 'Antu (MCP)'), 'Antu (MCP)')
})

test('render presentation: lossless JSON on every path, the reason kept', () => {
  const ok = renderPresentation({ ok: true, path: '/w/a.html', bytes: 12, title: undefined })
  assert.deepEqual(ok, { ok: true, path: '/w/a.html', title: '', bytes: 12 })
  for (const value of [
    { ok: false, reason: 'antu_render outPath must stay under the session workspace (/w)' },
    { ok: false, errors: ['nodes (n-2): a decision needs at least 2'] },
    { ok: false },
    undefined,
  ]) {
    const meta = renderPresentation(value)
    assert.deepEqual(JSON.parse(JSON.stringify(meta)), meta)
    assert.equal(meta.ok, false)
    assert.ok(meta.reason)
  }
  // The card reads it back
  assert.equal(renderFailure({ kind: 'result', meta: renderPresentation({ ok: false, reason: 'EPERM: operation not permitted' }) }), 'EPERM: operation not permitted')
  assert.equal(
    renderFailure({ kind: 'result', meta: renderPresentation({ ok: false, errors: ['a', 'b'] }) }),
    'Validation failed: a (+1 more)',
  )
  assert.equal(renderFailure({ kind: 'result', meta: ok }), null)
  assert.equal(renderFailure({ phase: 'start' }), null)
})

test('card model: a diagram opens as asked only when the kind and theme exist', () => {
  const embed = { kindsOf: (type) => (type === 'fact' ? ['timeline', 'chronicle', 'scale'] : []) }
  const known = knownKinds(embed, { type: 'fact' })
  assert.deepEqual(known, ['timeline', 'chronicle', 'scale'])
  assert.deepEqual(knownKinds(embed, { type: 'nope' }), [])
  assert.deepEqual(knownKinds(embed, { type: 7 }), [])
  assert.deepEqual(knownKinds(null, { type: 'fact' }), [])
  assert.deepEqual(knownKinds({ kindsOf() { throw new Error('boom') } }, { type: 'fact' }), [])

  // Asked for and valid
  assert.deepEqual(pickOpening(known, 'scale', 'document'), { mountKind: 'scale', mountTheme: 'document', activeKind: 'scale' })
  // `dark` is a theme the card may mount with (the host's own mode), even though the Host tools do not offer it.
  assert.deepEqual(pickOpening(known, 'scale', 'dark'), { mountKind: 'scale', mountTheme: 'dark', activeKind: 'scale' })
  // Not valid: mount with the engine's default, highlight the type's first kind
  assert.deepEqual(pickOpening(known, 'bogus', 'neon'), { mountKind: null, mountTheme: null, activeKind: 'timeline' })
  assert.deepEqual(pickOpening([], undefined, undefined), { mountKind: null, mountTheme: null, activeKind: null })
  assert.deepEqual(THEMES, ['document', 'dark'])

  assert.deepEqual(mountOptions({ mountKind: 'scale', mountTheme: null }, { zoom: false }), { kind: 'scale', ui: { zoom: false } })
  assert.deepEqual(mountOptions({ mountKind: null, mountTheme: 'dark' }), { theme: 'dark' })
})

test('runValidate / runLayout / runRender against the real engine API', () => {
  const v = runValidate(MINI, { validate })
  assert.equal(v.ok, true)
  assert.ok(Array.isArray(v.errors))

  const bad = runValidate({ type: 'procedure' }, { validate })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length > 0)

  const lay = runLayout(MINI, { layout })
  assert.equal(lay.ok, true)
  assert.match(lay.text, /./)

  const dir = mkdtempSync(join(tmpdir(), 'antu-dsh-'))
  try {
    const r = runRender(MINI, { renderHtml, cwd: dir })
    assert.equal(r.ok, true)
    assert.ok(existsSync(r.path))
    assert.ok(r.bytes > 1000)
    assert.equal(r.title, MINI.title)
    assert.match(readFileSync(r.path, 'utf8'), /<!DOCTYPE html>/i)

    const fail = runRender({ type: 'procedure' }, { renderHtml, cwd: dir })
    assert.equal(fail.ok, false)
    assert.ok(fail.errors?.length)

    // Parent path that cannot be created as a directory → { ok: false }, not a throw.
    writeFileSync(join(dir, 'blocked'), 'x')
    const io = runRender(MINI, { renderHtml, cwd: dir, outPath: 'blocked/out.html' })
    assert.equal(io.ok, false)
    assert.match(io.reason || '', /./)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('memory skill is antu-diagram (not bare antu) and teaches Host wire names', () => {
  assert.equal(SKILL.name, 'antu-diagram')
  assert.match(SKILL.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  assert.equal(SKILL.source, 'runtime')
  assert.match(SKILL.content, /antu_validate/)
  assert.match(SKILL.content, /antu_layout/)
  assert.match(SKILL.content, /antu_render/)
  assert.doesNotMatch(SKILL.content, /npx antu-mcp/)
})

test('package manifest matches root version and DSH bundle shape', () => {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, '@zh-xx/antu-dsh')
  assert.equal(pkg.version, root.version)
  assert.equal(pkg.dependencies['@zh-xx/antu'], root.version)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-tool'))
  // The resource stack: resources provides the provider seat, sessions the addresses, api-remotes the history stream.
  for (const name of [
    '@deepseek-ai/dsh-client-resources',
    '@deepseek-ai/dsh-api-session-controller',
    '@deepseek-ai/dsh-api-remotes',
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-primitives',
    '@deepseek-ai/dsh-client-ui-theme',
  ]) {
    assert.ok(pkg.dsh.client.inject.includes(name), name)
  }
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './client.js')

  // Publishable (decided 2026-10-18): public, with the readme, the licence and the notices of what client.embed.js bundles
  assert.equal(pkg.private, undefined)
  assert.equal(pkg.publishConfig.access, 'public')
  assert.equal(pkg.license, root.license)
  for (const f of ['README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md']) assert.ok(pkg.files.includes(f), f)
  // A prerelease only satisfies a range naming a prerelease of the same x.y.z, so each 0.2.y-rc line is listed
  const dshRange = '^0.2.0-rc.2 || ^0.2.1-rc.0 || ^0.2.2-rc.0'
  for (const peer of ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-skill']) {
    assert.equal(pkg.peerDependencies[peer], dshRange, peer)
  }
  assert.equal(pkg.engines?.dsh, dshRange, 'engines.dsh must match peers for LexCab format 1 (#360)')
  assert.equal(pkg.repository?.directory, 'tools/dsh/package')

  const patch = readFileSync(join(pkgDir, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id:\s*antu-dsh/)
  assert.match(patch, /@zh-xx\/antu-dsh/)
})

/** npm package README (#367 B): English short page, absolute links, no stale install/restart story */
test('README.npm.md is the npm package README contract', () => {
  const npmReadme = readFileSync('tools/dsh/README.npm.md', 'utf8')
  assert.match(npmReadme, /@zh-xx\/antu-dsh/)
  assert.match(npmReadme, /dsh plugin --profile/)
  assert.match(npmReadme, /0\.2\.0-rc\.2/)
  assert.match(npmReadme, /antu_validate/)
  assert.match(npmReadme, /https:\/\/github\.com\/zh-xx\/Antu/)
  assert.doesNotMatch(npmReadme, /\]\(\.\.?\//)
  assert.doesNotMatch(npmReadme, /restart DSH|Restart DSH|重启/)
  assert.doesNotMatch(npmReadme, /Not published|MCP stopgap|Maintainer check|P2 acceptance/)
  // Distinct from the Chinese Discover landing page
  const landing = readFileSync('tools/dsh/README.md', 'utf8')
  assert.notEqual(npmReadme, landing)
  assert.match(landing, /案图/)
})

test('resolveRequireAsync accepts DSH 0.2 require.async and refuses 0.1-shaped require', async () => {
  const good = makeRequireV02(async (spec) => {
    assert.equal(spec, './client.embed.js')
    return { mount() {}, cardUi: { panOnScroll: false }, kindsOf: () => [] }
  })
  const load = resolveRequireAsync(good)
  const mod = assertEmbedExports(await load('./client.embed.js'))
  assert.equal(typeof mod.mount, 'function')

  assert.throws(() => resolveRequireAsync(makeRequireV01()), (err) => {
    assert.match(err.message, /≥ 0\.2\.0-rc\.2/)
    assert.match(err.message, /no require\.async/)
    assert.equal(err.code, 'ANTU_DSH_REQUIRE_ASYNC')
    return true
  })
  assert.throws(() => resolveRequireAsync(undefined), /no require\.async/)
  assert.throws(() => assertEmbedExports(null), /did not export mount/)
  assert.throws(() => assertEmbedExports({ mount() {} }), /missing cardUi/)
})

test('beginLoadEmbed never throws sync on 0.1-shaped require (card can catch)', async () => {
  const cache = { promise: null }
  let syncThrow = false
  let rejected
  try {
    rejected = beginLoadEmbed(makeRequireV01(), cache)
  } catch {
    syncThrow = true
  }
  assert.equal(syncThrow, false, 'must not throw synchronously — that crashes tool.call.toolview')
  await assert.rejects(rejected, (err) => {
    assert.equal(err.code, 'ANTU_DSH_REQUIRE_ASYNC')
    return true
  })
  // Memoized: same rejected promise
  assert.equal(beginLoadEmbed(makeRequireV01(), cache), rejected)

  const okCache = { promise: null }
  const ok = await beginLoadEmbed(
    makeRequireV02(async () => ({ mount() {}, cardUi: { panOnScroll: false }, kindsOf: () => ['swimlane'] })),
    okCache,
  )
  assert.equal(typeof ok.mount, 'function')
  assert.equal(await beginLoadEmbed(makeRequireV02(async () => ({})), okCache), ok)
})

test('build.mjs writes Host entry, Client entry, and ModuleLoader embed chunk', () => {
  const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, r.stderr || r.stdout)

  const host = readFileSync(join(pkgDir, 'index.js'), 'utf8')
  assert.match(host, /antu_validate/)
  assert.match(host, /antu_layout/)
  assert.match(host, /antu_render/)
  assert.match(host, /antu_schema/)
  assert.match(host, /antu_guide/)
  assert.match(host, /antu_examples/)
  assert.match(host, /defineTool/)
  assert.match(host, /antu-diagram/)
  assert.match(host, /@zh-xx\/antu\/validate/)
  assert.match(host, /@zh-xx\/antu\/html/)
  // The validate entry is a namespace import: a named `describe` import would fail to link against an
  // older installed @zh-xx/antu and take every tool down with it.
  assert.match(host, /import \* as antuValidate from '@zh-xx\/antu\/validate'/)
  assert.doesNotMatch(host, /import\s*\{[^}]*\bdescribe\b[^}]*\}\s*from\s*['"]@zh-xx\/antu\/validate['"]/)

  const client = readFileSync(join(pkgDir, 'client.js'), 'utf8')
  assert.match(client, /__ModuleLoader__/)
  assert.match(client, /tool\.call\.toolview/)
  assert.match(client, /antu_render/)
  assert.match(client, /mcp__antu__antu_render/)
  assert.match(client, /client\.embed\.js/)
  assert.match(client, /\.destroy\(/)
  assert.match(client, /cardUi/)
  assert.match(client, /Open full view/)
  // The moved words live only in the inlined dictionary, never at a render site.
  assert.equal((client.match(/'Open full view'/g) || []).length, 1)
  assert.equal((client.match(/'Open HTML'/g) || []).length, 0, 'the Open HTML button is gone (#224)')
  assert.equal((client.match(/'No diagram in this tab\.'/g) || []).length, 1)
  assert.match(client, new RegExp(`const ANTU_NS = '${ANTU_NS}'`))
  assert.match(client, /ctx\.locale/)
  assert.match(client, /locale\.register\(ANTU_NS, \{ zh, en \}\)/)
  assert.match(client, /locale\.bind\(ANTU_NS\)/)
  assert.match(client, /@deepseek-ai\/dsh-client-ui-primitives/)
  assert.match(client, /DisclosureRow/)
  // The host theme service: its event and the two pure helpers it feeds.
  assert.match(client, /theme\/change/)
  assert.match(client, /function effectiveTheme/)
  assert.match(client, /function readerPick/)
  assert.match(client, /antu-diagram/)
  assert.match(client, /conversation\.chat\.turnTail/)
  assert.match(client, /ResizeObserver/)
  assert.match(client, /antu-diagrams/)
  assert.match(client, /sidebarRightTabs/)
  assert.match(client, /dsh-resource:\/\/antu/)
  // The only localStorage use left is the best-effort cleanup of the 0.14/0.15 private cache (exactly one).
  assert.equal((client.match(/localStorage/g) || []).length, 1)
  assert.match(client, /antu-dsh:tabs/)
  // Injected helper + safe call site (not require.async, which is undefined on DSH 0.1.x)
  assert.match(client, /function resolveRequireAsync/)
  assert.match(client, /function beginLoadEmbed/)
  assert.match(client, /≥ 0\.2\.0-rc\.2/)
  assert.match(client, /loadEmbed\(require\)/)
  assert.doesNotMatch(client, /loadEmbed\(require\.async\)/)
  assert.doesNotMatch(client, /@@INJECT_/)
  // card-model.mjs is inlined too
  assert.match(client, /function pickOpening/)
  assert.match(client, /function parseArgsRaw/)
  assert.ok(existsSync(join(pkgDir, 'lib', 'require-async.mjs')))

  const chunk = readFileSync(join(pkgDir, 'client.embed.js'), 'utf8')
  assert.match(chunk, /chunk:\s*['"]client\.embed\.js['"]/)
  assert.match(chunk, /exports\[["']mount["']\]/)
  assert.match(chunk, /exports\[["']cardUi["']\]/)
  assert.match(chunk, /exports\[["']kindsOf["']\]/)
  // The kind strip asks the embed for a sketch and a name per kind.
  assert.match(chunk, /exports\[["']kindIcon["']\]/)
  assert.match(chunk, /exports\[["']kindLabel["']\]/)

  const tgz = readdirSync('tools/dsh').find((n) => n.startsWith('zh-xx-antu-dsh-') && n.endsWith('.tgz'))
  assert.ok(tgz, 'build:dsh should pack zh-xx-antu-dsh-*.tgz')

  // npm page ships README.npm.md as package/README.md (issue #367), not the Discover landing page
  const packedReadme = readFileSync(join(pkgDir, 'README.md'), 'utf8')
  assert.equal(packedReadme, readFileSync('tools/dsh/README.npm.md', 'utf8'))
  assert.doesNotMatch(packedReadme, /\]\(\.\.?\//)
  assert.doesNotMatch(packedReadme, /restart DSH|Restart DSH|重启/)
})
test('build.mjs keeps the last good tarball when npm pack fails', { skip: process.platform === 'win32' && 'needs a POSIX fake npm on PATH' }, () => {
  const isTgz = (n) => n.startsWith('zh-xx-antu-dsh-') && n.endsWith('.tgz')
  let tgz = readdirSync('tools/dsh').find(isTgz)
  if (!tgz) {
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr || r.stdout)
    tgz = readdirSync('tools/dsh').find(isTgz)
  }
  const before = readFileSync(join('tools/dsh', tgz))

  const bin = mkdtempSync(join(tmpdir(), 'antu-dsh-fake-npm-'))
  try {
    const fake = join(bin, 'npm')
    writeFileSync(fake, '#!/bin/sh\necho "npm error code EPERM (fake)" >&2\nexit 1\n', { mode: 0o755 })
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /npm pack failed; the previous tarball \(if any\) is kept/)
    assert.match(r.stderr, /EPERM \(fake\)/)
    assert.ok(existsSync(join('tools/dsh', tgz)), 'the last good tarball must survive a failed pack')
    assert.ok(readFileSync(join('tools/dsh', tgz)).equals(before))
    assert.ok(!readdirSync('tools/dsh').some((n) => n.startsWith('.pack-')), 'no staging folder left behind')
  } finally {
    rmSync(bin, { recursive: true, force: true })
  }
})

test('built client factory surfaces missing require.async as a rejected load (0.1.x shape)', async () => {
  // Ensure artifacts exist.
  if (!existsSync(join(pkgDir, 'client.js'))) {
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr || r.stdout)
  }
  const clientSrc = readFileSync(join(pkgDir, 'client.js'), 'utf8')
  // Extract the inlined helpers by evaluating them in a tiny sandbox.
  const start = clientSrc.indexOf('function resolveRequireAsync')
  const end = clientSrc.indexOf('/** Lazy promise for the ModuleLoader embed chunk')
  assert.ok(start >= 0 && end > start, 'injected helpers must be present in built client.js')
  const helperSrc = clientSrc.slice(start, end)
  const sandbox = { exports: {} }
  const run = new Function(
    'exports',
    `${helperSrc}\nexports.resolveRequireAsync = resolveRequireAsync;\nexports.beginLoadEmbed = beginLoadEmbed;\nexports.assertEmbedExports = assertEmbedExports;`,
  )
  run(sandbox)

  const cache = { promise: null }
  const requireV01 = makeRequireV01()
  let sync = false
  let p
  try {
    p = sandbox.beginLoadEmbed(requireV01, cache)
  } catch {
    sync = true
  }
  assert.equal(sync, false)
  await assert.rejects(p, (err) => {
    assert.match(String(err.message), /≥ 0\.2\.0-rc\.2/)
    return true
  })

  const mod = await sandbox.beginLoadEmbed(
    makeRequireV02(async () => ({ mount() {}, cardUi: { panOnScroll: false } })),
    { promise: null },
  )
  assert.equal(typeof mod.mount, 'function')
})

test('Host apply registers the tools and the skill on a stub Cordis context', async () => {
  // Ensure build artifacts exist (previous test usually wrote them).
  if (!existsSync(join(pkgDir, 'index.js'))) {
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr || r.stdout)
  }

  const dir = mkdtempSync(join(tmpdir(), 'antu-dsh-host-'))
  try {
    writeFileSync(join(dir, 'dsh-tools.mjs'), 'export function defineTool(def) { return def }\n')
    writeFileSync(
      join(dir, 'antu-validate.mjs'),
      `export { validate, layout, describe } from ${JSON.stringify(join(process.cwd(), 'tools/api/validate.mjs'))}\n`,
    )
    writeFileSync(
      join(dir, 'antu-html.mjs'),
      `export { renderHtml } from ${JSON.stringify(join(process.cwd(), 'tools/api/html.mjs'))}\n`,
    )
    // A minimal @zh-xx/antu package root, so the reference tools can resolve one.
    const antuRoot = join(dir, 'node_modules', '@zh-xx', 'antu')
    mkdirSync(join(antuRoot, 'spec', 'agent', 'fact'), { recursive: true })
    mkdirSync(join(antuRoot, 'examples', 'agent', 'fact'), { recursive: true })
    writeFileSync(join(antuRoot, 'package.json'), `${JSON.stringify({ name: '@zh-xx/antu', version: '0.0.0' })}\n`)
    writeFileSync(join(antuRoot, 'spec', 'agent', 'fact', 'guide.md'), '# Guide for fact\n')
    writeFileSync(
      join(antuRoot, 'examples', 'agent', 'fact', '1-minimal.en.json'),
      `${JSON.stringify({ type: 'fact', title: 'Minimal fact' })}\n`,
    )
    let host = readFileSync(join(pkgDir, 'index.js'), 'utf8')
    host = host
      .replace('@deepseek-ai/dsh-tools', './dsh-tools.mjs')
      .replace('@zh-xx/antu/validate', './antu-validate.mjs')
      .replace('@zh-xx/antu/html', './antu-html.mjs')
      .replace("from './lib/tools.mjs'", `from ${JSON.stringify(join(process.cwd(), pkgDir, 'lib/tools.mjs'))}`)
      .replace("from './lib/skill.mjs'", `from ${JSON.stringify(join(process.cwd(), pkgDir, 'lib/skill.mjs'))}`)
    const hostFile = join(dir, 'host.mjs')
    writeFileSync(hostFile, host)

    const { apply, inject } = await import(hostFile)
    assert.deepEqual(inject, ['tools'])

    const registered = []
    const skills = []
    apply({
      tools: { register: (t) => registered.push(t) },
      inject: (deps, fn) => {
        if (deps.includes('skills')) fn({ skills: { register: (s) => skills.push(s) } })
      },
    })
    assert.deepEqual(
      registered.map((t) => t.name),
      ['antu_validate', 'antu_layout', 'antu_render', 'antu_schema', 'antu_guide', 'antu_examples'],
    )
    assert.equal(skills[0]?.name, 'antu-diagram')

    const v = await registered[0].execute({ spec: MINI })
    assert.equal(v.ok, true)
    mkdirSync(join(dir, 'ws'), { recursive: true })
    const rendered = await registered[2].execute(
      { spec: MINI, outPath: 'card.html' },
      { agent: { session: { header: { cwd: join(dir, 'ws') } } } },
    )
    assert.equal(rendered.ok, true)
    assert.ok(existsSync(rendered.path))

    // The reference tools: field table from the engine, guide and examples from the resolved package root
    const byName = Object.fromEntries(registered.map((t) => [t.name, t]))
    const schema = await byName.antu_schema.execute({ type: 'fact' })
    assert.equal(schema.ok, true)
    assert.ok(schema.text.length > 0)
    const guide = await byName.antu_guide.execute({ type: 'fact' })
    assert.equal(guide.ok, true)
    assert.match(guide.text, /Guide for fact/)
    const listed = await byName.antu_examples.execute({ type: 'fact' })
    assert.deepEqual(listed, { ok: true, examples: [{ file: '1-minimal.en.json', title: 'Minimal fact' }] })
    assert.match(
      byName.antu_examples.output.render({}, listed).map((b) => b.text).join(''),
      /1-minimal\.en\.json/,
    )
    const fetched = await byName.antu_examples.execute({ type: 'fact', file: '1-minimal.en.json' })
    assert.equal(fetched.ok, true)
    assert.equal(fetched.file, '1-minimal.en.json')
    assert.match(fetched.text, /"Minimal fact"/)

    // The declared output contract, not only the pure function: presentationMeta must be lossless JSON on
    // every path (DSH rejects undefined with INVALID_TOOL_OUTPUT and the reason is lost), failures included
    const render = registered[2]
    const ws = { agent: { session: { header: { cwd: join(dir, 'ws') } } } }
    const lossless = (v) => assert.deepEqual(JSON.parse(JSON.stringify(v)), v, `not lossless JSON: ${String(v)}`)
    const metaOf = (args, value) => {
      const meta = render.output.presentationMeta(args, value)
      assert.notEqual(meta, undefined)
      lossless(meta)
      return meta
    }
    assert.equal(metaOf({}, rendered).path, rendered.path)
    const outside = await render.execute({ spec: MINI, outPath: '../../outside-workspace.html' }, ws)
    assert.equal(outside.ok, false)
    const outsideMeta = metaOf({}, outside)
    assert.deepEqual(outsideMeta, { ok: false, reason: outside.reason, errors: [] })
    assert.match(outsideMeta.reason, /must stay under the session workspace/)
    const invalid = await render.execute({ spec: { type: 'fact', title: 'x', events: 'nope' } }, ws)
    assert.equal(invalid.ok, false)
    const invalidMeta = metaOf({}, invalid)
    assert.ok(invalidMeta.errors.length > 0)
    const noCwd = await render.execute({ spec: MINI }, {})
    assert.match(metaOf({}, noCwd).reason, /session workspace/)
    // and the text the model reads still carries the reason
    assert.match(render.output.render({}, outside).map((b) => b.text).join(''), /must stay under/)

    const wsReal = realpathSync(join(dir, 'ws'))
    assert.ok(
      rendered.path === join(wsReal, 'card.html') ||
        realpathSync(dirname(rendered.path)) === wsReal,
      `path ${rendered.path} should be under ${wsReal}`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Host apply still loads all six tools when @zh-xx/antu/validate has no describe', async () => {
  // The published 0.14.0 @zh-xx/antu/validate exports validate and layout only. A named `describe`
  // import would fail at link time and hide every tool; a namespace import must keep them all.
  if (!existsSync(join(pkgDir, 'index.js'))) {
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr || r.stdout)
  }

  const dir = mkdtempSync(join(tmpdir(), 'antu-dsh-old-'))
  try {
    writeFileSync(join(dir, 'dsh-tools.mjs'), 'export function defineTool(def) { return def }\n')
    writeFileSync(
      join(dir, 'antu-validate.mjs'),
      `export { validate, layout } from ${JSON.stringify(join(process.cwd(), 'tools/api/validate.mjs'))}\n`,
    )
    writeFileSync(
      join(dir, 'antu-html.mjs'),
      `export { renderHtml } from ${JSON.stringify(join(process.cwd(), 'tools/api/html.mjs'))}\n`,
    )
    // A minimal old @zh-xx/antu root: guides and examples are there, `describe` is not.
    const antuRoot = join(dir, 'node_modules', '@zh-xx', 'antu')
    mkdirSync(join(antuRoot, 'spec', 'agent', 'fact'), { recursive: true })
    mkdirSync(join(antuRoot, 'examples', 'agent', 'fact'), { recursive: true })
    writeFileSync(join(antuRoot, 'package.json'), `${JSON.stringify({ name: '@zh-xx/antu', version: '0.14.0' })}\n`)
    writeFileSync(join(antuRoot, 'spec', 'agent', 'fact', 'guide.md'), '# Guide for fact\n')
    writeFileSync(
      join(antuRoot, 'examples', 'agent', 'fact', '1-minimal.en.json'),
      `${JSON.stringify({ type: 'fact', title: 'Minimal fact' })}\n`,
    )

    let host = readFileSync(join(pkgDir, 'index.js'), 'utf8')
    host = host
      .replace('@deepseek-ai/dsh-tools', './dsh-tools.mjs')
      .replace('@zh-xx/antu/validate', './antu-validate.mjs')
      .replace('@zh-xx/antu/html', './antu-html.mjs')
      .replace("from './lib/tools.mjs'", `from ${JSON.stringify(join(process.cwd(), pkgDir, 'lib/tools.mjs'))}`)
      .replace("from './lib/skill.mjs'", `from ${JSON.stringify(join(process.cwd(), pkgDir, 'lib/skill.mjs'))}`)
    const hostFile = join(dir, 'host.mjs')
    writeFileSync(hostFile, host)

    // Importing must not throw (the namespace import tolerates the missing `describe`).
    const { apply } = await import(hostFile)
    const registered = []
    apply({ tools: { register: (t) => registered.push(t) }, inject: () => {} })
    assert.deepEqual(
      registered.map((t) => t.name),
      ['antu_validate', 'antu_layout', 'antu_render', 'antu_schema', 'antu_guide', 'antu_examples'],
    )

    const byName = Object.fromEntries(registered.map((t) => [t.name, t]))
    assert.equal((await byName.antu_validate.execute({ spec: MINI })).ok, true)
    const schema = await byName.antu_schema.execute({ type: 'fact' })
    assert.equal(schema.ok, false)
    assert.match(schema.reason, /too old/)
    assert.match(schema.reason, /antu_guide and antu_examples still work/)
    assert.equal((await byName.antu_guide.execute({ type: 'fact' })).ok, true)
    assert.equal((await byName.antu_examples.execute({ type: 'fact' })).ok, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---- The built Client, run for real in a tiny hooks runtime (no browser, no DSH) ----

/** Just enough React to run a function component with hooks: state, refs, memo, effects, re-render until stable */
function miniReact() {
  let cur = null
  const slot = (make) => {
    const i = cur.i++
    if (!(i in cur.slots)) cur.slots[i] = make()
    return cur.slots[i]
  }
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]))
  const effect = (fn, deps) => {
    const s = slot(() => ({ deps: null, cleanup: null, ran: false }))
    cur.effects.push({ s, fn, deps })
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    useRef: (v) => slot(() => ({ current: v })),
    useState: (init) => {
      const s = slot(() => ({ v: typeof init === 'function' ? init() : init }))
      const owner = cur
      return [s.v, (nv) => { s.v = typeof nv === 'function' ? nv(s.v) : nv; owner.dirty = true }]
    },
    useMemo: (fn, deps) => {
      const s = slot(() => ({ deps: null, v: undefined }))
      if (!sameDeps(s.deps, deps)) { s.v = fn(); s.deps = deps }
      return s.v
    },
    useEffect: effect,
    useLayoutEffect: effect,
  }
  /** Mount a component; `props` can be replaced with update(). `flush()` lets promises settle and re-renders */
  function mount(Component, props) {
    const inst = { slots: [], i: 0, effects: [], dirty: false, tree: null }
    const run = () => {
      for (let n = 0; n < 12; n += 1) {
        inst.i = 0
        inst.effects = []
        inst.dirty = false
        cur = inst
        inst.tree = Component(props)
        cur = null
        // commit: refs get a stand-in element
        const walk = (node) => {
          if (!node || typeof node !== 'object') return
          if (node.props?.ref) node.props.ref.current = inst.el
          for (const c of node.children || []) walk(c)
        }
        walk(inst.tree)
        for (const { s, fn, deps } of inst.effects) {
          if (s.ran && sameDeps(s.deps, deps)) continue
          if (s.cleanup) s.cleanup()
          s.cleanup = fn() || null
          s.deps = deps
          s.ran = true
        }
        if (!inst.dirty) return
      }
      throw new Error('component did not settle')
    }
    inst.el = { replaceChildren() {} }
    run()
    return {
      tree: () => inst.tree,
      async flush() { await new Promise((r) => setTimeout(r, 0)); run() },
      update(next) { props = next; run() },
      rerender: run,
    }
  }
  return { React, mount }
}

const textOf = (node) => (node && typeof node === 'object' ? (node.children || []).map(textOf).join('') : node == null || node === false ? '' : String(node))
const findAll = (node, pred, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (pred(node)) out.push(node)
  for (const c of node.children || []) findAll(c, pred, out)
  return out
}
const buttonLabelled = (tree, label) => findAll(tree, (n) => n.type === 'button' && textOf(n) === label)[0]
const stripOf = (tree) => findAll(tree, (n) => n.props?.className === 'antuDsh_strip')[0]
const kindButtons = (tree) =>
  findAll(tree, (n) => n.type === 'button' && String(n.props?.className || '').split(' ').includes('antuDsh_kind'))
const coverButton = (tree) =>
  findAll(tree, (n) => n.type === 'button' && String(n.props?.className || '').includes('antuDsh_cover'))[0]

/**
 * Load the built package/client.js; return the chat card, the turn tail, and the full-view page + title
 * when a right sidebar is given. `sidebarRight.openResource` is the fake navigation call the cards use.
 */
function loadBuiltCard({ requireAsync, sidebarRight, uiConversation, subagentAddresses = {}, locale, primitives, theme }) {
  const { React, mount } = miniReact()
  let def
  new Function('window', readFileSync(join(pkgDir, 'client.js'), 'utf8'))({ __ModuleLoader__: { load: (d) => { def = d } } })
  const req = (id) => {
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      if (!primitives) throw new Error('no primitives in this profile')
      return primitives
    }
    assert.equal(id, 'react')
    return React
  }
  if (requireAsync) req.async = requireAsync
  const cardByKey = {}
  const titleByKey = {}
  const tailById = {}
  const registrations = []
  const slots = {
    inject: (_n, fn) => fn(),
    register: (spec, comp) => {
      registrations.push(spec)
      if (spec.name === 'sidebar.right.pane.tab') cardByKey[spec.key] = comp
      else if (spec.name === 'sidebar.right.pane.tab.title') titleByKey[spec.key] = comp
      else if (spec.name === 'tool.call.toolview') cardByKey[spec.key] = comp
      else if (spec.name === 'conversation.chat.turnTail') tailById[spec.id] = comp
    },
  }
  const tabTypes = []
  const resourceProviders = []
  const definitions = []
  // A minimal conversation service: the plugin's definition is captured so a test can replay events.
  const conversation = {
    events: { register: (definition) => { definitions.push(definition); return () => {} } },
  }
  const resources = {
    register: (provider) => {
      resourceProviders.push(provider)
      return () => {}
    },
  }
  const sessions = { subagentAddress: (sessionId) => subagentAddresses[sessionId] }
  def.factory(req).apply({
    slots,
    locale,
    effect: (f) => f(),
    inject(names, fn) {
      const want = new Set(names)
      if (want.has('resources') && want.has('sidebarRight')) {
        if (!sidebarRight) return // a profile without the right sidebar or the resource stack
        fn({
          effect: (f) => f(),
          slots,
          resources,
          sessions,
          remote: { session: {} },
          sidebarRight,
          sidebarRightTabs: {
            register: (t) => {
              tabTypes.push(t)
              return () => {}
            },
          },
        })
        return
      }
      if (want.has('uiConversation')) {
        if (!uiConversation) return // a DSH without the conversation service (no turn tail)
        fn({ effect: (f) => f(), slots, uiConversation: conversation })
        return
      }
      if (want.has('theme')) {
        if (!theme) return // a DSH without the theme service: the store stays light
        fn({ effect: (f) => f(), theme: theme.service, on: (name, listener) => theme.on(name, listener) })
      }
    },
  })
  return {
    Card: cardByKey.antu_render,
    McpCard: cardByKey.mcp__antu__antu_render,
    Page: cardByKey['@zh-xx/antu-dsh'],
    Title: titleByKey['@zh-xx/antu-dsh'],
    Tail: tailById['@zh-xx/antu-dsh'],
    definitions,
    tabTypes,
    resourceProviders,
    registrations,
    mount,
  }
}

/** A locale service stand-in: `bind` reads the active language at call time, as DSH's does. */
function fakeLocale() {
  let active = 'en'
  const dictionaries = { en, zh }
  const service = {
    bind: () => (key) => dictionaries[active][key] ?? key,
    register: () => () => {},
  }
  return {
    service,
    switchTo(id) {
      active = id
    },
  }
}

/** A theme service stand-in: `getTheme()` carries the resolved scheme, `setDark` emits theme/change. */
function fakeTheme(dark = false) {
  let colorScheme = dark ? 'dark' : 'light'
  const listeners = new Set()
  const service = { getTheme: () => ({ active: { colorScheme } }) }
  return {
    service,
    on(name, listener) {
      if (name !== 'theme/change') return () => {}
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setDark(next) {
      colorScheme = next ? 'dark' : 'light'
      for (const listener of [...listeners]) listener(service.getTheme())
    },
  }
}

/** Build one turn's diagram data by replaying events through the plugin's own definition. */
function turnWithDiagrams(definition, events, turn = 1) {
  let state = definition.start({}, { event: { type: 'turn/start', data: { turn } } })
  for (const event of events) state = definition.update({ state }, { event })
  return definition.buildLocationData({ state }, 'turn', null).value
}

/** One `tool/call` event as DSH 0.2.0-rc.2 logs it. */
const toolCall = (turn, callId, args, name = 'antu_render') => ({
  type: 'tool/call',
  seq: 1,
  data: { turn, step: 1, callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
})

/** One append-origin `tool/result` event. */
const toolResult = (turn, callId, message = {}, data = {}) => ({
  type: 'tool/result',
  seq: 2,
  surfaceOp: 'append',
  data: { turn, step: 1, message: { source: { callId }, isError: false, content: [], ...message }, ...data },
})

/** The fake embed's own words for the kinds, so a language test sees `kindLabel` at work. */
const KIND_NAMES = {
  timeline: { en: 'Timeline', zh: '时间线' },
  chronicle: { en: 'Chronicle', zh: '编年' },
  scale: { en: 'Scale', zh: '刻度' },
  flow: { en: 'Flow', zh: '流程' },
}

function fakeEmbed({ failMount, refuseKind } = {}) {
  const calls = { mount: [], destroyed: 0, kinds: [], themes: [], fits: 0 }
  const embed = {
    cardUi: { panOnScroll: false, header: false },
    // Several ways for `fact`, one for `procedure`: the strip only appears for the first.
    kindsOf: (type) => (type === 'fact' ? ['timeline', 'chronicle', 'scale'] : type === 'procedure' ? ['flow'] : []),
    kindIcon: (kind) => (KIND_NAMES[kind] ? `<svg viewBox="0 0 80 48" data-kind="${kind}"></svg>` : null),
    kindLabel: (kind, lang) => KIND_NAMES[kind]?.[lang === 'zh' ? 'zh' : 'en'] ?? null,
    mount(el, spec, options) {
      calls.mount.push({ spec, options })
      if (failMount) throw new Error('mount refused')
      return {
        destroy() { calls.destroyed += 1 },
        fitView() { calls.fits += 1 },
        setKind(k) { calls.kinds.push(k); return k !== refuseKind },
        setTheme(t) { calls.themes.push(t); return true },
      }
    },
  }
  return { embed, calls }
}

const callBlock = (args, extra = {}) => ({ kind: 'result', call: { argsRaw: JSON.stringify(args) }, meta: { path: '/w/a.html' }, ...extra })

/** The tail's one finished diagram card, mounted on its own (miniReact does not descend into child components). */
function mountTailDiagram(load, args, sessionId = 's1') {
  const definition = load.definitions[0]
  const data = turnWithDiagrams(definition, [
    toolCall(1, 'c1', args),
    toolResult(1, 'c1', { content: [{ type: 'text', text: 'Written: /w/a.html' }] }),
  ])
  const tail = load.mount(load.Tail, {
    sessionId,
    turn: { data: { get: (key) => (key === ANTU_DIAGRAMS_KIND ? data : undefined) } },
    openFile() {},
  })
  const element = findAll(tail.tree(), (n) => typeof n.type === 'function' && n.props?.call)[0]
  return load.mount(element.type, element.props)
}

test('built client card: only the whole picture; new arguments remount it', async () => {
  if (!existsSync(join(pkgDir, 'client.js'))) {
    const r = spawnSync(process.execPath, ['tools/dsh/build.mjs'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr || r.stdout)
  }
  const { embed, calls } = fakeEmbed()
  const { Card, McpCard, mount } = loadBuiltCard({ requireAsync: async () => embed })
  assert.equal(typeof Card, 'function')
  assert.equal(McpCard, Card, 'the stopgap MCP wire name shows the same card')

  const spec = { type: 'fact', title: '案情' }
  const view = mount(Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, kind: 'scale', theme: 'document' }) })
  await view.flush()

  // Mounted once, with the asked-for kind and theme and the quiet chrome of cardUi (the whole diagram, fitted)
  assert.equal(calls.mount.length, 1)
  assert.deepEqual(calls.mount[0].options, { kind: 'scale', theme: 'document', lang: 'en', ui: embed.cardUi })
  assert.deepEqual(calls.mount[0].spec, spec)
  // Nothing but the picture: no title row, no buttons (no right sidebar here, so no cover either)
  assert.equal(findAll(view.tree(), (n) => n.type === 'button').length, 0)
  assert.equal(textOf(view.tree()).trim(), '')

  // New arguments: the old mount is destroyed, then the diagram is mounted again (never "already mounted")
  view.update({ phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec: { type: 'fact', title: '二稿' }, kind: 'bogus', theme: 'neon' }) })
  assert.equal(calls.destroyed, 1)
  assert.equal(calls.mount.length, 2)
  // An unknown kind or theme is not passed on
  assert.deepEqual(calls.mount[1].options, { lang: 'en', ui: embed.cardUi })
})

test('built client card follows DSH light / dark mode, and degrades without the theme service', async () => {
  const spec = { type: 'fact', title: '案情' }

  // Light: the theme the call asked for. Dark: the `dark` theme, overriding the call.
  // Back to light: the call's theme again, without any setTheme on a live handle.
  const embed = fakeEmbed()
  const theme = fakeTheme()
  const load = loadBuiltCard({ requireAsync: async () => embed.embed, theme })
  const view = load.mount(load.Card, {
    phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, theme: 'document' }),
  })
  await view.flush()
  assert.deepEqual(embed.calls.mount[0].options, { theme: 'document', lang: 'en', ui: embed.embed.cardUi })

  theme.setDark(true)
  view.rerender()
  assert.equal(embed.calls.mount.length, 2, 'a theme/change remounts the diagram')
  assert.deepEqual(embed.calls.mount[1].options, { theme: 'dark', lang: 'en', ui: embed.embed.cardUi })
  assert.equal(embed.calls.destroyed, 1)

  theme.setDark(false)
  view.rerender()
  assert.equal(embed.calls.mount.length, 3)
  assert.deepEqual(embed.calls.mount[2].options, { theme: 'document', lang: 'en', ui: embed.embed.cardUi })
  assert.equal(embed.calls.destroyed, 2)

  // A call that asked for no theme: none while light, `dark` while dark, none again when light returns.
  const plainEmbed = fakeEmbed()
  const plainTheme = fakeTheme()
  const plain = loadBuiltCard({ requireAsync: async () => plainEmbed.embed, theme: plainTheme })
  const plainView = plain.mount(plain.Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec }) })
  await plainView.flush()
  assert.deepEqual(plainEmbed.calls.mount[0].options, { lang: 'en', ui: plainEmbed.embed.cardUi })
  plainTheme.setDark(true)
  plainView.rerender()
  assert.deepEqual(plainEmbed.calls.mount[1].options, { theme: 'dark', lang: 'en', ui: plainEmbed.embed.cardUi })
  plainTheme.setDark(false)
  plainView.rerender()
  assert.deepEqual(plainEmbed.calls.mount[2].options, { lang: 'en', ui: plainEmbed.embed.cardUi })

  // No theme service: the card still mounts, and with no dark signal it keeps the call's theme.
  const oldEmbed = fakeEmbed()
  const old = loadBuiltCard({ requireAsync: async () => oldEmbed.embed })
  const oldView = old.mount(old.Card, {
    phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, theme: 'document' }),
  })
  await oldView.flush()
  assert.equal(oldEmbed.calls.mount.length, 1)
  assert.deepEqual(oldEmbed.calls.mount[0].options, { theme: 'document', lang: 'en', ui: oldEmbed.embed.cardUi })
})

test('built client full view: a light-mode theme pick survives a dark trip (without a remount), a dark pick does not', async () => {
  const { embed, calls } = fakeEmbed()
  const theme = fakeTheme()
  const sidebarRight = { openResource() {}, commandTarget: () => null, toggleFullscreen() {} }
  const { Page, mount } = loadBuiltCard({ requireAsync: async () => embed, sidebarRight, theme })
  const spec = { type: 'fact', title: '案情' }
  const value = { callId: 'c1', spec, kind: 'scale', theme: 'document', title: '案情', path: null, failure: null }
  const page = mount(Page, {
    useTabInfo: () => ({
      sidebar: { expanded: true, fullscreen: true },
      tab: { navigation: { address: 'dsh-resource://antu/s1/c1', revision: 1 } },
    }),
    useResource: () => ({ status: 'live', value }),
  })
  await page.flush()
  // The full view passes onEvent; the rest of the opening is the usual kind, theme and language.
  const opening = () => {
    const { onEvent, ...options } = calls.mount.at(-1).options
    assert.equal(typeof onEvent, 'function')
    return options
  }
  const emit = (event) => calls.mount.at(-1).options.onEvent(event)
  assert.deepEqual(opening(), { kind: 'scale', theme: 'document', lang: 'en' })

  // Light: the reader picks dark. The diagram is NOT redrawn for it (that would reset the zoom and the pinned card): the pick is
  // only remembered, for the way back from dark.
  const mountsBefore = calls.mount.length
  emit({ type: 'themechange', theme: 'dark' })
  page.rerender()
  await page.flush()
  assert.equal(calls.mount.length, mountsBefore, 'a pick in the page does not remount the diagram')

  // DSH dark overrides it.
  theme.setDark(true)
  page.rerender()
  assert.deepEqual(opening(), { kind: 'scale', theme: 'dark', lang: 'en' })

  // A pick while DSH is dark is not the reader's light-mode choice.
  emit({ type: 'themechange', theme: 'document' })
  page.rerender()
  assert.deepEqual(opening(), { kind: 'scale', theme: 'dark', lang: 'en' })

  // Back to light: the pick made while light comes back, not the one made while dark.
  theme.setDark(false)
  page.rerender()
  assert.deepEqual(opening(), { kind: 'scale', theme: 'dark', lang: 'en' })
})

test('built client card: a click opens the full view, fullscreen, with the HTML one click away', async () => {
  const { embed, calls } = fakeEmbed()
  const opened = []
  const toggled = []
  const sidebarRight = {
    openResource: (address, options) => opened.push({ address, options }),
    commandTarget: () => ({ paneId: 'p1', host: 'dock' }),
    toggleFullscreen: (target) => toggled.push(target),
  }
  const { Card, Page, Title, tabTypes, mount } = loadBuiltCard({ requireAsync: async () => embed, sidebarRight })
  assert.deepEqual(tabTypes.map((t) => t.kind), ['antu-diagram'])
  assert.deepEqual(tabTypes[0].patterns, ['dsh-resource://antu/**'])
  assert.equal(tabTypes[0].canOpen('dsh-resource://antu/s1/c1'), true)
  assert.equal(tabTypes[0].canOpen('dsh-resource://plan/s1/c1'), false)
  assert.equal(typeof Page, 'function')
  assert.equal(typeof Title, 'function')

  const spec = { type: 'fact', title: '案情' }
  const card = mount(Card, {
    phase: 'end', toolName: 'antu_render', sessionId: 's1', callId: 'c1',
    block: callBlock({ spec, kind: 'scale' }),
  })
  await card.flush()
  const cover = findAll(card.tree(), (n) => n.type === 'button')
  assert.equal(cover.length, 1, 'one cover over the picture, nothing else')
  assert.match(cover[0].props['aria-label'], /Open full view: 案情/)
  cover[0].props.onClick()
  assert.equal(opened.length, 1)
  assert.equal(opened[0].address, 'dsh-resource://antu/s1/c1')
  assert.deepEqual(opened[0].options, { params: { wantFullscreen: true } })

  // The page: the full diagram (no cardUi), the panel asked to go fullscreen once.
  // Its diagram comes from useResource(address), not from navigation params.
  const value = { callId: 'c1', spec, kind: 'scale', theme: undefined, title: '案情', path: '/w/a.html', failure: null }
  const useResource = (address) => (address === 'dsh-resource://antu/s1/c1'
    ? { status: 'live', value }
    : { status: 'none', value: undefined })
  let tabInfo = {
    sidebar: { expanded: true, fullscreen: false },
    tab: { navigation: { address: opened[0].address, params: opened[0].options.params, revision: 1 } },
  }
  const page = mount(Page, { useTabInfo: () => tabInfo, useResource })
  await page.flush()
  // The full view also passes onEvent for the reader's theme pick; the rest is the usual opening.
  const { onEvent: pageOnEvent, ...pageOptions } = calls.mount.at(-1).options
  assert.equal(typeof pageOnEvent, 'function')
  assert.deepEqual(pageOptions, { kind: 'scale', lang: 'en' })
  assert.equal(toggled.length, 1)
  const mounts = calls.mount.length
  page.rerender()
  assert.equal(toggled.length, 1, 'asked once per opening, not on every render')
  // The handler is new on every render, but the diagram is not remounted for it (the latest one is used).
  assert.equal(calls.mount.length, mounts)
  // The reader leaves fullscreen: the page does not force it back
  tabInfo = { ...tabInfo, sidebar: { expanded: true, fullscreen: false } }
  page.rerender()
  assert.equal(toggled.length, 1)
  assert.equal(buttonLabelled(page.tree(), 'Open HTML'), undefined, 'the full view has no Open HTML button (#224)')

  // The tab title recovers the diagram's title from the same address.
  const title = mount(Title, { useTabInfo: () => tabInfo, useResource })
  assert.equal(textOf(title.tree()), '案情')

  // Already fullscreen: nothing toggled (toggling would leave it)
  const again = mount(Page, {
    useTabInfo: () => ({
      sidebar: { expanded: true, fullscreen: true },
      tab: { navigation: { address: opened[0].address, params: opened[0].options.params, revision: 2 } },
    }),
    useResource,
  })
  await again.flush()
  assert.equal(toggled.length, 1)

  // A tab saved by an older build has no address: the existing notice, not a crash.
  const legacy = mount(Page, {
    useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, tab: { navigation: { revision: 1 } } }),
    useResource: () => ({ status: 'none', value: undefined }),
  })
  await legacy.flush()
  assert.match(textOf(legacy.tree()), /No diagram in this tab\./)
})

test('built client card: says what is wrong instead of crashing (mount fails, truncated arguments, DSH 0.1.x)', async () => {
  // The engine refuses the spec: the card keeps its mount host and shows the reason
  const bad = fakeEmbed({ failMount: true })
  const a = loadBuiltCard({ requireAsync: async () => bad.embed })
  const refused = a.mount(a.Card, { phase: 'end', toolName: 'antu_render', block: callBlock({ spec: { type: 'fact' } }) })
  await refused.flush()
  const fallback = findAll(refused.tree(), (n) => String(n.props?.className || '').includes('antuDsh_fallback'))[0]
  assert.match(textOf(fallback), /mount refused/)
  assert.ok(findAll(refused.tree(), (n) => String(n.props?.className || '') === 'antuDsh_canvas')[0], 'the mount host stays in the tree')

  // Arguments cut off while the model is still writing them
  const ok = fakeEmbed()
  const b = loadBuiltCard({ requireAsync: async () => ok.embed })
  const partial = b.mount(b.Card, { phase: 'start', toolName: 'antu_render', block: { phase: 'start', argsRaw: '{"spec":{"type":' } })
  await partial.flush()
  assert.equal(ok.calls.mount.length, 0)
  assert.match(textOf(partial.tree()), /Could not parse tool arguments/)

  // antu_render returned ok: false (here: outPath outside the workspace): the reason, not a picture
  const failed = b.mount(b.Card, {
    phase: 'end', toolName: 'antu_render',
    block: { kind: 'result', call: { argsRaw: JSON.stringify({ spec: { type: 'fact' } }) }, meta: { ok: false, reason: 'antu_render outPath must stay under the session workspace (/w)', errors: [] } },
  })
  await failed.flush()
  assert.match(textOf(failed.tree()), /must stay under the session workspace/)
  assert.equal(ok.calls.mount.length, 0, 'nothing is drawn for a call that failed')

  // DSH 0.1.x has no require.async: a clear message, no throw
  const c = loadBuiltCard({ requireAsync: undefined })
  const old = c.mount(c.Card, { phase: 'end', toolName: 'antu_render', block: callBlock({ spec: { type: 'fact' } }) })
  await old.flush()
  assert.match(textOf(old.tree()), /≥ 0\.2\.0-rc\.2/)
})

test('built client tool row: compact when the turn tail draws the diagram', async () => {
  const { embed, calls } = fakeEmbed()
  const { Card, mount } = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true })
  const spec = { type: 'fact', title: '案情' }

  // Done: one line, no mount, and no full view while the right sidebar is absent.
  const done = mount(Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, kind: 'scale' }) })
  await done.flush()
  assert.equal(calls.mount.length, 0, 'the compact row does not mount the diagram')
  assert.equal(textOf(done.tree()), '案情Done')
  assert.equal(findAll(done.tree(), (n) => n.type === 'button').length, 0)

  // Running and preparing say so
  const running = mount(Card, { phase: 'start', toolName: 'antu_render', openFile() {}, block: { phase: 'start', argsRaw: JSON.stringify({ spec }) } })
  await running.flush()
  assert.equal(textOf(running.tree()), '案情Running…')
  const preparing = mount(Card, { phase: 'preparing', toolName: 'antu_render', openFile() {}, block: { phase: 'preparing' } })
  await preparing.flush()
  assert.match(textOf(preparing.tree()), /Preparing…/)

  // A failed call names the reason in the row
  const failed = mount(Card, {
    phase: 'end', toolName: 'antu_render', openFile() {},
    block: { kind: 'result', call: { argsRaw: JSON.stringify({ spec }) }, meta: { ok: false, reason: 'EPERM: operation not permitted', errors: [] } },
  })
  await failed.flush()
  assert.match(textOf(failed.tree()), /EPERM: operation not permitted/)
})

test('built client tool row: compact row opens the full view', async () => {
  const { embed } = fakeEmbed()
  const opened = []
  const sidebarRight = {
    openResource: (address, options) => opened.push({ address, options }),
    commandTarget: () => ({ paneId: 'p1', host: 'dock' }),
    toggleFullscreen() {},
  }
  const { Card, mount } = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true, sidebarRight })
  const spec = { type: 'fact', title: '案情' }
  const view = mount(Card, {
    phase: 'end', toolName: 'antu_render', sessionId: 's1', callId: 'c1',
    openFile() {}, block: callBlock({ spec, kind: 'scale' }),
  })
  await view.flush()
  const button = buttonLabelled(view.tree(), 'Open full view')
  assert.ok(button, 'a done call offers the full view')
  button.props.onClick()
  assert.equal(opened.length, 1)
  assert.equal(opened[0].address, 'dsh-resource://antu/s1/c1')
  assert.deepEqual(opened[0].options, { params: { wantFullscreen: true } })
})

test('built client tool row: uses DSH DisclosureRow when the shared atoms resolve', async () => {
  const { embed } = fakeEmbed()
  const primitives = {
    // In a real DSH these are React.memo / forwardRef objects, not functions (found in a real DSH).
    DisclosureRow: { $$typeof: Symbol.for('react.memo'), type() {} },
    IconShareOutlineRegular: { $$typeof: Symbol.for('react.forward_ref'), render() {} },
  }
  const { Card, mount } = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true, primitives })
  const spec = { type: 'fact', title: '案情' }

  const done = mount(Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, kind: 'scale' }) })
  await done.flush()
  const row = findAll(done.tree(), (n) => n.type === primitives.DisclosureRow)[0]
  assert.ok(row, 'the compact row is the shared DisclosureRow')
  assert.equal(row.props.title, '案情')
  assert.equal(row.props.open, false)
  assert.equal(row.props.expandable, false)
  assert.equal(typeof row.props.onToggle, 'function')
  assert.equal(row.props.running, false)
  assert.equal(row.props.icon.type, primitives.IconShareOutlineRegular)
  assert.equal(row.props.icon.props.size, 14)
  assert.equal(textOf(row.props.collapsedContent), 'Done')
  const wrapper = findAll(done.tree(), (n) => n.props?.['data-antu-dsh'] === 'render')[0]
  assert.ok(wrapper, 'the render wrapper keeps its data attribute')

  const running = mount(Card, { phase: 'start', toolName: 'antu_render', openFile() {}, block: { phase: 'start', argsRaw: JSON.stringify({ spec }) } })
  await running.flush()
  const runningRow = findAll(running.tree(), (n) => n.type === primitives.DisclosureRow)[0]
  assert.equal(runningRow.props.running, true)
})

test('built client tool row follows a language switch', async () => {
  const { embed } = fakeEmbed()
  const locale = fakeLocale()
  const { Card, registrations, mount } = loadBuiltCard({
    requireAsync: async () => embed,
    uiConversation: true,
    locale: locale.service,
  })
  // DSH re-renders a slot outlet on a switch only when its entry names a locale namespace.
  assert.ok(registrations.some((spec) => spec.locale === ANTU_NS))

  const spec = { type: 'fact', title: '案情' }
  const view = mount(Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, kind: 'scale' }) })
  await view.flush()
  assert.equal(textOf(view.tree()), '案情Done')
  locale.switchTo('zh')
  view.rerender()
  assert.equal(textOf(view.tree()), '案情完成')
})

test('built client tail: finished diagrams draw there, failures explain, running calls wait', async () => {
  const { embed, calls } = fakeEmbed()
  const opened = []
  const sidebarRight = {
    openResource: (address, options) => opened.push({ address, options }),
    commandTarget: () => ({ paneId: 'p1', host: 'dock' }),
    toggleFullscreen() {},
  }
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true, sidebarRight })
  assert.equal(typeof load.Tail, 'function')
  const definition = load.definitions[0]
  const turnOf = (data) => ({ data: { get: (key) => (key === ANTU_DIAGRAMS_KIND ? data : undefined) } })

  // No antu_render calls: the tail adds nothing.
  const empty = load.mount(load.Tail, { sessionId: 's1', turn: turnOf(turnWithDiagrams(definition, [])), openFile() {} })
  assert.equal(empty.tree(), null)

  // One done, one failed, one still running.
  const spec = { type: 'fact', title: '案情' }
  const data = turnWithDiagrams(definition, [
    toolCall(1, 'c1', { spec, kind: 'scale' }),
    toolCall(1, 'c2', { spec: { type: 'fact', title: '二稿' } }),
    toolCall(1, 'c3', { spec: { type: 'fact', title: '三稿' } }),
    toolResult(1, 'c1', { content: [{ type: 'text', text: 'Written: /w/one.html' }] }),
    toolResult(1, 'c2', { isError: true }),
  ])
  const view = load.mount(load.Tail, { sessionId: 's1', turn: turnOf(data) })
  const tree = view.tree()
  assert.match(textOf(tree), /Render failed/, 'the failed call leaves one quiet line')
  assert.equal(textOf(tree).includes('三稿'), false, 'a running call shows nothing')
  const diagramEl = findAll(tree, (n) => typeof n.type === 'function' && n.props?.call)[0]
  assert.ok(diagramEl, 'the finished call is one diagram card')
  assert.equal(diagramEl.props.call.path, '/w/one.html')

  // Mount that card on its own (miniReact does not descend into child components) and open the full view.
  const card = load.mount(diagramEl.type, diagramEl.props)
  await card.flush()
  assert.equal(calls.mount.length, 1)
  // The tail passes onEvent so a kindchange from the keyboard keeps the strip in step.
  const { onEvent, ...opening } = calls.mount[0].options
  assert.equal(typeof onEvent, 'function')
  assert.deepEqual(opening, { kind: 'scale', lang: 'en', ui: embed.cardUi })
  const cover = findAll(card.tree(), (n) => n.type === 'button' && String(n.props?.className || '').includes('antuDsh_cover'))[0]
  assert.match(cover.props['aria-label'], /Open full view: 案情/)
  cover.props.onClick()
  assert.equal(opened.length, 1)
  assert.equal(opened[0].address, 'dsh-resource://antu/s1/c1')
  assert.deepEqual(opened[0].options, { params: { wantFullscreen: true } })

  // The full view has no Open HTML button: the picture is what it is for (#224).
  const value = { callId: 'c1', spec, kind: 'scale', title: '案情', path: '/w/one.html', failure: null }
  const page = load.mount(load.Page, {
    useTabInfo: () => ({
      sidebar: { expanded: true, fullscreen: false },
      tab: { navigation: { address: opened[0].address, params: opened[0].options.params, revision: 1 } },
    }),
    useResource: () => ({ status: 'live', value }),
  })
  await page.flush()
  assert.equal(buttonLabelled(page.tree(), 'Open HTML'), undefined)
})

test('built client tail: the kind strip lists the ways of drawing, only where there is a choice', async () => {
  const { embed } = fakeEmbed()
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true })
  const spec = { type: 'fact', title: '案情' }

  const multi = mountTailDiagram(load, { spec, kind: 'scale' })
  await multi.flush()
  const strip = stripOf(multi.tree())
  assert.ok(strip, 'a diagram with several ways gets a strip')
  assert.equal(strip.props.role, 'group')
  assert.equal(strip.props['aria-label'], 'Way of drawing')
  const buttons = kindButtons(multi.tree())
  assert.equal(buttons.length, 3, 'one button per way')
  assert.deepEqual(buttons.map((b) => b.props['aria-label']), ['Timeline', 'Chronicle', 'Scale'])
  assert.equal(buttons[0].props.title, 'Timeline')
  assert.deepEqual(buttons.map((b) => b.props['aria-pressed']), [false, false, true], 'the call’s kind is highlighted')
  assert.match(buttons[1].children[0].props.dangerouslySetInnerHTML.__html, /data-kind="chronicle"/)
  assert.match(buttons[2].props.className, /antuDsh_kindActive/)

  const single = mountTailDiagram(load, { spec: { type: 'procedure', title: '流程' }, kind: 'flow' })
  await single.flush()
  assert.equal(stripOf(single.tree()), undefined, 'one way of drawing: no strip')
  assert.equal(kindButtons(single.tree()).length, 0)

  // The full in-row card has no strip even when the type has several ways.
  const sidebarRight = { openResource() {}, commandTarget: () => null, toggleFullscreen() {} }
  const inRowLoad = loadBuiltCard({ requireAsync: async () => embed, sidebarRight })
  const inRow = inRowLoad.mount(inRowLoad.Card, {
    phase: 'end', toolName: 'antu_render', sessionId: 's1', callId: 'c1', openFile() {},
    block: callBlock({ spec, kind: 'scale' }),
  })
  await inRow.flush()
  assert.ok(findAll(inRow.tree(), (n) => String(n.props?.className || '') === 'antuDsh_canvas')[0], 'it is the whole card')
  assert.equal(stripOf(inRow.tree()), undefined)
  assert.equal(kindButtons(inRow.tree()).length, 0)

  // Nor does the compact tool row.
  const compactLoad = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true })
  const compact = compactLoad.mount(compactLoad.Card, {
    phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec, kind: 'scale' }),
  })
  await compact.flush()
  assert.equal(textOf(compact.tree()), '案情Done')
  assert.equal(stripOf(compact.tree()), undefined)
  assert.equal(kindButtons(compact.tree()).length, 0)
})

test('built client tail: a click changes the kind in place, and a kindchange moves the highlight', async () => {
  const { embed, calls } = fakeEmbed()
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true })
  const card = mountTailDiagram(load, { spec: { type: 'fact', title: '案情' }, kind: 'timeline' })
  await card.flush()
  const mounts = calls.mount.length
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props['aria-pressed']), [true, false, false])

  kindButtons(card.tree()).find((b) => b.props['aria-label'] === 'Chronicle').props.onClick()
  assert.deepEqual(calls.kinds, ['chronicle'])
  assert.equal(calls.mount.length, mounts, 'a click redraws in place, it does not remount')
  await card.flush()
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props['aria-pressed']), [false, true, false])

  // The keyboard changes the kind inside the embed: follow it.
  calls.mount.at(-1).options.onEvent({ type: 'kindchange', kind: 'scale' })
  await card.flush()
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props['aria-pressed']), [false, false, true])
  assert.deepEqual(calls.kinds, ['chronicle'], 'a kindchange is not a second setKind')
})

test('built client tail: a kind the embed refuses leaves the highlight where it was', async () => {
  const { embed, calls } = fakeEmbed({ refuseKind: 'scale' })
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true })
  const card = mountTailDiagram(load, { spec: { type: 'fact', title: '案情' }, kind: 'timeline' })
  await card.flush()

  kindButtons(card.tree()).find((b) => b.props['aria-label'] === 'Scale').props.onClick()
  assert.deepEqual(calls.kinds, ['scale'])
  await card.flush()
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props['aria-pressed']), [true, false, false])
  assert.equal(calls.mount.length, 1)
})

test('built client tail: the picked kind survives a remount and the full view opens in it', async () => {
  const { embed, calls } = fakeEmbed()
  const opened = []
  const sidebarRight = {
    openResource: (address, options) => opened.push({ address, options }),
    commandTarget: () => null,
    toggleFullscreen() {},
  }
  const theme = fakeTheme()
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true, sidebarRight, theme })
  const card = mountTailDiagram(load, { spec: { type: 'fact', title: '案情' }, kind: 'timeline' })
  await card.flush()

  kindButtons(card.tree()).find((b) => b.props['aria-label'] === 'Scale').props.onClick()
  await card.flush()
  assert.equal(opened.length, 0, 'a click on the strip does not open the full view')

  // DSH's dark switch remounts the diagram; it must come back in the reader's kind.
  theme.setDark(true)
  card.rerender()
  assert.equal(calls.mount.length, 2)
  assert.equal(calls.mount[1].options.kind, 'scale')

  coverButton(card.tree()).props.onClick()
  assert.equal(opened.length, 1)
  assert.equal(opened[0].address, 'dsh-resource://antu/s1/c1')
  assert.deepEqual(opened[0].options.params, { wantFullscreen: true, kind: 'scale' })
})

test('built client full view: the card’s kind opens when valid, value.kind otherwise', async () => {
  const { embed, calls } = fakeEmbed()
  const sidebarRight = { openResource() {}, commandTarget: () => null, toggleFullscreen() {} }
  const load = loadBuiltCard({ requireAsync: async () => embed, sidebarRight })
  const spec = { type: 'fact', title: '案情' }
  const value = { callId: 'c1', spec, kind: 'scale', theme: undefined, title: '案情', path: null, failure: null }
  const open = async (params) => {
    const page = load.mount(load.Page, {
      useTabInfo: () => ({
        sidebar: { expanded: true, fullscreen: true },
        tab: { navigation: { address: 'dsh-resource://antu/s1/c1', params, revision: 1 } },
      }),
      useResource: () => ({ status: 'live', value }),
    })
    await page.flush()
    return page
  }
  await open({ wantFullscreen: true, kind: 'chronicle' })
  assert.equal(calls.mount.at(-1).options.kind, 'chronicle')
  await open({ wantFullscreen: true, kind: 'bogus' })
  assert.equal(calls.mount.at(-1).options.kind, 'scale', 'an unknown kind is ignored')
  await open({ wantFullscreen: true })
  assert.equal(calls.mount.at(-1).options.kind, 'scale', 'no kind in the params: the call’s kind')
})

test('built client tail: the strip label and kind names follow the language switch', async () => {
  const { embed } = fakeEmbed()
  const locale = fakeLocale()
  const load = loadBuiltCard({ requireAsync: async () => embed, uiConversation: true, locale: locale.service })
  const card = mountTailDiagram(load, { spec: { type: 'fact', title: '案情' }, kind: 'timeline' })
  await card.flush()
  assert.equal(stripOf(card.tree()).props['aria-label'], 'Way of drawing')
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props.title), ['Timeline', 'Chronicle', 'Scale'])

  locale.switchTo('zh')
  card.rerender()
  assert.equal(stripOf(card.tree()).props['aria-label'], '画法')
  assert.deepEqual(kindButtons(card.tree()).map((b) => b.props.title), ['时间线', '编年', '刻度'])
})

test('built client: the strip sets all three colour variables a sketch reads (the third one paints route and matrix)', () => {
  const client = readFileSync(join(pkgDir, 'client.js'), 'utf8')
  const rule = client.match(/\.antuDsh_strip\{[^}]*\}/)?.[0] ?? ''
  for (const v of ['--antu-text-3', '--antu-line', '--antu-bg']) assert.ok(rule.includes(`${v}:var(--dsw-`), `${v} comes from a DSH token`)
})

test('built client card: a resize refits one frame later, after React Flow has seen the new size', async () => {
  const { embed, calls } = fakeEmbed()
  const { Card, mount } = loadBuiltCard({ requireAsync: async () => embed })
  const spec = { type: 'fact', title: '案情' }
  const observers = []
  const frames = []
  const saved = { ro: globalThis.ResizeObserver, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame }
  globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; observers.push(this) } observe() {} disconnect() {} }
  globalThis.requestAnimationFrame = (fn) => frames.push(fn)
  globalThis.cancelAnimationFrame = (id) => { frames[id - 1] = () => {} }
  try {
    const view = mount(Card, { phase: 'end', toolName: 'antu_render', openFile() {}, block: callBlock({ spec }) })
    await view.flush()
    assert.equal(observers.length, 1)
    observers[0].cb()
    assert.equal(calls.fits, 0, 'not in the observer callback: React Flow still holds the old width')
    frames.at(-1)()
    assert.equal(calls.fits, 1)
  } finally {
    Object.assign(globalThis, { ResizeObserver: saved.ro, requestAnimationFrame: saved.raf, cancelAnimationFrame: saved.caf })
    if (saved.ro === undefined) delete globalThis.ResizeObserver
    if (saved.raf === undefined) delete globalThis.requestAnimationFrame
    if (saved.caf === undefined) delete globalThis.cancelAnimationFrame
  }
})

test('the DSH plugin publish workflow: dry run by default, approval before a real publish, no registry entry', () => {
  const wf = readFileSync('.github/workflows/publish-npm-dsh.yml', 'utf8')
  assert.match(wf, /dry_run:[\s\S]*?default: true/)
  assert.match(wf, /environment: npm/)
  assert.match(wf, /id-token: write/)
  // Only a released version, and only after the checks of main
  assert.match(wf, /is not on main; not publishing/)
  assert.match(wf, /ci-green\.mjs/)
  // The plugin depends on exactly this version of @zh-xx/antu
  assert.match(wf, /registry\.npmjs\.org\/@zh-xx%2fantu\//)
  // It publishes the plugin, not the MCP server's registry entry (that is the other workflow's job)
  assert.doesNotMatch(wf, /mcp-publisher/)
  assert.match(wf, /working-directory: tools\/dsh\/package/)
})
