import { expect, test } from 'claude-code/testing'
import { chip, CLAUDE_MARK, CODEX_MARK, folderMark, meter, projectColor, sparkline, stackBar } from '../hooks/charts'

import type { Agent, Shell } from '../types'
import { STRINGS } from '../hooks/i18n'
import { asq, ctxColor, effCode, fmtT, fromScan, fromShells, handoffUrl, kindOf, mechanism, mergeProject, modelLabel, modelShort, ordered, ownScan, parseCodex, pastShells, projectOf, psq, ranNothing, shq, taskEnded, thinkColor, thinkShare, trimShells, winPath, withJournal, withState } from '../hooks/register'

test('parses a codex exec command line', () => {
  const p = parseCodex(`codex exec -m gpt-6-astra -c model_reasoning_effort=max -s read-only "Review the PaymentService diff"`)
  expect(p.model).toBe('gpt-6-astra')
  expect(p.effort).toBe('max')
  expect(p.prompt).toBe('Review the PaymentService diff')
  expect(parseCodex('codex exec -p agent-sol-high "write tests please"').effort).toBe('high')
})

test('maps worktrees to their project', () => {
  expect(projectOf('/a/orbit-shop/.claude/worktrees/x/y')).toBe('orbit-shop')
  expect(projectOf('/a/orbit-shop')).toBe('orbit-shop')
  expect(projectOf('C:\\dev\\orbit-shop\\.codex\\worktrees\\x')).toBe('orbit-shop')
  expect(modelLabel('codex-auto-review')).toBe('auto-review')
  expect(modelLabel('opus-5-5')).toBe('opus-5-5')
  expect(modelShort('fable-5-2')).toBe('F52')
  expect(modelShort('opus-5-5')).toBe('O55')
  expect(modelShort('gpt-6-astra')).toBe('60A')
  expect(modelShort('gpt-6.1-sol')).toBe('61S')
  expect(modelShort('haiku-4-5-20251001')).toBe('H45')
  expect(modelShort('codex-auto-review')).toBe('AR')
  expect(modelShort('o4-mini')).toBe('O4M')
  expect(modelShort('codex')).toBe('codex')
  expect(modelShort('o3')).toBe('o3')
  // Gemini's go by their own names, the version after, as Claude's do.
  expect([modelLabel('gemini-4-neon'), modelLabel('gemini-4-hydrogen-tiered'), modelLabel('gemini-helium')]).toEqual(['neon-4', 'hydrogen-4', 'helium'])
  expect([modelShort('gemini-4-neon'), modelShort('gemini-4-hydrogen-tiered'), modelShort('gemini-3.5-pro')]).toEqual(['N40', 'H40', 'P35'])
  expect(mechanism('codex exec · bg')).toBe('exec · bg')
  expect(mechanism('Claude Code CLI')).toBe('CLI')
  expect(mechanism('agy CLI · bg')).toBe('CLI · bg')
  expect(mechanism('Agent · Explore')).toBe('Agent · Explore')
})

test('builds a tree from a disk scan: subagent under its session, codex done', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({
    claude: [
      { path: '/p/s1.jsonl', mtime: now - 5e3, tokIn: 100, tokOut: 10, cwd: '/x/Proj', t0: '2026-10-16T11:00:00Z', model: 'claude-opus-5-5', entry: 'cli' },
      { path: '/p/s1/subagents/agent-a.jsonl', mtime: now - 5e3, tokIn: 5, tokOut: 1, cwd: '/x/Proj', meta: { description: 'Audit', agentType: 'Explore', requestShape: 'background' } },
    ],
    codex: [{ path: '/c/r.jsonl', mtime: now - 600e3, tokIn: 7, tokOut: 3, cwd: '/x/Proj', originator: 'codex_exec', over: true, model: 'gpt-6-astra', effort: 'xhigh' }],
  }, now)
  const tree = ordered(rows)
  const sub = rows.find(r => r.title === 'Audit')!
  expect(sub.parentId).toBe('/p/s1.jsonl')
  expect(sub.how).toBe('Agent · bg · Explore')
  expect(rows.find(r => r.family === 'codex')!.status).toBe('completed')
  expect(rows.find(r => r.title === 'Proj')!.how).toBe('Claude Code CLI')
  expect(tree.findIndex(r => r.a.title === 'Audit')).toBe(tree.findIndex(r => r.a.title === 'Proj') + 1)
})

test('draws tree guides and nests a codex run under the session that launched it', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({
    claude: [{ path: '/p/s.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: '2026-10-16T11:00:00Z' }],
    codex: [
      { path: '/c/a.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj/.claude/worktrees/w', t0: '2026-10-16T11:10:00Z', originator: 'codex_exec', launch: { path: '/p/s.jsonl', cmd: 'codex exec x', title: 'Review A', bg: true } },
      { path: '/c/b.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: '2026-10-16T11:20:00Z', originator: 'codex_exec', launch: { path: '/p/s.jsonl', cmd: 'codex exec y', title: 'Review B', bg: false } },
    ],
  }, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Proj', '├─ Review A', '└─ Review B'])
  expect(rows.find(r => r.title === 'Review A')!.how).toBe('codex exec · bg')
})

test('a worktree the scan knows groups under its repository, its folder still the title', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({
    claude: [{ path: '/p/s.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/wt/feat' }],
    codex: [{ path: '/c/r.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/wt/feat', originator: 'codex_exec', model: 'gpt-6-astra' }],
    repos: { '/x/wt/feat': '/x/Proj' },
  }, now)
  expect(rows.map(r => r.project)).toEqual(['Proj', 'Proj'])
  expect(rows.find(r => r.family === 'claude')!.title).toBe('feat')
})

test("the thinking share is of the output its own journal counts, for this session's hook rows too", () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({
    claude: [
      { path: '/p/s.jsonl', mtime: now, tokIn: 9, tokOut: 200, reasoning: 50, cwd: '/x/Proj' },
      { path: '/p/old.jsonl', mtime: now, tokIn: 9, tokOut: 200, cwd: '/x/Proj' },
    ],
    codex: [{ path: '/c/r.jsonl', mtime: now, tokIn: 7, tokOut: 40, reasoning: 30, cwd: '/x/Proj', originator: 'codex_exec', model: 'gpt-6-astra' }],
  }, now)
  expect(rows.map(r => r.stats?.thinkShare)).toEqual([0.25, undefined, 0.75])
  expect(thinkShare({ reasoning: 9, tokOut: 0 })).toBeUndefined()
  expect(thinkShare({ reasoning: 12, tokOut: 10 })).toBe(1)
  // The hooks counted from the process's start. A journal that counted more gives a row its tokens, cache and thinking
  // (of two records for one journal, the fuller), a fresher hook count keeps its tokens and takes the journal's share
  // alone, a row the hooks saw no reply on takes the journal's model and effort, and a journal row is left as it is.
  const main: Agent = { id: 'main', project: 'Proj', title: 'Main session', model: 'opus-5-5', family: 'claude', tokIn: 1, tokOut: 7, t0: now, status: 'running', how: 'Claude Code session', stats: { ctx: 10 } }
  const sub: Agent = { ...main, id: 'a1', parentId: 'main', title: 'Audit', stats: undefined }
  const quiet: Agent = { ...main, id: 'a2', parentId: 'main', title: 'Quiet', stats: { reasoning: 1, thinkShare: 0.5 } }
  const resumed: Agent = { ...main, id: 'a3', parentId: 'main', title: 'Resumed', model: '', tokIn: 0, tokOut: 0, stats: undefined }
  const child: Agent = { ...main, id: '/p/k.jsonl', journal: '/p/k.jsonl', title: 'Child' }
  const S1 = '/h/.claude/projects/-x-Proj/S1'
  const out = withJournal([main, sub, quiet, resumed, child], [
    { path: S1 + '.jsonl', tokIn: 500, tokOut: 200, reasoning: 50 },
    { path: S1 + '.jsonl', tokIn: 900, tokOut: 400, cacheRead: 800, cacheWrite: 50, reasoning: 100, model: 'claude-opus-5-5' },
    { path: S1 + '/subagents/agent-a1.jsonl', tokIn: 1, tokOut: 4, reasoning: 2 },
    { path: S1 + '/subagents/agent-a3.jsonl', tokIn: 30, tokOut: 20, model: 'claude-fable-5-2', effort: 'high' },
    { path: '/p/k.jsonl', tokIn: 1, tokOut: 10, reasoning: 10 },
  ], 'S1')
  expect(out.map(a => [a.tokIn, a.tokOut, a.stats?.thinkShare])).toEqual([[900, 400, 0.25], [1, 7, 0.5], [1, 7, 0.5], [30, 20, undefined], [1, 7, undefined]])
  expect(out[0]!.stats).toEqual({ ctx: 10, cacheRead: 800, cacheWrite: 50, reasoning: 100, thinkShare: 0.25 })
  expect([out[0]!.model, out[3]!.model, out[3]!.effort]).toEqual(['opus-5-5', 'fable-5-2', 'high'])
})

test('nests a codex subagent under its parent thread and shortens times', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({ claude: [], codex: [
    { path: '/c/p.jsonl', id: 'T1', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: '2026-10-16T11:00:00Z', originator: 'Codex Desktop', title: 'Main thread' },
    { path: '/c/k.jsonl', id: 'T2', parent: 'T1', kind: 'guardian_review', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: '2026-10-16T11:05:00Z', originator: 'Codex Desktop' },
  ] }, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Main thread', '└─ Auto-review'])
  expect(rows[1]!.project).toBe('Proj')
  expect([fmtT(42e3), fmtT(26 * 60e3), fmtT(21.5 * 3600e3), fmtT(25 * 3600e3)]).toEqual(['42s', '26m', '21h30m', '1d1h'])
})

test('charts draw sized SVG documents', () => {

  expect(stackBar([{ v: 3, color: '#111' }, { v: 0, color: '#222' }, { v: 1, color: '#333' }])).toContain('fill="#333"')
  expect(stackBar([{ v: 0, color: '#222' }])).not.toContain('#222')
  expect(meter(0.5, '#0f0')).toContain('width="180.0"')
  expect(sparkline([0, 5, 2], '#0f0')).toContain('<circle')
  expect(chip([{ n: 2, color: '#f00' }, { n: 1, color: '#999' }], false).source.match(/<rect/g)).toHaveLength(4)
  expect(chip([{ n: 12, color: '#f00' }, { n: 0, color: '#999' }], true).source).toContain('>12</text>')
  expect(chip([{ n: 0, color: '#f00' }, { n: 7, color: '#999' }], true).source).toContain('#f00">0</text>')
  expect(chip([{ n: 1, color: '#f00' }], false, CODEX_MARK).source).toContain('viewBox="0 0 16 16"')
  expect(chip([{ n: 1, color: '#f00' }], false, CLAUDE_MARK).source).toContain('#D97757')
})

test('context colors follow the fill thresholds and handoff links carry folder and journal', () => {
  expect([0.3, 0.6, 0.8, 0.95].map(ctxColor)).toEqual(['#3fcf7f', '#5aa9e6', '#e8b23a', '#f06a5f'])
  // Thinking has pinks of its own, none of them a context color.
  expect([0.1, 0.3, 0.6, 0.8].map(thinkColor)).toEqual(['#f9a8d4', '#f472b6', '#e879f9', '#c026d3'])
  expect(['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'ultracode', 'minimal', undefined].map(effCode)).toEqual(['Lw', 'Md', 'Hi', 'xH', 'Mx', 'U', 'U', '?', '—'])
  const url = new URL(handoffUrl('/x/My Proj', 'Task', '/j/s.jsonl'))
  expect(url.protocol + url.host + url.pathname).toBe('claude:code/new')
  expect(url.searchParams.get('folder')).toBe('/x/My Proj')
  expect(url.searchParams.get('q')).toContain('/j/s.jsonl')
  expect(shq("it's")).toBe(`'it'\\''s'`)
  expect(asq('a "b" \\c')).toBe('a \\"b\\" \\\\c')
  expect(psq("it's")).toBe("'it''s'")
  // Windows wants its own separators in a path, and a link as it is.
  expect(winPath('C:/Users/u/.claude/s.jsonl')).toBe('C:\\Users\\u\\.claude\\s.jsonl')
  expect(winPath('claude://code/new?folder=C%3A%2Fx')).toBe('claude://code/new?folder=C%3A%2Fx')
})

test('codex shells that never ran a turn are left out of all sessions', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rows = fromScan({ claude: [], codex: [
    { path: '/c/shell.jsonl', id: 'T9', mtime: now, tokIn: 0, tokOut: 0, cwd: '/x/Proj', originator: 'Codex Desktop', kind: 'guardian_review', parent: 'T1' },
    { path: '/c/real.jsonl', id: 'T1', mtime: now, tokIn: 5, tokOut: 1, cwd: '/x/Proj', originator: 'Codex Desktop', model: 'gpt-6' },
  ] }, now)
  expect(rows.map(r => r.id)).toEqual(['/c/real.jsonl'])
  expect(ranNothing({ model: '?', tokIn: 0, tokOut: 0 })).toBe(true)
  expect(ranNothing({ model: 'gpt-6', tokIn: 0, tokOut: 0 })).toBe(false)
})

test('a Desktop session started from another sits under it, and a task notification names the call that ended', () => {
  const now = Date.now()
  const rows = fromScan({ codex: [], claude: [
    { path: '/p/Proj/aaa.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', title: 'Lead', desktop: { id: 'local_a', kind: 'code', cwd: '/x/Proj' } },
    { path: '/p/Proj/bbb.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Other', title: 'Side', desktop: { id: 'local_b', kind: 'code', parent: 'aaa' } },
  ] }, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Lead', '└─ Side'])
  expect(taskEnded('<task-id>b1</task-id>\n<tool-use-id>toolu_01X</tool-use-id>\n<status>killed</status>')).toEqual({ toolUseId: 'toolu_01X', status: 'killed' })
  expect(taskEnded('<tool-use-id>toolu_01X</tool-use-id><status>done</status>')!.status).toBe('completed')
  expect(taskEnded('<tool-use-id>toolu_01X</tool-use-id><status>stopped</status>')!.status).toBe('killed')
  expect(taskEnded('no notification here')).toBeUndefined()
})

test('a load picks up the background commands the journal ran, agent launches by family, ended where told', () => {
  const past = {
    done: { tu1: 'completed' }, at: { tu1: '2026-01-02T10:05:00Z' },
    bg: [
      { id: 'tu1', cmd: 'npm run build', title: 'Build', ts: '2026-01-02T10:00:00Z' },
      { id: 'tu2', cmd: 'codex exec "review"', ts: '2026-01-02T10:01:00Z' },
      { id: 'tu3', cmd: 'claude -p "sum up"', ts: '2026-01-02T10:02:00Z' },
      { id: 'tu4', cmd: 'tail -f server.log', ts: '2026-01-02T10:03:00Z' },
      { id: 'tu5', cmd: 'until [ -f done ]; do sleep 5; done', ts: '2026-01-02T10:04:00Z', timeout: 60000 },
    ],
  }
  const l = pastShells([{ id: 'tu4', cmd: 'tail -f server.log', t0: 1, status: 'running', taskId: 'b4' }], past)
  expect(l.map(s => [s.id, s.status, s.kind])).toEqual([
    ['tu4', 'running', undefined], ['tu1', 'completed', undefined], ['tu2', 'running', 'codex'], ['tu3', 'running', 'claude'], ['tu5', 'running', 'monitor'],
  ])
  expect(l[1]!.t1).toBe(Date.parse('2026-01-02T10:05:00Z'))
  expect(l[4]!.until).toBe(Date.parse('2026-01-02T10:04:00Z') + 60000)
})

test('a nested subagent sits under the agent that spawned it, and a trailing slash is no project name', () => {
  const now = Date.now()
  const rows = fromScan({ codex: [], claude: [
    { path: '/p/s.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj/', title: 'Lead' },
    { path: '/p/s/subagents/agent-a1.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', meta: { description: 'Outer' } },
    { path: '/p/s/subagents/agent-a2.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', meta: { description: 'Inner', parentAgentId: 'a1' } },
  ] }, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Lead', '└─ Outer', '   └─ Inner'])
  expect(rows[0]!.project).toBe('Proj')
  expect(projectOf('/a/orbit-shop/')).toBe('orbit-shop')
})

test("this session's poll: a child thread under the run launched here, a child session's run under it, a stranger only while it runs", () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const at = (ms: number) => new Date(now - ms).toISOString()
  const cx: Agent = { id: 'cx:tu1', parentId: 'main', project: 'Proj', title: 'Review', model: 'codex', family: 'codex', tokIn: 0, tokOut: 0, t0: now - 60e3, status: 'running', how: 'codex exec · bg' }
  // A child thread listed on an earlier poll, before the run here had paired with its rollout.
  const early: Agent = { id: '/c/child.jsonl', parentId: '/c/run.jsonl', project: 'Proj', title: 'Auto-review', model: 'gpt-6', family: 'codex', tokIn: 1, tokOut: 1, t0: now - 40e3, status: 'running', how: 'Codex · review', rollout: '/c/child.jsonl' }
  const kid: Agent = { id: '/p/kid.jsonl', parentId: 'main', project: 'Other', title: 'Side', model: 'opus', family: 'claude', tokIn: 1, tokOut: 1, t0: now - 300e3, status: 'running', how: 'Claude Desktop', journal: '/p/kid.jsonl' }
  const s = { claude: [], codex: [
    { path: '/c/run.jsonl', id: 'T1', mtime: now, tokIn: 5, tokOut: 2, cwd: '/x/Proj', t0: at(50e3), originator: 'codex_exec', model: 'gpt-6' },
    { path: '/c/child.jsonl', id: 'T2', parent: 'T1', kind: 'guardian_review', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: at(40e3), originator: 'codex_exec', model: 'gpt-6' },
    { path: '/c/kidrun.jsonl', id: 'T3', mtime: now - 600e3, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: at(700e3), originator: 'codex_exec', model: 'gpt-6', over: true, launch: { path: '/p/kid.jsonl', cmd: 'codex exec z', title: 'Kid review', bg: false } },
    { path: '/c/stranger.jsonl', id: 'T4', mtime: now - 600e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: at(700e3), originator: 'Codex Desktop', model: 'gpt-6', over: true },
    { path: '/c/idle.jsonl', id: 'T5', mtime: now - 120e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: at(700e3), originator: 'Codex Desktop', model: 'gpt-6' },
  ] }
  const out = mergeProject([cx, early], s, [kid], new Map(), {}, now)
  const by = (id: string) => out.find(a => a.id === id)!
  expect(by('cx:tu1').rollout).toBe('/c/run.jsonl')
  expect(by('/c/child.jsonl').parentId).toBe('cx:tu1')
  expect([by('/c/kidrun.jsonl').parentId, by('/c/kidrun.jsonl').title, by('/c/kidrun.jsonl').status, by('/c/kidrun.jsonl').project]).toEqual(['/p/kid.jsonl', 'Kid review', 'completed', 'Other'])
  expect(out.find(a => a.id === '/c/stranger.jsonl')).toBeUndefined()
  expect([by('/c/idle.jsonl').status, by('/c/idle.jsonl').t1]).toEqual(['idle', now - 120e3])
  expect(out[out.length - 1]!.id).toBe('/p/kid.jsonl')
  // The same scan again adds nothing twice.
  expect(mergeProject(out, s, [kid], new Map(), {}, now).map(a => a.id)).toEqual(out.map(a => a.id))
})

test("this session's share of the machine-wide scan is what its own scan read", () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const rec = (path: string, min: number, more = {}) => ({ path, mtime: now - min * 60e3, tokIn: 1, tokOut: 1, ...more })
  const desktop = (parent: string) => ({ id: 'local_x', kind: 'code' as const, parent })
  const all = {
    dirs: ['/c/day'], watch: ['/d'], titles: { S1: 'Mine', S2: 'Theirs' },
    claude: [
      rec('/p/kid.jsonl', 1, { desktop: desktop('S1') }),
      rec('/p/kid/subagents/agent-a.jsonl', 1, { desktop: desktop('S1') }),
      rec('/p/theirs.jsonl', 1, { desktop: desktop('S2') }),
      rec('/p/quiet.jsonl', 1),
    ],
    codex: [
      rec('/c/recent.jsonl', 2),
      rec('/c/past-window.jsonl', 9),
      rec('/c/open.jsonl', 9),
      rec('/c/above.jsonl', 9, { id: 'T1' }),
      rec('/c/child.jsonl', 2, { id: 'T2', parent: 'T1' }),
      rec('/c/by-kid.jsonl', 2, { launch: { path: '/p/kid.jsonl', cmd: 'codex exec a', bg: false } }),
      rec('/c/by-stranger.jsonl', 2, { launch: { path: '/p/theirs.jsonl', cmd: 'codex exec b', bg: false } }),
      rec('/c/read-here.jsonl', 2, { tokOut: 1, launch: { path: '/p/kid.jsonl', cmd: 'codex exec c', bg: true } }),
      rec('/c/stale-here.jsonl', 1, { tokOut: 2 }),
    ],
  }
  const own = new Map([
    ['/c/read-here.jsonl', rec('/c/read-here.jsonl', 0, { tokOut: 9 })],
    ['/c/stale-here.jsonl', rec('/c/stale-here.jsonl', 2, { tokOut: 9 })],
    ['/c/only-here.jsonl', rec('/c/only-here.jsonl', 0)],
  ])
  const v = ownScan(all, 'S1', own, ['/c/open.jsonl'], now)
  const by = (p: string) => v.codex.find(r => r.path === p)
  // The session it started and that session's subagent; its own subagents come through the hooks.
  expect(v.claude.map(r => r.path)).toEqual(['/p/kid.jsonl', '/p/kid/subagents/agent-a.jsonl'])
  expect(v.title).toBe('Mine')
  expect([v.dirs, v.watch]).toEqual([['/c/day'], ['/d']])
  expect(by('/c/past-window.jsonl')).toBeUndefined()
  for (const p of ['/c/recent.jsonl', '/c/open.jsonl', '/c/above.jsonl', '/c/child.jsonl', '/c/only-here.jsonl']) expect(by(p)).toBeDefined()
  expect(by('/c/by-kid.jsonl')!.launch!.cmd).toBe('codex exec a')
  expect(by('/c/by-stranger.jsonl')!.launch).toBeUndefined()
  // The newer of the two reads, and a launch only the shared scan can know stays with a rollout read here.
  expect(by('/c/read-here.jsonl')!.tokOut).toBe(9)
  expect(by('/c/read-here.jsonl')!.launch!.cmd).toBe('codex exec c')
  expect(by('/c/stale-here.jsonl')!.tokOut).toBe(2)
})

test("a chat another chat's shell started sits under it with a terminal's mark, named by the command that started it", () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const at = (ms: number) => new Date(now - ms).toISOString()
  // Its journal names Desktop as its entry (a launcher run from Desktop passes it on), and it has been quiet five
  // minutes through a long tool call, while its process says it is at work.
  const lead = { path: '/p/lead.jsonl', mtime: now - 600e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', title: 'Lead', t0: at(3600e3) }
  const run = { path: '/q/run.jsonl', mtime: now - 300e3, tokIn: 1, tokOut: 1, cwd: '/x/Tool', t0: at(900e3), entry: 'claude-desktop', by: 'lead', up: true, shellAt: (now - 900e3) / 1000 }
  const rows = fromScan({ codex: [], claude: [lead, run], states: { run: { is: 'busy' } } }, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Lead', '└─ Tool'])
  const row = rows.find(a => a.id === '/q/run.jsonl')!
  expect([row.via, row.viaAt, row.how, row.status, row.t1]).toEqual(['shell', now - 900e3, 'shell', 'running', undefined])
  const status = (r: object) => fromScan({ codex: [], claude: [lead, { ...run, ...r }] }, now).find(a => a.id === '/q/run.jsonl')!.status
  expect(status({})).toBe('idle')
  // Its process gone, it is over at once, however fresh its journal; a scan that tells of no process waits as before.
  expect(status({ up: false, mtime: now - 1e3 })).toBe('completed')
  expect(status({ up: undefined, mtime: now - 1e3 })).toBe('running')
  // This session's share holds the chats its shell started, the chats those started and the subagents of them all,
  // not another's.
  const deep = { ...run, path: '/q/deep.jsonl', by: 'run' }, helper = { ...run, path: '/q/run/subagents/agent-h.jsonl', by: null }
  const v = ownScan({ codex: [], claude: [run, deep, helper, { ...run, path: '/q/theirs.jsonl', by: 'other' }, { ...helper, path: '/q/theirs/subagents/agent-h.jsonl' }] }, 'lead', new Map(), [], now)
  expect(v.claude.map(r => r.path)).toEqual(['/q/run.jsonl', '/q/deep.jsonl', '/q/run/subagents/agent-h.jsonl'])
  // There it takes the background command whose shell it descends from: the one that had begun when that shell did.
  // Not one that ended long before, not a watch, not a server started half a minute earlier and still running.
  const sh: Shell[] = [
    { id: 'tu1', cmd: 'make', t0: now - 1100e3, at: now - 1100e3, t1: now - 1000e3, status: 'completed' },
    // Asked for a minute before it began: the call waited for permission.
    { id: 'tu2', cmd: 'python launcher.py start', title: 'Executor round', t0: now - 960e3, at: now - 899e3, status: 'running', taskId: 'b2' },
    { id: 'tu3', cmd: 'until [ -f x ]; do sleep 1; done', t0: now - 899e3, at: now - 899e3, status: 'running', kind: 'monitor' },
    { id: 'tu4', cmd: 'npm run dev', title: 'Dev server', t0: now - 930e3, at: now - 929e3, status: 'running', taskId: 'b4' },
  ]
  const lone: Agent = { ...row, id: '/q/plain.jsonl', via: undefined, viaAt: undefined }
  const [kids, started] = fromShells([{ ...row, parentId: 'main' }, lone], sh)
  expect([kids[0]!.title, kids[0]!.cmd, kids[0]!.how, kids[0]!.taskId]).toEqual(['Executor round', 'python launcher.py start', 'shell · bg', 'b2'])
  expect(kids[1]).toEqual(lone)
  expect([...started]).toEqual([['tu2', 'claude']])
  // A chat a foreground call started has no command of its own among them: the server keeps its name, its task and
  // its mark, and Stop on the chat's row is not there to end it.
  const [alone, none] = fromShells([row], [sh[3]!])
  expect([alone[0], none.size]).toEqual([row, 0])
  // A second run of the same launcher, long after it began, is still its own: the shell is the same one.
  expect(fromShells([{ ...row, t0: now - 100e3 }], sh)[0][0]!.taskId).toBe('b2')
  // A command read back from the journal has only the time it was asked for: within two minutes, and still running.
  const past: Shell = { id: 'tu5', cmd: 'python launcher.py start', t0: now - 960e3, status: 'running', taskId: 'b5' }
  expect(fromShells([row], [past])[0][0]!.taskId).toBe('b5')
  expect(fromShells([row], [{ ...past, status: 'completed', t1: now - 950e3 }])[0][0]).toEqual(row)
  expect(fromShells([row], [{ ...past, t0: now - 1100e3 }])[0][0]).toEqual(row)
  // Its command ended: the run is over with it, and there is no task left to stop.
  const over = fromShells([row], sh.map(s => ({ ...s, status: 'killed', t1: now - 10e3 })))[0][0]!
  expect([over.status, over.t1, over.taskId]).toEqual(['killed', now - 10e3, undefined])
  // One that waited for its person to the end is over no less.
  expect(fromShells([{ ...row, status: 'asks' }], sh.map(s => ({ ...s, status: 'killed', t1: now - 10e3 })))[0][0]!.status).toBe('killed')
})

test("a chat is doing what its process says, since when it says; its agents work only while it does, and with no word of a process the journal tells", () => {
  const now = Date.parse('2026-10-16T12:00:00Z'), min = 60e3
  const row = (path: string, quiet: number, more: object, states = {}) =>
    fromScan({ codex: [], claude: [{ path, mtime: now - quiet * min, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: '2026-10-14T12:00:00Z', ...more }], states }, now)[0]!
  const chat = (quiet: number, more = {}, says?: { is: string; at?: number; for?: string }) => {
    const a = row('/p/s.jsonl', quiet, more, says && { s: says })
    return [a.status, a.since && (now - a.since) / min, a.t1 && (now - a.t1) / min, a.asks]
  }
  // Two days old, at work for 16 minutes, its journal quiet for the last 20 through a long call.
  expect(chat(20, {}, { is: 'busy', at: now - 16 * min })).toEqual(['running', 16, undefined, undefined])
  expect(chat(20, {}, { is: 'waiting', at: now - 5 * min, for: 'input needed' })).toEqual(['asks', 5, undefined, 'input needed'])
  // Idle however fresh its journal, since its turn ended; one opened anew has been quiet for longer than its process.
  expect(chat(0, {}, { is: 'idle', at: now - 9 * min })).toEqual(['idle', 9, 0, undefined])
  expect(chat(14, {}, { is: 'idle', at: now - 1 * min })).toEqual(['idle', 14, 14, undefined])
  // No word from a process: the turn's end, and the journal's silence where it tells of none.
  expect(chat(0.5, { over: false })).toEqual(['running', undefined, undefined, undefined])
  expect(chat(0.5, { over: true })).toEqual(['idle', 0.5, 0.5, undefined])
  expect([chat(0.5)[0], chat(2, { over: false })[0]]).toEqual(['running', 'idle'])
  // Read only part of the way, its journal does not say yet.
  expect(chat(0.5, { over: true, more: true })[0]).toBe('running')
  const agent = (quiet: number, more = {}, is?: string) => row('/p/s/subagents/agent-a.jsonl', quiet, more, is && { s: { is } })
  expect([agent(0, { over: true }, 'busy').status, agent(0, { over: true, cut: true }, 'busy').status]).toEqual(['completed', 'killed'])
  expect(['busy', 'waiting', 'idle', undefined].map(is => agent(5, { over: false }, is).status)).toEqual(['running', 'running', 'idle', 'idle'])
  expect([agent(16, { over: false }, 'busy').status, agent(5, { over: false }, 'busy').since]).toEqual(['idle', undefined])
  // A Codex thread by its turns: one left open is on through a long call, since it began; one cut short is stopped.
  const thread = (quiet: number, more = {}) => {
    const a = fromScan({ claude: [], codex: [{ path: '/c/r.jsonl', mtime: now - quiet * min, tokIn: 1, tokOut: 1, model: 'gpt-6', cwd: '/x/Proj', t0: '2026-10-14T12:00:00Z', turn: '2026-10-16T11:50:00Z', ...more }] }, now)[0]!
    return [a.status, a.since && (now - a.since) / min]
  }
  expect([thread(5, { over: false }), thread(16, { over: false }), thread(0, { over: true }), thread(0, { over: true, cut: true })])
    .toEqual([['running', 10], ['idle', 16], ['completed', undefined], ['killed', undefined]])
  expect([thread(0.5)[0], thread(5)[0], thread(5, { over: false, parent: 'T9' })]).toEqual(['running', 'idle', ['running', undefined]])
})

test('the count of the chats that wait agrees with its number in either language', () => {
  expect([1, 2, 21].map(STRINGS.en.asksN)).toEqual(['1 needs you', '2 need you', '21 need you'])
  expect([1, 2, 5, 11, 21].map(STRINGS.ru.asksN)).toEqual(['1 ждёт тебя', '2 ждут тебя', '5 ждут тебя', '11 ждут тебя', '21 ждёт тебя'])
})

test("this session's own row follows the engine's word, and takes the time of it from its record once a later scan has read it there", () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const main = { id: 'main', status: 'idle', since: now - 600e3, t1: now - 600e3, title: 'Mine' } as Agent, kid = { id: 'A1', status: 'running' } as Agent
  const own = (cur: Agent, state?: { status: string; waitingFor?: string }, rec?: { is: string; at?: number }, at = 0) => {
    const [a, b] = withState([cur, kid], state, rec, at, now)
    expect(b).toEqual(kid)
    return [a!.status, a!.asks, a!.since && now - a!.since, a!.t1 && now - a!.t1]
  }
  // A new state counts from this look, whatever an older scan read; the same one goes on.
  expect(own(main, { status: 'busy' }, { is: 'busy', at: now - 900e3 }, now - 30e3)).toEqual(['running', undefined, 0, undefined])
  expect(own(main, { status: 'waiting', waitingFor: 'permission prompt' })).toEqual(['asks', 'permission prompt', 0, undefined])
  expect(own(main, { status: 'idle' })).toEqual(['idle', undefined, 600e3, 600e3])
  // Another question is another wait.
  expect(own({ ...main, status: 'asks', asks: 'permission prompt', since: now - 60e3, t1: undefined }, { status: 'waiting', waitingFor: 'input needed' })).toEqual(['asks', 'input needed', 0, undefined])
  // The look was late by seconds: the record knows better, if the scan read it since.
  const busy = { ...main, status: 'running', since: now - 100e3, t1: undefined }
  expect(own(busy, { status: 'busy' }, { is: 'busy', at: now - 103e3 }, now - 50e3)).toEqual(['running', undefined, 103e3, undefined])
  expect(own(busy, { status: 'busy' }, { is: 'busy', at: now - 900e3 }, now - 200e3)).toEqual(['running', undefined, 100e3, undefined])
  expect(own(busy, { status: 'busy' }, { is: 'idle', at: now - 90e3 }, now - 50e3)).toEqual(['running', undefined, 100e3, undefined])
  // An older engine has no such word: the turn hooks tell.
  expect(withState([main, kid], undefined, { is: 'busy', at: now }, now, now)).toEqual([main, kid])
})

test('a run of agy sits under the chat whose shell started it, its own agent under it, each at work as its process and its last reply tell', () => {
  const now = Date.parse('2026-10-16T12:00:00Z')
  const at = (ms: number) => new Date(now - ms).toISOString()
  const journal = (id: string, where = '-cli') => `/h/.gemini/antigravity${where}/brain/${id}/.system_generated/logs/transcript.jsonl`
  const rec = (id: string, more = {}) => ({ path: journal(id), id, mtime: now - 300e3, tokIn: 10, tokOut: 4, cwd: '/x/Proj', model: 'gemini-4-neon', effort: 'xhigh', t0: at(900e3), title: id, ...more })
  const lead = { path: '/p/lead.jsonl', mtime: now - 600e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', title: 'Lead', t0: at(3600e3) }
  const run = rec('Run', { by: 'lead', up: true, busy: true, reasoning: 3, shellAt: (now - 901e3) / 1000 })
  const sub = rec('Sub', { parent: 'Run', agent: 'image-generator', up: true, busy: true })
  // A chat its shell started in turn, and one of the app's.
  const deep = { ...lead, path: '/p/deep.jsonl', title: 'Deep', by: 'Run', up: true }
  const app = rec('App', { path: journal('App', ''), cwd: '/x/Other', t0: at(60e3), over: true, up: null })
  const s = { codex: [], claude: [lead, deep], agy: [run, sub, app] }
  const rows = fromScan(s, now)
  expect(ordered(rows).map(r => r.guide + r.a.title)).toEqual(['Lead', '└─ Run', '   ├─ Deep', '   └─ Sub', 'App'])
  const by = (title: string) => rows.find(a => a.title === title)!
  expect([by('Run').how, by('Sub').how, by('App').how]).toEqual(['agy CLI', 'Agent · image-generator', 'Antigravity'])
  // Quiet for minutes through a long command it still runs, under its family's mark and not a terminal's.
  expect([by('Run').family, by('Run').status, by('Run').t1, by('Run').via, by('Run').stats!.thinkShare]).toEqual(['agy', 'running', undefined, undefined, 0.75])
  // An agent has no conversation of its own to open.
  expect([by('Run').sid, by('Sub').sid]).toEqual(['Run', undefined])
  const status = (more: object) => fromScan({ codex: [], claude: [], agy: [rec('Run', more)] }, now)[0]!.status
  expect(status({ up: false, busy: false, over: true })).toBe('completed')
  expect(status({ up: false, busy: false, over: false, mtime: now })).toBe('failed')
  expect(status({ up: true, busy: false, over: true })).toBe('idle')
  expect(fromScan({ codex: [], claude: [], agy: [rec('App', { cwd: undefined })] }, now)[0]!.project).toBe('Antigravity')
  // Of the app's nobody knows the process: its journal tells, as a Codex thread's does.
  expect([status({ up: null, over: true }), status({ up: null, over: false, mtime: now }), status({ up: null, over: false })]).toEqual(['completed', 'running', 'idle'])
  // A conversation at work is so since its last request, an agent of one since its start.
  const since = (more: object) => fromScan({ codex: [], claude: [], agy: [rec('App', { up: null, over: false, mtime: now, turn: at(120e3), ...more })] }, now)[0]!.since
  expect([since({}), since({ parent: 'Run' })]).toEqual([now - 120e3, undefined])
  // A run with no reply yet is listed while its process lives; one that never had any is no agent.
  const bare = { model: undefined, tokIn: 0, tokOut: 0 }
  expect([fromScan({ codex: [], claude: [], agy: [rec('New', { ...bare, up: true, busy: true })] }, now).length, fromScan({ codex: [], claude: [], agy: [rec('New', bare)] }, now).length]).toEqual([1, 0])
  // This session's share: what it started and their agents, over or not, and a stranger's only while that is at work.
  const v = ownScan({ ...s, agy: [run, rec('Past', { by: 'lead', up: false, over: true }), sub, rec('Theirs', { by: 'other', up: true, busy: true }), rec('Done', { by: 'other', up: false, over: true })] }, 'lead', new Map(), [], now)
  expect([v.claude.map(r => r.title), v.agy!.map(r => r.id)]).toEqual([['Deep'], ['Run', 'Past', 'Sub', 'Theirs']])
  // The command whose shell it descends from names it, and is an agy launch from then on. One that names Codex began
  // the same second and started no run of agy.
  const sh: Shell[] = [
    { id: 'tu1', cmd: 'codex exec "x"', title: 'Codex round', t0: now - 901e3, at: now - 901e3, status: 'running', taskId: 'b1', kind: 'codex' },
    { id: 'tu2', cmd: 'python roles.py review', title: 'Review round', t0: now - 902e3, at: now - 900e3, status: 'running', taskId: 'b2' },
  ]
  const [kids, started] = fromShells([by('Run')], sh)
  expect([kids[0]!.title, kids[0]!.cmd, kids[0]!.how, kids[0]!.taskId]).toEqual(['Review round', 'python roles.py review', 'agy CLI · bg', 'b2'])
  expect([...started]).toEqual([['tu2', 'agy']])
  expect([kindOf('agy -p "draw a cup"'), kindOf('cat p.txt | ~/.local/bin/agy --no-server --output-format stream-json'), kindOf('agy models')]).toEqual(['agy', 'agy', undefined])
})

test('past the budget the oldest ended commands go first; running ones stay', () => {
  const l = Array.from({ length: 23 }, (_, i): Shell => ({ id: 's' + i, cmd: 'c', t0: i, status: i % 2 ? 'completed' : 'running' }))
  const out = trimShells(l)
  expect(out).toHaveLength(20)
  expect(out.filter(s => s.status === 'running')).toHaveLength(12)
  expect(out.map(s => s.id).slice(0, 3)).toEqual(['s0', 's2', 's4'])
})

test('each project has its own steady color and a folder mark in it', () => {
  expect(projectColor('Orbit-Shop')).toBe(projectColor('orbit-shop'))
  expect(projectColor('orbit-shop')).toMatch(/^#[0-9a-f]{6}$/)
  expect(new Set(['orbit-shop', 'lumen', 'atlas-api', 'harbor'].map(projectColor)).size).toBe(4)
  expect(folderMark('#123456')).toContain('fill="#123456"')
})
