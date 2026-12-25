import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { AGY_MARK, REMOTE_MARK, TERM_MARK, WAIT_MARK, WATCH_MARK } from '../hooks/charts'
import { BOOT } from '../hooks/register'
import { SCAN_PY } from '../hooks/scan'

// How the pane drew a run launched here, by the keys of its Boxes: r and the run's id for a row, c for a card, t for
// a row's time cell. The table has no header row to tell them apart.
async function drawnAs(ui: { findAll: (q: never) => Promise<unknown> }) {
  const keys = ((await ui.findAll({ type: 'Box' } as never)) as { key?: string }[]).map(b => b.key ?? '')
  return ['r', 'c', 't'].filter(p => keys.some(k => k.startsWith(p + 'cx:')))
}

test('pane draws a codex row with its columns on terminal and desktop', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra -c model_reasoning_effort=max "Review the diff please"', description: 'Diff review', run_in_background: true })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    expect(await drawnAs(ui)).toEqual(['r', 't'])
    expect(await ui.find({ type: 'Text', text: /^(TASK|MODEL|THKG|TIME)$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /gpt-6-astra/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /■■■■■/ })).toBeDefined()
    // The level's name over its squares in their purple; the terminal's one-line row has the squares alone.
    const level = await ui.find({ type: 'Text', text: /^Max$/ })
    if (surface === 'desktop') expect(level?.props).toMatchObject({ color: '#a98bf0', size: 'footnote' })
    else expect(level).toBeUndefined()
    await ui.unmount()
  }
})

test('a narrowed pane keeps one-line rows with short model names and effort codes, then drops TIME, down to a twelve-cell title', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra -c model_reasoning_effort=xhigh "Review the diff please"', description: 'Diff review', run_in_background: true })
  for (const [surface, bodyColumns] of [['desktop', 51], ['terminal', 56]] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    expect(await drawnAs(ui)).toEqual(['r', 't'])
    expect(await ui.find({ type: 'Text', text: / 60A / })).toBeDefined()
    // xhigh as a bold xH in its level's blue.
    expect((await ui.find({ type: 'Text', text: /^xH$/ }))?.props).toMatchObject({ bold: true, color: '#5aa9e6' })
    await ui.unmount()
    // One cell less and the title would get eleven: TIME goes with its gap, which gives the title seven more cells;
    // past those, cards.
    for (const [width, drawn] of [[bodyColumns - 1, ['r']], [bodyColumns - 7, ['r']], [bodyColumns - 8, ['c']]] as const) {
      const narrower = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: width } as never })
      expect(await drawnAs(narrower)).toEqual([...drawn])
      await narrower.unmount()
    }
  }
})

test("the token sums stay on the counters' line: in, out and total, then the total alone, then nothing, never a line of their own", async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  // At 50 columns the terminal's table still shows (TIME dropped), yet the counters leave no room for "Total 0" beside
  // them; a desktop's Buttons are narrower, so there it is 44.
  for (const [surface, narrow] of [['terminal', 50], ['desktop', 44]] as const) {
    for (const [bodyColumns, io, total] of [[110, true, true], [80, false, true], [narrow, false, false]] as const) {
      const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
      expect(await drawnAs(ui)).toContain('r')
      expect(!!(await ui.find({ type: 'Text', text: /^In $/ }))).toBe(io)
      expect(!!(await ui.find({ type: 'Text', text: /^Total $/ }))).toBe(total)
      await ui.unmount()
    }
  }
})

test('a narrowing pane shortens the labels of its two top lines step by step rather than wrap them', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  // On the terminal the switches need 49 cells whole and 37 with short words; the counters 43, 38 without "Work".
  // A desktop's Buttons are narrower: 41 and 31 for the switches, 40 and 35 for the counters.
  for (const [surface, steps] of [
    ['terminal', [
      [49, '◉ This session', '☐ Finished', true, '1 Work', true], [48, '◉ This', '☐ Done', true, '1 Work', true],
      [42, '◉ This', '☐ Done', true, '1', true], [37, '◉ This', '☐ Done', true, '1', false], [36, 'This', '☐ Done', false, '1', false],
    ]],
    ['desktop', [
      [41, '◉ This session', '☐ Finished', true, '1 Work', true], [40, '◉ This', '☐ Done', true, '1 Work', true],
      [39, '◉ This', '☐ Done', true, '1', true], [35, '◉ This', '☐ Done', true, '1', true],
      [34, '◉ This', '☐ Done', true, '1', false], [31, '◉ This', '☐ Done', true, '1', false], [30, 'This', '☐ Done', false, '1', false],
    ]],
  ] as const) {
    for (const [bodyColumns, scope, done, rule, work, names] of steps) {
      const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
      const text = async (key: string) => ((await ui.find({ type: 'Button', key } as never)) as { text?: string } | undefined)?.text
      expect(await text('s-proj')).toBe(scope)
      expect((await ui.find({ type: 'Button', key: 's-proj' } as never))?.props).toMatchObject({ variant: 'primary' })
      expect(await text('f-done')).toBe(done)
      expect(!!(await ui.find({ type: 'Box', key: 'rule' } as never))).toBe(rule)
      expect(await text('cb-running')).toBe(work)
      expect(!!(await ui.find({ type: 'Text', text: /^Codex$/ }))).toBe(names)
      // The marks in the names' place: drawn ones on a desktop, bold glyphs on the terminal (the background command's
      // own mark there is not bold).
      const marks = (await ui.findAll((surface === 'desktop' ? { type: 'Svg' } : { type: 'Text', text: /^◆$/ }) as never)) as { props?: { alt?: string; bold?: boolean } }[]
      expect(marks.some(m => (surface === 'desktop' ? m.props?.alt === 'Codex' : m.props?.bold))).toBe(!names)
      await ui.unmount()
    }
  }
})

test("with a third family the counters' line gives up its checkboxes too before it wraps, a family switched off staying dimmed", async ($, on) => {
  const now = Date.now()
  mock.clock(on, { now })
  const rec = (path: string, more = {}) => ({ path, mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', model: 'm', t0: new Date(now - 60e3).toISOString(), ...more })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { claude: [rec('/p/s9.jsonl')], codex: [rec('/c/r.jsonl', { id: 'C1' })],
    agy: [rec('/h/.gemini/antigravity-cli/brain/R1/.system_generated/logs/transcript.jsonl', { id: 'R1', up: true, busy: true })] } } })
  // On the terminal the three take 55 cells whole, 50 without "Work", 42 by their marks and 36 without the checkboxes.
  for (const [bodyColumns, work, name, count] of [[55, '3 Work', true, '☑ 1'], [54, '3', true, '☑ 1'], [49, '3', false, '☑ 1'], [41, '3', false, '1']] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'terminal', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    await ui.press({ key: 's-all' })
    const find = async (type: string, q: object) => (await ui.find({ type, ...q } as never)) as { text?: string; props?: { dimColor?: boolean; color?: string } } | undefined
    expect([(await find('Button', { key: 'cb-running' }))?.text, !!(await find('Text', { text: /^Agy$/ })), (await find('Button', { key: 'cb-agy' }))?.text]).toEqual([work, name, count])
    await ui.press({ key: 'cb-agy' })
    expect((await find('Button', { key: 'cb-agy' }))?.props?.dimColor).toBe(true)
    expect((await find('Text', { text: name ? /^Agy$/ : /^▲$/ }))?.props?.color).toBe('#8a90a0')
    await ui.press({ key: 'cb-agy' })
    await ui.unmount()
  }
})

test('a narrow pane draws two-line cards', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 40 } as never })
    expect(await drawnAs(ui)).toEqual(['c'])
    expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeDefined()
    // The terminal's token cell is five cells wider, so its card is already at the short name here.
    expect(await ui.find({ type: 'Text', text: surface === 'desktop' ? /gpt-6-astra/ : / 60A / })).toBeDefined()
    await ui.unmount()
  }
})

test("a card too narrow for its second line gives cells up rather than run past the pane's edge: the short model name, then THKG, then CTX", async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'A1' }) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.agent.spawn({ prompt: 'audit', description: 'Geometry audit', subagentType: 'general-purpose' } as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true, agentId: 'A1' } as never)
  // The run's card by its cells: its model as drawn, then x where CTX is drawn and h where THKG is.
  const cells = async (ui: { find: (q: never) => Promise<unknown>; findAll: (q: never) => Promise<unknown> }) => {
    const keys = ((await ui.findAll({ type: 'Box' } as never)) as { key?: string }[]).map(b => b.key ?? '')
    const model = (await ui.find({ type: 'Text', text: /^ (gpt-6-astra|60A) $/ } as never)) as { text: string }
    // A cell's key holds the last forty characters of the run's id, which may leave its first letter out.
    return [model.text.trim(), ...['x', 'h'].filter(p => keys.some(k => k.startsWith(p + 'cx:') || k.startsWith(p + 'x:')))]
  }
  // The fixed cells take 37 on a desktop and 42 on the terminal, whose token cell has its count beside the bar; the
  // run sits a level in, three cells on a desktop's rail and four behind the terminal's guide.
  for (const [surface, steps, lead] of [
    ['desktop', [[40, 'gpt-6-astra', 'x', 'h'], [39, '60A', 'x', 'h'], [34, '60A', 'x', 'h'], [33, '60A', 'x'], [28, '60A', 'x'], [27, '60A']], 37],
    ['terminal', [[40, '60A', 'x', 'h'], [39, '60A', 'x'], [34, '60A', 'x'], [33, '60A']], 44],
  ] as const) {
    for (const [bodyColumns, ...drawn] of steps) {
      const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
      expect(await cells(ui)).toEqual([...drawn])
      await ui.unmount()
    }
    // The subagent above it, a root, keeps its whole name down to its own width, and one cell less shortens it.
    for (const [bodyColumns, name] of [[lead, / sonnet-5-5 /], [lead - 1, / S55 /]] as const) {
      const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
      expect(await ui.find({ type: 'Text', text: name })).toBeDefined()
      await ui.unmount()
    }
  }
  // A chosen card keeps the cells it had: a desktop's frame around it is a hairline inside the card's own padding.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 34 } as never })
  const title = (await ui.find({ type: 'Button', text: /Diff review/ } as never)) as { key: string }
  await ui.press({ key: title.key })
  expect(await cells(ui)).toEqual(['60A', 'x', 'h'])
  await ui.press({ key: title.key })
  await ui.unmount()
})

test('a narrow desktop pane nests a codex run under its subagent with a rail', async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'A1' }) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.agent.spawn({ prompt: 'audit', description: 'Geometry audit', subagentType: 'general-purpose' } as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true, agentId: 'A1' } as never)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 40 } as never })
    expect(await ui.find({ type: 'Text', text: /Geometry audit/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeDefined()
    await ui.unmount()
  }
})

test('details open under the pressed row with token chart on both surfaces', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    const title = await ui.find({ type: 'Button', text: /Diff review/ } as never)
    await ui.press({ key: (title as { key: string }).key })
    expect(await ui.find({ type: 'Text', text: /^Tokens/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /running/ })).toBeDefined()
    await ui.press({ key: (title as { key: string }).key })
    await ui.unmount()
  }
})

test('the THKG column and the details show the share of the output spent thinking, where the journal counts it', async ($, on) => {
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  const now = Date.now()
  mock.clock(on, { now })
  const row = (path: string, title: string, reasoning?: number) => ({ path, mtime: now, tokIn: 10, tokOut: 2000, reasoning, cwd: '/x/Proj', t0: new Date(now - 60e3).toISOString(), title })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], claude: [row('/p/t1.jsonl', 'Deep thinker', 880), row('/p/t2.jsonl', 'Older journal')] } } })
  const press = async (ui: { find: (q: never) => Promise<unknown>; press: (q: { key: string }) => Promise<unknown> }, title: RegExp) =>
    ui.press({ key: ((await ui.find({ type: 'Button', text: title } as never)) as { key: string }).key })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    await ui.press({ key: 's-all' })
    // The row's own cell, before any details open, in the pink for a quarter to a half.
    expect((await ui.find({ type: 'Text', text: /^44%$/ }))?.props.color).toBe('#f472b6')
    await press(ui, /Deep thinker/)
    expect(await ui.find({ type: 'Text', text: /^Thinking 880 · 44% of output$/ })).toBeDefined()
    // A meter on the desktop, 13 of 30 glyphs in the terminal.
    expect(await ui.find(surface === 'desktop' ? { type: 'Svg', alt: 'thinking share of output' } as never : { type: 'Text', text: /^━{13}$/ })).toBeDefined()
    await press(ui, /Older journal/)
    expect(await ui.find({ type: 'Text', text: /^Tokens/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Thinking/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('TIME is as wide as its longest time, centered on the desktop as the columns before it', async ($, on) => {
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  const now = Date.now()
  mock.clock(on, { now })
  const row = (path: string, title: string, ago: number, quiet = 0) => ({ path, mtime: now - quiet, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - ago).toISOString(), title })
  // One running for 37 minutes, one that has waited for its person for 3h10m.
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], claude: [row('/p/a.jsonl', 'Minutes', 37 * 60e3), row('/p/b.jsonl', 'Hours', 48 * 3600e3, 190 * 60e3)], states: { b: { is: 'waiting', at: now - 190 * 60e3 } } } } })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    await ui.press({ key: 's-all' })
    const time = async () => (await ui.find({ type: 'Box', key: 't/p/a.jsonl' }))?.props
    // 37m and 3h10m: five cells for the longer, none kept for "21h30m".
    expect(await time()).toMatchObject({ width: 5, justifyContent: surface === 'desktop' ? 'center' : 'flex-end' })
    expect(await ui.find({ type: 'Text', text: /^3h10m$/ })).toBeDefined()
    // The running one alone: its three.
    await ui.press({ key: 'cb-running' })
    expect(await time()).toMatchObject({ width: 3 })
    await ui.press({ key: 'cb-running' })
    await ui.unmount()
  }
})

test('a background codex run can be stopped after a confirming second press', async ($, on) => {
  const calls: string[] = []
  on('tool.call', ($, e) => {
    calls.push(e.tool === 'TaskStop' ? 'stop:' + String((e as { task_id?: string }).task_id) : e.tool)
    return { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg7f3k2' } } as never
  })
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const title = (await ui.find({ type: 'Button', text: /Diff review/ } as never)) as { key: string }
  await ui.press({ key: title.key })
  const stop = (await ui.find({ type: 'Button', text: /Stop/ } as never)) as { key: string }
  await ui.press({ key: stop.key })
  const yes = (await ui.find({ type: 'Button', text: /Sure/ } as never)) as { key: string }
  await ui.press({ key: yes.key })
  expect(calls).toContain('stop:bg7f3k2')
  // No notice tells of a stop: the run is over at once, among the finished ones.
  expect(await drawnAs(ui)).toEqual([])
  await ui.press({ key: 'f-done' })
  expect(await drawnAs(ui)).toContain('r')
  expect(await ui.find({ type: 'Button', text: /Stop/ } as never)).toBeUndefined()
  await ui.unmount()
})

test('a foreground command the engine moved to the background is listed as one, a codex run still running, until a TaskStop ends it', async ($, on) => {
  on('tool.call', ($, e) => (e.tool === 'TaskStop'
    ? { result: { message: 'Stopped', task_id: (e as { task_id?: string }).task_id, task_type: 'local_bash' } }
    : { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg' + (e as { description?: string }).description!.length, timedOutAfterMs: 120000 } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'make test', description: 'Tests' })
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review' })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ type: 'Button', text: /Active 2/ } as never)).toBeDefined()
  expect(await drawnAs(ui)).toContain('r')
  expect(await ui.find({ type: 'Text', text: /exec · bg/ })).toBeDefined()
  // The session stops them itself, with no press here.
  await $.tool.call({ tool: 'TaskStop', task_id: 'bg5' })
  expect(await ui.find({ type: 'Button', text: /Active 1/ } as never)).toBeDefined()
  await $.tool.call({ tool: 'TaskStop', task_id: 'bg11' })
  expect(await ui.find({ type: 'Button', text: /Active 0/ } as never)).toBeDefined()
  expect(await drawnAs(ui)).toEqual([])
  await ui.unmount()
})

test('pinning marks the row with a star and offers to unpin', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const title = (await ui.find({ type: 'Button', text: /Diff review/ } as never)) as { key: string }
  await ui.press({ key: title.key })
  const pin = (await ui.find({ type: 'Button', text: /Pin/ } as never)) as { key: string }
  await ui.press({ key: pin.key })
  expect(await ui.find({ type: 'Text', text: /★/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: /Unpin/ } as never)).toBeDefined()
  await ui.unmount()
})

test('the language option switches the pane to Russian', { options: { language: 'ru' } }, async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ type: 'Button', text: /Завершённые/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: /Finished/ })).toBeUndefined()
  await ui.unmount()
})

test('hiding a root hides its whole tree, and a root folds and unfolds', async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'A1' }) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.agent.spawn({ prompt: 'audit', description: 'Geometry audit', subagentType: 'general-purpose' } as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true, agentId: 'A1' } as never)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    // The run is listed among the background commands too: that section folded, the agent rows alone are read.
    if (surface === 'desktop') await ui.press({ key: 'sh-fold' })
    // The fold toggle, by its key ('v' and the root's id): its glyph differs between surfaces and states.
    const foldKey = ((await ui.findAll({ type: 'Button' } as never)) as { key?: string }[]).find(b => /^v[A-Z]/.test(b.key ?? ''))!.key!
    await ui.press({ key: foldKey })
    expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeUndefined()
    await ui.press({ key: foldKey })
    expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const title = (await ui.find({ type: 'Button', text: /Geometry audit/ } as never)) as { key: string }
  await ui.press({ key: title.key })
  const hide = (await ui.find({ type: 'Button', text: /Hide/ } as never)) as { key: string }
  await ui.press({ key: hide.key })
  expect(await ui.find({ type: 'Text', text: /Geometry audit/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeUndefined()
  await ui.unmount()
})

test('the Claude counter switches Claude agents off and a second press brings them back', async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'A1' }) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.agent.spawn({ prompt: 'audit', description: 'Geometry audit', subagentType: 'general-purpose' } as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const claude = (await ui.find({ type: 'Button', key: 'cb-claude' } as never)) as { key: string }
  await ui.press({ key: claude.key })
  expect(await ui.find({ type: 'Text', text: /Geometry audit/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Diff review/ })).toBeDefined()
  await ui.press({ key: claude.key })
  expect(await ui.find({ type: 'Text', text: /Geometry audit/ })).toBeDefined()
  await ui.unmount()
})

test('the All scope reuses a fresh scan another chat left in the store', async ($, on) => {
  let runs = 0
  on('process.run', () => { runs++; return { value: { exitCode: 1, stdout: '', stderr: '' } } as never })
  const now = Date.now()
  mock.clock(on, { now })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], claude: [
    { path: '/p/s9.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 60e3).toISOString(), title: 'Shared scan row' },
  ] } } })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  await ui.press({ key: 's-all' })
  expect(await ui.find({ type: 'Text', text: /Shared scan row/ })).toBeDefined()
  expect(runs).toBe(0)
  await ui.unmount()
})

test("this chat's own session title stands out on a tint", async ($, on) => {
  // The session's own row is written at session start, which a test does not fire: add it to the next write.
  const main = { id: 'main', project: 'Proj', title: 'Main session', model: 'opus-5-5', family: 'claude', tokIn: 1, tokOut: 1, t0: Date.now() - 60e3, status: 'running', how: 'Claude Code CLI', sid: 'S1' }
  on('state.set', { plugin: 'agent-radar', key: 'agents' } as never, (($: unknown, e: { value: unknown[] }, next: (e: unknown) => unknown) =>
    next({ ...e, value: [main, ...e.value.filter(a => (a as { id: string }).id !== 'main')] })) as never)
  // A fresh All scan holding this session's journal and another chat's.
  mock.clock(on, { now: Date.now() })
  mock.store(on, { allScan: { v: 9, at: Date.now(), mins: 15, s: { codex: [], claude: [
    { path: '/p/S1.jsonl', mtime: Date.now(), tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date().toISOString(), title: 'Own journal row' },
    { path: '/p/S2.jsonl', mtime: Date.now(), tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date().toISOString(), title: 'Other chat row' },
  ] } } })
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    const tint = async (text: RegExp) => ((await ui.findAll({ type: 'Box', text } as never)) as { props: { backgroundColor?: string } }[]).map(x => x.props.backgroundColor).includes('#5aa9e640')
    expect(await tint(/^Main session$/)).toBe(true)
    expect(await tint(/^Diff review$/)).toBe(false)
    await ui.unmount()
  }
  // Among all sessions, the row read from this session's own journal.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  await ui.press({ key: 's-all' })
  const tint = async (text: RegExp) => ((await ui.findAll({ type: 'Box', text } as never)) as { props: { backgroundColor?: string } }[]).map(x => x.props.backgroundColor).includes('#5aa9e640')
  expect(await tint(/^Own journal row$/)).toBe(true)
  expect(await tint(/^Other chat row$/)).toBe(false)
  await ui.unmount()
})

test('a long list draws its newest rows and says how many older ones it left out', async ($, on) => {
  const now = Date.now()
  const old = Array.from({ length: 60 }, (_, i) => ({ id: 'cx:old' + i, parentId: 'main', project: 'Proj', title: 'Old run ' + i, model: 'gpt-6', family: 'codex', tokIn: 1, tokOut: 1, t0: now - 1e6, t1: now - i * 1e3, status: 'completed', how: 'codex exec' }))
  on('state.set', { plugin: 'agent-radar', key: 'agents' } as never, (($: unknown, e: { value: unknown[] }, next: (e: unknown) => unknown) =>
    next({ ...e, value: [...old, ...e.value.filter(a => !(a as { id: string }).id.startsWith('cx:old'))] })) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  // Any write of the list lays the sixty old runs in.
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review' })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    // Finished rows on: the switch is pressed once and stays for the second surface.
    if (surface === 'desktop') await ui.press({ key: 'f-done' })
    expect(await ui.find({ text: /Old run 0\b/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Old run 59\b/ } as never)).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^21 more finished/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a subagent quiet past the activity window waits for Finished, as among all sessions', async ($, on) => {
  const now = Date.now()
  const rows = [
    { id: 'A1', parentId: 'main', project: 'Proj', title: 'Quiet since yesterday', model: 'sonnet-5-5', family: 'claude', tokIn: 1, tokOut: 1, t0: now - 13 * 3600e3, status: 'waiting', how: 'Agent', stats: { lastAt: now - 13 * 3600e3 } },
    { id: 'A2', parentId: 'main', project: 'Proj', title: 'Busy a minute ago', model: 'sonnet-5-5', family: 'claude', tokIn: 1, tokOut: 1, t0: now - 3600e3, status: 'waiting', how: 'Agent', stats: { lastAt: now - 60e3 } },
  ]
  on('state.set', { plugin: 'agent-radar', key: 'agents' } as never, (($: unknown, e: { value: unknown[] }, next: (e: unknown) => unknown) =>
    next({ ...e, value: [...rows, ...e.value.filter(a => !['A1', 'A2'].includes((a as { id: string }).id))] })) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review' })
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ text: /Busy a minute ago/ } as never)).toBeDefined()
  expect(await ui.find({ text: /Quiet since yesterday/ } as never)).toBeUndefined()
  expect(await ui.find({ text: /This session/ } as never)).toBeDefined()
  await ui.press({ key: 'f-done' })
  expect(await ui.find({ text: /Quiet since yesterday/ } as never)).toBeDefined()
  await ui.unmount()
})

test("a narrowing pane shortens the background commands' switches rather than wrap them: no radio marks, a dot for the running ones, then the bare count of all", async ($, on) => {
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bgB1' } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'npm run build -- --watch', description: 'Watch the build', run_in_background: true })
  await $.tool.call({ tool: 'Bash', command: 'claude -p "summarize the log"', description: 'Headless summary', run_in_background: true })
  await $.tool.call({ tool: 'Monitor', command: 'tail -f server.log | grep ERROR', description: 'Errors in the server log', timeout_ms: 60000 } as never)
  // "Background" and its chevron take fourteen cells with the padding; the two Buttons the rest.
  for (const [surface, steps] of [
    ['terminal', [[41, '◉ Active 3', '○ All 3'], [40, 'Active 3', 'All 3'], [37, 'Active 3', 'All 3'], [36, '● 3', 'All 3'], [32, '● 3', 'All 3'], [31, '● 3', '3']]],
    ['desktop', [[36, '◉ Active 3', '○ All 3'], [35, 'Active 3', 'All 3'], [32, 'Active 3', 'All 3'], [31, '● 3', 'All 3'], [28, '● 3', 'All 3'], [27, '● 3', '3']]],
  ] as const) {
    for (const [bodyColumns, active, all] of steps) {
      const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
      const text = async (key: string) => ((await ui.find({ type: 'Button', key } as never)) as { text?: string } | undefined)?.text
      expect([await text('sh-active'), await text('sh-all')]).toEqual([active, all])
      // The chosen one stays primary without its mark.
      expect((await ui.find({ type: 'Button', key: 'sh-active' } as never))?.props).toMatchObject({ variant: 'primary' })
      await ui.unmount()
    }
  }
})

test('background commands list the running ones by default, agent launches under their mark, each opening its details', async ($, on) => {
  on('tool.call', ($, e) => ({ result: { stdout: '', stderr: '', interrupted: false, ...('run_in_background' in e && e.run_in_background ? { backgroundTaskId: 'bg' + e.tool_use_id } : {}) } }) as never)
  await $.tool.call({ tool: 'Bash', command: 'npm run build -- --watch', description: 'Watch the build', run_in_background: true })
  await $.tool.call({ tool: 'Bash', command: 'claude -p "summarize the log"', description: 'Headless summary', run_in_background: true })
  await $.tool.call({ tool: 'Bash', command: 'ls -la', description: 'List files' })
  await $.tool.call({ tool: 'Monitor', command: 'tail -f server.log | grep ERROR', description: 'Errors in the server log', timeout_ms: 60000 } as never)
  await $.tool.call({ tool: 'Bash', command: 'until curl -sf localhost:8080/health; do sleep 5; done', description: 'Wait until the server is up', run_in_background: true })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    expect(await ui.find({ text: /Active 4/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Watch the build/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Headless summary/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Errors in the server log/ } as never)).toBeDefined()
    expect(await ui.find({ text: /List files/ } as never)).toBeUndefined()
    if (surface === 'desktop') expect(await ui.find({ type: 'Svg', alt: 'claude' } as never)).toBeDefined()
    // A watch carries an eye on a desktop, as it looks for something, and a command that sleeps and checks until
    // something happens an hourglass; on the terminal a dotted circle and a clock face. The build has the prompt.
    const marks = (await ui.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt?: string; source: string } }[]
    if (surface === 'desktop') {
      expect(marks.some(m => m.props.alt === 'monitor' && m.props.source.includes(WATCH_MARK))).toBe(true)
      expect(marks.filter(m => m.props.alt === 'wait' && m.props.source.includes(WAIT_MARK)).length).toBe(1)
    } else for (const glyph of [/^⊙$/, /^◔$/, /^❯$/]) expect(await ui.find({ type: 'Text', text: glyph })).toBeDefined()
    const row = await ui.find({ type: 'Button', text: /Watch the build/ } as never)
    await ui.press({ key: (row as { key: string }).key })
    expect(await ui.find({ text: /npm run build -- --watch/ } as never)).toBeDefined()
    expect(await ui.find({ type: 'Button', text: /Stop/ } as never)).toBeDefined()
    await ui.press({ key: (row as { key: string }).key })
    await ui.unmount()
  }
  // Stopped after the confirming press: it leaves the running ones at once, with no notice of its end to wait for.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const press = async (text: RegExp) => ui.press({ key: ((await ui.find({ type: 'Button', text } as never)) as { key: string }).key })
  await press(/Watch the build/)
  await press(/Stop/)
  await press(/Sure\?/)
  expect(await ui.find({ text: /Active 3/ } as never)).toBeDefined()
  expect(await ui.find({ text: /Watch the build/ } as never)).toBeUndefined()
  await ui.unmount()
})

test('a chat Remote Control holds open stays listed under its own mark, past the row budget too', async ($, on) => {
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  const now = Date.now()
  const quiet = { tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 864e5).toISOString(), mtime: now - 3600e3 }
  mock.clock(on, { now })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], claude: [
    { ...quiet, path: '/p/R.jsonl', title: 'Held chat', entry: 'remote-control', live: true },
    { ...quiet, path: '/p/E.jsonl', title: 'Ended chat', entry: 'remote-control' },
    ...Array.from({ length: 50 }, (_, i) => ({ path: `/p/n${i}.jsonl`, mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 60e3).toISOString(), title: 'Newer ' + i })),
  ] } } })
  for (const [surface, bodyColumns] of [['desktop', 110], ['desktop', 40], ['terminal', 110]] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    await ui.press({ key: 's-all' })
    expect(await ui.find({ text: /Held chat/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Ended chat/ } as never)).toBeUndefined()
    // find() ignores alt, so the drawings are picked out by hand.
    const marks = (await ui.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt?: string; source: string } }[]
    if (surface === 'desktop') expect(marks.filter(m => m.props.alt === 'Remote Control' && m.props.source.includes(REMOTE_MARK)).length).toBe(1)
    // A card that narrow has no room for the launch after its cells: the mark beside the title says it alone.
    if (bodyColumns > 40) expect(await ui.find({ type: 'Text', text: /Remote Control/ })).toBeDefined()
    await ui.unmount()
  }
})

test('among all sessions a quiet session still heads its running subagent, so the subagent is never a root', async ($, on) => {
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  const now = Date.now()
  mock.clock(on, { now })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], claude: [
    { path: '/p/Q.jsonl', mtime: now - 40 * 60e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 3600e3).toISOString(), title: 'Quiet lead' },
    { path: '/p/Q/subagents/agent-b1.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 60e3).toISOString(), meta: { description: 'Busy helper' } },
  ] } } })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    await ui.press({ key: 's-all' })
    expect(await ui.find({ text: /Quiet lead/ } as never)).toBeDefined()
    expect(await ui.find({ text: /Busy helper/ } as never)).toBeDefined()
    // The terminal draws the nesting as a guide before the child's title.
    if (surface === 'terminal') expect(await ui.find({ type: 'Text', text: /└─ / })).toBeDefined()
    // The project header carries its folder mark in the project's color.
    expect(await ui.find(surface === 'desktop' ? { type: 'Svg', alt: 'proj' } as never : { type: 'Text', text: /^■$/ })).toBeDefined()
    await ui.unmount()
  }
})

// A session under a test clock: the folders in `disk` (a file's full path → size and time), the pane as `pane` says, the
// shared store, and every Python start in `runs`. The scanner answers with `scan`.
const DAY = '/h/.codex/sessions/2026/11/01'
const SID = 'S1'
const RECORDS = '/h/.claude/sessions'
const start = 1793500000000
function session(on: On) {
  const world = {
    disk: {} as Record<string, [number, number]>,
    pane: { id: 'agent-radar', title: 'Agent Radar', isShown: true, isFocused: false, isPlaced: true },
    runs: [] as string[][],
    lists: 0,
    statuses: 0,
    store: {} as Record<string, unknown>,
    gets: {} as Record<string, number>,
    scan: { codex: [], claude: [], dirs: [DAY], watch: [] } as Record<string, unknown>,
    kin: [] as unknown[],
    kinAgy: [] as unknown[],
    recs: [] as unknown[],
    modes: () => world.runs.map(r => r[0]!.split(':')[0]!),
    inputs: [] as string[],
    flags: [] as string[],
    surfaces: ['desktop'] as string[],
    line: undefined as string | undefined,
    uname: 'Darwin',
    env: { HOME: '/h' } as Record<string, string>,
    // Programs this machine lacks, the -c line of the last scan, every command run, and what went to the clipboard.
    missing: [] as string[],
    code: '',
    // Holds the shared scan back until it is let go, as gigabytes of journals do.
    hold: undefined as Promise<void> | undefined,
    argvs: [] as string[][],
    copied: [] as string[],
    // What the chats' processes say in their records, by file name, each with the time it was written; and the engine
    // of this one, which an older engine leaves out.
    records: {} as Record<string, [object, number]>,
    state: undefined as { status: string; waitingFor?: string } | undefined,
    reads: 0,
  }
  // On Windows the engine hands the hooks a resolved path (C:\h\...); the fake disk keeps the paths the mod asked for.
  const posix = (p: string) => p.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')
  const entry = (p: string) => ({ name: p.split('/').pop()!, kind: 'file', size: world.disk[p]![0], mtimeMs: world.disk[p]![1], isLink: false })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/x/Proj' }))
  on('session.id', () => ({ value: SID }))
  on('session.usage', () => ({ value: { context: { tokens: 10, window: 100 } } }) as never)
  on('command.register', () => ({ value: { command: 'agent-radar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [world.pane] }))
  on('ui.status', (_, e) => { world.statuses++; world.line = (e as { text?: string }).text; return { value: undefined } as never })
  on('session.surfaces', () => ({ value: world.surfaces }) as never)
  on('agent.list', () => ({ value: [] }))
  on('env.get', (_, e) => ({ value: world.env[e.name] }) as never)
  on('ui.copy', (_, e) => { world.copied.push((e as { text: string }).text); return { value: { isCopied: true } } as never })
  on('session.info', () => ({ value: { transcriptPath: '', state: world.state } }) as never)
  on('fs.read', (_, e) => {
    const p = posix((e as { path: string }).path), r = world.records[p.split('/').pop()!]
    if (p.startsWith(RECORDS)) world.reads++
    return { value: p.startsWith(RECORDS) ? JSON.stringify(r![0]) : '{"version":"1"}' } as never
  })
  on('store.get', (_, e) => { world.gets[e.key] = (world.gets[e.key] ?? 0) + 1; return { value: world.store[e.key] } })
  on('store.set', (_, e) => { world.store[e.key] = e.value; return { value: undefined } as never })
  on('fs.list', (_, e) => {
    const dir = posix((e as { path: string }).path)
    if (dir === RECORDS) return { value: Object.entries(world.records).map(([name, [r, mtimeMs]]) => ({ name, kind: 'file', size: JSON.stringify(r).length, mtimeMs, isLink: false })) } as never
    world.lists++
    if (dir !== DAY) throw new Error('ENOENT')
    return { value: Object.keys(world.disk).filter(p => p.startsWith(dir + '/')).map(entry) } as never
  })
  on('fs.stat', (_, e) => {
    const p = posix((e as { path: string }).path)
    if (!world.disk[p]) throw new Error('ENOENT')
    return { value: entry(p) } as never
  })
  on('process.run', async (_, e) => {
    const argv = (e as { argv: string[] }).argv
    if (argv[0] === 'uname') return { value: { exitCode: 0, stdout: world.uname, stderr: '' } } as never
    const code = argv.indexOf('-c')
    world.argvs.push(argv)
    if (world.missing.includes(argv[0]!)) throw new Error('ENOENT')
    world.code = argv[code + 1]!
    world.flags = argv.slice(1, code)
    world.runs.push(argv.slice(code + 2))
    world.inputs.push(String((e as { init?: { stdin?: string } }).init?.stdin))
    const mode = argv[code + 2]!
    if (mode === 'all') await world.hold
    const answer = mode === 'ended' ? { done: {}, at: {}, bg: [], recs: world.recs } : mode.startsWith('codex:') ? { codex: [], claude: world.kin, agy: world.kinAgy } : world.scan
    return { value: { exitCode: 0, stdout: JSON.stringify(answer), stderr: '' } } as never
  })
  return world
}
const START = { cwd: '/x/Proj', surface: 'desktop', isInteractive: true } as never

test('a quiet session starts Python for the shared scan once a minute, and for a new rollout within one beat', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  await $.session.start(START)
  // Load: the shared scan and one look back through the journal.
  await clock.advance(6000)
  expect(w.modes()).toEqual(['all', 'ended'])
  expect((w.store.allScan as { v: number }).v).toBe(9)
  await clock.advance(30000)
  expect(w.runs).toHaveLength(2)
  // A new rollout is read on its own at the next beat.
  const fresh = DAY + '/rollout-a.jsonl'
  w.disk[fresh] = [10, Date.now()]
  await clock.advance(3000)
  expect(w.runs.at(-1)).toEqual(['only', '5', fresh])
  // The minute since the last shared scan: a title, a new child, a rollout leaving the window.
  await clock.advance(24000)
  expect(w.modes().filter(m => m === 'all')).toHaveLength(2)
  await clock.advance(57000)
  expect(w.modes().filter(m => m === 'all')).toHaveLength(2)
  await clock.advance(3000)
  expect(w.modes().filter(m => m === 'all')).toHaveLength(3)
  expect(w.modes().filter(m => m === 'only')).toHaveLength(1)
})

test("another project's rollout is no reason to start Python; this project's is", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const rec = (name: string, cwd: string) => ({ path: `${DAY}/${name}`, id: name, cwd, mtime: Date.now(), tokIn: 1, tokOut: 1, model: 'gpt-6' })
  w.scan.codex = [rec('other.jsonl', '/x/Other'), rec('here.jsonl', '/x/Proj/sub')]
  w.disk[`${DAY}/other.jsonl`] = [1, Date.now()]
  w.disk[`${DAY}/here.jsonl`] = [1, Date.now()]
  await $.session.start(START)
  await clock.advance(9000)
  const before = w.runs.length
  w.disk[`${DAY}/other.jsonl`] = [2, Date.now()]
  await clock.advance(3000)
  expect(w.runs.length).toBe(before)
  w.disk[`${DAY}/here.jsonl`] = [2, Date.now()]
  await clock.advance(3000)
  expect(w.runs.at(-1)).toEqual(['only', '5', `${DAY}/here.jsonl`])
})

test('an unfinished rollout outside the day folders is read as it grows, and only then', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const old = '/h/.codex/sessions/2026/10/20/rollout-old.jsonl'
  w.disk[old] = [1, Date.now() - 3600e3]
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' } }) as never)
  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6 "Review the diff please"', description: 'Diff review', run_in_background: true })
  w.scan.codex = [{ path: old, id: 'T1', cwd: '/x/Proj', mtime: Date.now(), tokIn: 1, tokOut: 1, model: 'gpt-6', originator: 'codex_exec', t0: new Date().toISOString() }]
  await clock.advance(70000)
  const before = w.runs.length
  await clock.advance(9000)
  expect(w.runs.length).toBe(before)
  w.disk[old] = [2, Date.now()]
  await clock.advance(3000)
  expect(w.runs.at(-1)).toEqual(['only', '5', old])
})

test('a session nothing shows reads nothing, and one behind a tab looks every fifth beat while nothing goes on', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.pane = { ...w.pane, isPlaced: false, isShown: false }
  w.surfaces = []
  await $.session.start(START)
  await clock.advance(120000)
  expect(w.runs).toHaveLength(0)
  expect(w.lists).toBe(0)
  // Placed behind another pane: the disk is looked at every fifth beat.
  w.pane = { ...w.pane, isPlaced: true }
  await clock.advance(33000)
  expect(w.lists).toBeGreaterThan(0)
  expect(w.lists).toBeLessThanOrEqual(4)
  // Back on show: every beat.
  w.pane = { ...w.pane, isShown: true }
  const before = w.lists
  await clock.advance(15000)
  expect(w.lists - before).toBeGreaterThanOrEqual(5)
})

test('a terminal too narrow for the pane keeps its status line up to date', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } }) as never)
  w.pane = { ...w.pane, isPlaced: false, isShown: false }
  w.surfaces = ['terminal']
  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'codex exec -m gpt-6-astra "Review the diff please"', description: 'Diff review', run_in_background: true })
  await clock.advance(3000)
  expect(w.line).toBeDefined()
})

test('with nothing changed nothing is written, the status is not sent again, and an idle pane moves its clocks every fifth beat', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const writes: Record<string, number> = {}
  on('state.set', (($: unknown, e: { key: string }, next: (e: unknown) => unknown) => { writes[e.key] = (writes[e.key] ?? 0) + 1; return next(e) }) as never)
  await $.session.start(START)
  await clock.advance(12000)
  const agentsBefore = writes.agents ?? 0, tickBefore = writes.tick ?? 0, statusBefore = w.statuses
  await clock.advance(30000)
  expect(writes.agents ?? 0).toBe(agentsBefore)
  expect(w.statuses).toBe(statusBefore)
  expect((writes.tick ?? 0) - tickBefore).toBe(2)
})

test('closing the pane in another chat arrives within twelve seconds, and the store is asked no oftener', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  let closes = 0
  w.store.open = true
  on('ui.close', () => { closes++; return { value: undefined } as never })
  await $.session.start(START)
  await clock.advance(36000)
  w.gets.open = 0
  await clock.advance(36000)
  expect(w.gets.open).toBe(3)
  w.store.open = false
  await clock.advance(12000)
  expect(closes).toBe(1)
})

test("a chat reads another's fresh scan instead of making its own, and a stale one starts a scan the next chat honors", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.store.allScan = { v: 9, at: start + 2000, mins: 15, s: { codex: [], claude: [], dirs: [DAY] } }
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.modes()).toEqual(['ended'])
  // Past the minute, with another chat's mark just left: this one waits for it.
  await clock.advance(57000)
  w.store.scanning = clock.now()
  await clock.advance(3000)
  expect(w.modes()).toEqual(['ended'])
  await clock.advance(39000)
  expect(w.modes()).toEqual(['ended'])
  // That chat went away with its scan unmade: the mark runs out, and the next look scans.
  await clock.advance(6000)
  expect(w.modes()).toEqual(['ended', 'all'])
  expect((w.store.allScan as { at: number }).at).toBeGreaterThan(start + 60000)
})

test("a record of another version is left alone: its rows are not drawn and this chat's scan replaces it", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const old = { at: start, mins: 15, s: { codex: [], claude: [{ path: '/p/Z.jsonl', mtime: start, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(start).toISOString(), title: 'Old record row' }] } }
  w.store.allScan = old
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.modes()).toEqual(['all', 'ended'])
  expect((w.store.allScan as { v: number }).v).toBe(9)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  await ui.press({ key: 's-all' })
  expect(await ui.find({ text: /Old record row/ } as never)).toBeUndefined()
  await ui.unmount()
})

test('a change in a child session waits for a scan newer than itself, however fresh the last one was', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const kid = '/p/kid.jsonl'
  w.disk[kid] = [1, Date.now()]
  w.scan.claude = [{ path: kid, mtime: Date.now(), tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date().toISOString(), desktop: { id: 'local_k', kind: 'code', parent: SID } }]
  await $.session.start(START)
  await clock.advance(9000)
  const shared = () => w.modes().filter(m => m === 'all').length
  // Force a scan one beat before the change: at 60 s, then the change lands at 63 s.
  await clock.advance(54000)
  const before = shared()
  w.disk[kid] = [2, Date.now()]
  await clock.advance(3000)
  await clock.advance(3000)
  expect(shared()).toBeGreaterThan(before)
})

test('a scan that failed leaves the record as it was', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const kept = { v: 9, at: start - 3600e3, mins: 15, s: { codex: [], claude: [], dirs: [DAY] } }
  w.store.allScan = kept
  w.scan = {}
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.modes()).toContain('all')
  expect(w.store.allScan).toEqual(kept)
})

test('a scan that takes long or fails holds up nothing the engine tells, and is not started again beside itself', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  let go = () => {}
  w.hold = new Promise<void>(r => { go = r })
  w.scan.titles = { [SID]: 'Title from Desktop' }
  await $.session.start(START)
  await clock.advance(24000)
  expect(w.modes().filter(m => m === 'all')).toHaveLength(1)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  // The context's fill needs no scan, and neither does the load's look back, which is taken when it is in.
  expect(await ui.find({ type: 'Text', text: /^10%$/ })).toBeDefined()
  expect(w.modes()).toContain('ended')
  expect(await ui.find({ text: /Title from Desktop/ } as never)).toBeUndefined()
  go()
  await clock.advance(6000)
  expect(await ui.find({ text: /Title from Desktop/ } as never)).toBeDefined()
  // One that fails is not tried again at every look, by this chat or another.
  w.missing = ['python3']
  const tries = () => w.argvs.filter(a => a[0] === 'python3').length
  await clock.advance(60000)
  const before = tries()
  await clock.advance(39000)
  expect(tries() - before).toBeLessThanOrEqual(1)
  await ui.unmount()
})

test('a record with a journal not read to its end is gone on with in seconds, its context left out meanwhile', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const long = { path: '/p/long.jsonl', mtime: Date.now(), tokIn: 5, tokOut: 5, ctx: 50, ctxWindow: 100, cwd: '/x/Proj', t0: new Date().toISOString(), title: 'Long chat', desktop: { id: 'local_k', kind: 'code', parent: SID } }
  w.scan.claude = [{ ...long, more: true }]
  await $.session.start(START)
  await clock.advance(30000)
  const scans = () => w.modes().filter(m => m === 'all').length
  // Past 5 s means every second beat, in a session that asks for a scan a minute.
  expect(scans()).toBeGreaterThanOrEqual(4)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ text: /Long chat/ } as never)).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeUndefined()
  // What it was given goes back in with the next, which reads on from there.
  expect(w.inputs.at(-1)).toContain('"more":true')
  w.scan.claude = [long]
  await clock.advance(9000)
  expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeDefined()
  const done = scans()
  await clock.advance(48000)
  expect(scans()).toBe(done)
  await ui.unmount()
})

test('the All tab keeps the shared scan at 5 s while anything moves and 10 s while nothing does', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  await ui.press({ key: 's-all' })
  const scans = () => w.modes().filter(m => m === 'all').length
  const quiet = scans()
  await clock.advance(30000)
  // Beats fall every 3 s: past 10 s means every fourth.
  expect(scans() - quiet).toBeGreaterThanOrEqual(2)
  expect(scans() - quiet).toBeLessThanOrEqual(3)
  w.scan.claude = [{ path: '/p/M.jsonl', mtime: clock.now() + 120e3, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(start).toISOString() }]
  await clock.advance(12000)
  const moving = scans()
  await clock.advance(30000)
  // Past 5 s means every second beat.
  expect(scans() - moving).toBeGreaterThanOrEqual(4)
  await ui.unmount()
})

test("a chat that waits for its person is marked and named, counted in either tab, and shown alone by a press on the count", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on), now = Date.now()
  const chat = (id: string, title: string) => ({ path: `/p/${id}.jsonl`, mtime: now - 1800e3, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date(now - 48 * 3600e3).toISOString(), title, entry: 'claude-desktop' })
  w.scan.claude = [chat('ask', 'Migrate the schema'), chat('work', 'Long build'), { ...chat('x', ''), path: '/p/ask/subagents/agent-a.jsonl', mtime: now, over: false, meta: { description: 'Its helper' } }]
  w.scan.states = { ask: { is: 'waiting', at: now - 300e3, for: 'permission prompt' }, work: { is: 'busy', at: now - 960e3 } }
  w.state = { status: 'idle' }
  await $.session.start(START)
  await clock.advance(3000)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
    const titles = async () => ((await ui.findAll({ type: 'Button' } as never)) as { key?: string; text?: string }[]).filter(b => b.key?.startsWith('t')).map(b => b.text)
    const marks = async () => surface === 'desktop' ? ((await ui.findAll({ type: 'Svg' } as never)) as { props: { alt?: string } }[]).filter(m => m.props.alt === 'needs you').length
      : (await ui.findAll({ type: 'Text', text: /^\?$/ } as never) as unknown[]).length
    const count = async () => ((await ui.find({ type: 'Button', key: 'cb-asks' } as never)) as { text?: string } | undefined)?.text
    // Under this session, whose own rows wait for nobody: the count alone, with its mark.
    expect([await titles(), await count(), await marks()]).toEqual([['Main session'], '1 needs you', 1])
    // A press goes to that chat among all sessions, its row marked and named, with the minutes it has waited in amber.
    await ui.press({ key: 'cb-asks' })
    expect([await titles(), await count(), await marks()]).toEqual([['Migrate the schema'], '1 needs you', 2])
    expect(await ui.find({ type: 'Text', text: /^ needs you $/ })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^5m$/ }))?.props).toMatchObject({ color: '#e8b23a', bold: true })
    expect((await ui.find({ type: 'Button', key: 's-all' } as never))?.props).toMatchObject({ variant: 'primary' })
    // Its details say what for, and how long ago the chat began.
    await ui.press({ key: 't/p/ask.jsonl' })
    expect([!!(await ui.find({ type: 'Text', text: /^a permission$/ })), !!(await ui.find({ type: 'Text', text: /^2d0h ago$/ }))]).toEqual([true, true])
    await ui.press({ key: 't/p/ask.jsonl' })
    // Pressed again, the rest are back: a chat at work through a long call for 16 minutes, however quiet, and the agent.
    await ui.press({ key: 'cb-asks' })
    expect([(await titles()).sort(), !!(await ui.find({ type: 'Text', text: /^16m$/ }))]).toEqual([['Its helper', 'Long build', 'Migrate the schema'], true])
    // Its project's pill has it in amber.
    const pill = surface === 'desktop' ? ((await ui.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt?: string; source: string } }[]).find(m => m.props.alt === 'claude 2/3')?.props.source.match(/#e8b23a/g)?.length
      : (await ui.findAll({ type: 'Text', text: /^■$/ } as never) as { props: { color?: string } }[]).filter(m => m.props.color === '#e8b23a').length
    expect(pill).toBe(1)
    // The running ones and the waiting ones are a choice of one, and a tab opens whole, pressed anew as well.
    await ui.press({ key: 'cb-running' })
    expect((await titles()).sort()).toEqual(['Its helper', 'Long build', 'Migrate the schema'])
    await ui.press({ key: 'cb-asks' })
    expect(await titles()).toEqual(['Migrate the schema'])
    await ui.press({ key: 's-all' })
    expect(await titles()).toHaveLength(3)
    await ui.press({ key: 'cb-asks' })
    await ui.press({ key: 's-proj' })
    await ui.press({ key: 's-all' })
    expect(await titles()).toHaveLength(3)
    // A folded root does not hide one that waits under it from who asks for them.
    const root = ((await ui.findAll({ type: 'Button' } as never)) as { key?: string }[]).find(b => b.key?.startsWith('v'))!.key!
    await ui.press({ key: root })
    expect((await titles()).sort()).toEqual(['Long build', 'Migrate the schema'])
    w.scan.states = { ...(w.scan.states as object), ask: { is: 'busy', at: now } }
    w.scan.claude = [...(w.scan.claude as object[]), chat('kid', 'Started by it')].map(r => ((r as { path: string }).path === '/p/kid.jsonl' ? { ...r, by: 'ask', up: true } : r))
    Object.assign(w.scan.states as object, { kid: { is: 'waiting', at: now } })
    await clock.advance(12000)
    expect((await titles()).sort()).toEqual(['Long build', 'Migrate the schema'])
    await ui.press({ key: 'cb-asks' })
    expect(await titles()).toEqual(['Migrate the schema', 'Started by it'])
    // As it was, for the other surface.
    w.scan.states = { ask: { is: 'waiting', at: now - 300e3, for: 'permission prompt' }, work: { is: 'busy', at: now - 960e3 } }
    w.scan.claude = (w.scan.claude as { path: string }[]).filter(r => r.path !== '/p/kid.jsonl')
    await ui.press({ key: 's-all' })
    await ui.press({ key: root })
    await clock.advance(12000)
    await ui.press({ key: 's-proj' })
    await ui.unmount()
  }
  // Answered, it leaves the count, and the list of those that wait says so rather than seem to load.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  await ui.press({ key: 'cb-asks' })
  w.scan.states = { ask: { is: 'busy', at: Date.now() } }
  await clock.advance(12000)
  expect([((await ui.find({ type: 'Button', key: 'cb-asks' } as never)) as { text?: string } | undefined)?.text, !!(await ui.find({ type: 'Text', text: /^No chat needs you\.$/ }))]).toEqual(['0 need you', true])
  await ui.press({ key: 'cb-asks' })
  expect(await ui.find({ type: 'Button', key: 'cb-asks' } as never)).toBeUndefined()
  await ui.unmount()
})

test('a narrowing pane drops the words beside a waiting chat before its title gives way, then those of the count, and at last the running count', async ($, on) => {
  const now = Date.now()
  mock.clock(on, { now })
  const rec = (path: string, more = {}) => ({ path, mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', model: 'm', t0: new Date(now - 60e3).toISOString(), ...more })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { claude: [rec('/p/s9.jsonl')], codex: [rec('/c/r.jsonl', { id: 'C1' })], states: { s9: { is: 'waiting', at: now } },
    agy: [rec('/h/.gemini/antigravity-cli/brain/R1/.system_generated/logs/transcript.jsonl', { id: 'R1', up: true, busy: true })] } } })
  // The count of those that wait takes 14 cells more on the terminal with its words, 4 without: 69 whole, 54 with no
  // words, 46 by the marks and 40 with no checkboxes; past that the running count goes, and 35 do.
  const steps = [[69, '2 Work', '1 needs you', '☑ 1', 'r'], [68, '2', '1', '☑ 1', 'r'], [45, '2', '1', '1', 'c'], [40, '2', '1', '1', 'c'], [39, undefined, '1', '1', 'c']] as const
  for (const [bodyColumns, work, wait, count, drawn] of steps) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'terminal', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    await ui.press({ key: 's-all' })
    const text = async (key: string) => ((await ui.find({ type: 'Button', key } as never)) as { text?: string } | undefined)?.text
    expect([await text('cb-running'), await text('cb-asks'), await text('cb-agy'), !!(await ui.find({ type: 'Box', key: drawn + '/p/s9.jsonl' } as never))]).toEqual([work, wait, count, true])
    await ui.unmount()
  }
  // The words need twelve cells beside a title of twelve, in a row of one line and in a card.
  for (const [surface, bodyColumns, words] of [['terminal', 68, true], ['terminal', 67, false], ['desktop', 63, true], ['desktop', 62, false], ['terminal', 32, true], ['terminal', 31, false], ['desktop', 32, true], ['desktop', 31, false]] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    await ui.press({ key: 's-all' })
    expect([surface, bodyColumns, !!(await ui.find({ type: 'Text', text: /^ needs you $/ }))]).toEqual([surface, bodyColumns, words])
    await ui.unmount()
  }
})

test('beside a longer title the words cut it on a desktop, and wait for the whole of it on the terminal, which would wrap it', async ($, on) => {
  const now = Date.now()
  mock.clock(on, { now })
  mock.store(on, { allScan: { v: 9, at: now, mins: 15, s: { codex: [], states: { s8: { is: 'waiting', at: now } },
    claude: [{ path: '/p/s8.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', model: 'm', t0: new Date(now - 60e3).toISOString(), title: 'A title of thirty-two cells wide' }] } } })
  for (const [surface, bodyColumns, words] of [['desktop', 96, true], ['terminal', 120, true], ['terminal', 119, false]] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    await ui.press({ key: 's-all' })
    expect([surface, bodyColumns, !!(await ui.find({ type: 'Text', text: /^ needs you $/ }))]).toEqual([surface, bodyColumns, words])
    await ui.unmount()
  }
})

test("a chat's record that says something new brings the next scan in seconds, if this list draws the chat or it began or ceased to wait for its person", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const says = (name: string, sessionId: string, status: string) => { w.records[name] = [{ sessionId, status }, Date.now()] }
  const chat = (id: string, more = {}) => ({ path: `/p/${id}.jsonl`, mtime: Date.now() - 1800e3, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date(start).toISOString(), title: id, ...more })
  // Every scan reads what the records say at the time.
  const world = () => { w.scan.states = Object.fromEntries(Object.values(w.records).map(([r]) => [(r as { sessionId: string }).sessionId, { is: (r as { status: string }).status, at: Date.now() }])) }
  w.scan.claude = [chat('kid', { desktop: { id: 'local_k', kind: 'code', parent: SID } }), chat('far')]
  says('1.json', 'kid', 'busy'), says('2.json', 'far', 'busy'), says('3.json', SID, 'idle')
  world()
  await $.session.start(START)
  await clock.advance(12000)
  const shared = () => w.modes().filter(m => m === 'all').length
  const after = async (name: string, sid: string, status: string) => {
    const before = shared()
    says(name, sid, status), world()
    await clock.advance(9000)
    return shared() - before
  }
  // The same word again, or a stranger's at work or done: no reason. Each record is read once for each change.
  const reads = w.reads
  expect([await after('1.json', 'kid', 'busy'), await after('2.json', 'far', 'idle'), w.reads - reads]).toEqual([0, 0, 2])
  expect(await after('2.json', 'far', 'waiting')).toBe(1)
  expect(await after('2.json', 'far', 'busy')).toBe(1)
  expect(await after('1.json', 'kid', 'idle')).toBe(1)
})

test("this session's row and its status line go by the engine: at work while its agents are, waiting for its person, idle", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.scan.claude = [{ path: '/p/kid.jsonl', mtime: Date.now(), tokIn: 900, tokOut: 100, cwd: '/x/Other', t0: new Date(start).toISOString(), title: 'Kid', desktop: { id: 'local_k', kind: 'code', parent: SID } }]
  // The scan has this chat's own journal too, and an older word of it: the count takes the engine's.
  w.scan.claude = [...(w.scan.claude as object[]), { path: `/p/${SID}.jsonl`, mtime: Date.now(), tokIn: 0, tokOut: 0, cwd: '/x/Proj', t0: new Date(start).toISOString() }]
  w.scan.states = { kid: { is: 'waiting', at: start }, [SID]: { is: 'waiting', at: start } }
  w.state = { status: 'busy' }
  await $.session.start(START)
  await clock.advance(6000)
  // The child that waits is told in the status line too.
  expect(w.line).toBe('Agents: 1 needs you · 1k tok.')
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'terminal', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const own = async () => ((await ui.find({ type: 'Box', key: 'rmain' } as never)) as { children?: unknown[] })
  expect(((await ui.find({ type: 'Button', key: 'cb-asks' } as never)) as { text?: string }).text).toBe('1 needs you')
  const dot = async () => JSON.stringify((await own()).children?.[0]).match(/"color":"(#\w+)".*?"([●?])"/)?.slice(1)
  expect(await dot()).toEqual(['#3fcf7f', '●'])
  // Its turn over, its background agent still at work: the engine's word stands.
  await $.turn.complete({ isAborted: false } as never).catch(() => undefined)
  expect(await dot()).toEqual(['#3fcf7f', '●'])
  w.state = { status: 'waiting', waitingFor: 'input needed' }
  await clock.advance(3000)
  expect([await dot(), ((await ui.find({ type: 'Button', key: 'cb-asks' } as never)) as { text?: string }).text]).toEqual([['#e8b23a', '?'], '2 need you'])
  w.state = { status: 'idle' }
  await clock.advance(3000)
  expect(await dot()).toEqual(['#6c7284', '●'])
  await ui.unmount()
})

test("this session's tab is drawn from the shared scan: its child session, its title, a run in its project", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  const now = Date.now()
  w.scan = {
    dirs: [DAY], watch: [], titles: { [SID]: 'Title from Desktop' },
    claude: [
      { path: '/p/kid.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date(now - 60e3).toISOString(), title: 'Started from here', entry: 'claude-desktop', desktop: { id: 'local_k', kind: 'code', parent: SID } },
      { path: '/p/stranger.jsonl', mtime: now, tokIn: 1, tokOut: 1, cwd: '/x/Proj', t0: new Date(now - 60e3).toISOString(), title: 'Some other chat' },
    ],
    codex: [{ path: `${DAY}/run.jsonl`, id: 'T1', cwd: '/x/Proj', mtime: now, tokIn: 5, tokOut: 2, t0: new Date(now - 60e3).toISOString(), originator: 'Codex Desktop', model: 'gpt-6', title: 'A run in this project' }],
  }
  await $.session.start(START)
  await clock.advance(3000)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ text: /Title from Desktop/ } as never)).toBeDefined()
  expect(await ui.find({ text: /Started from here/ } as never)).toBeDefined()
  expect(await ui.find({ text: /A run in this project/ } as never)).toBeDefined()
  expect(await ui.find({ text: /Some other chat/ } as never)).toBeUndefined()
  await ui.unmount()
})

test("a chat this session's shell started sits under it with a terminal's mark, named by its command, which turns into an agent launch", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bgL1' } }) as never)
  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'python launcher.py start --cwd /x/Tool', description: 'Executor round', run_in_background: true })
  // Its journal began a second later; quiet for minutes since, while its process is at work. The shell it descends
  // from began the second the command went out, which is what names it; a subagent of its own hangs under it.
  w.scan.claude = [
    { path: '/p/run.jsonl', mtime: Date.now() - 300e3, tokIn: 5, tokOut: 2, cwd: '/x/Tool', t0: new Date(Date.now() + 1000).toISOString(), entry: 'claude-desktop', model: 'claude-opus-5-5', by: SID, up: true, shellAt: Math.floor(Date.now() / 1000) },
    { path: '/p/run/subagents/agent-a1.jsonl', mtime: Date.now(), tokIn: 1, tokOut: 1, cwd: '/x/Tool', t0: new Date(Date.now() + 2000).toISOString(), model: 'claude-opus-5-5', meta: { description: 'Helper of the run' } },
  ]
  w.scan.states = { run: { is: 'busy' } }
  await clock.advance(3000)
  for (const [surface, bodyColumns] of [['desktop', 80], ['terminal', 80], ['desktop', 110]] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
    expect(await ui.find({ type: 'Button', text: /^Executor round$/ } as never)).toBeDefined()
    // find() ignores alt, so the drawings are picked out by hand: the terminal beside its title, or in the launch column.
    const marks = (await ui.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt?: string; source: string } }[]
    if (surface === 'desktop') expect(marks.filter(m => m.props.alt === 'shell · bg' && m.props.source.includes(TERM_MARK)).length).toBe(1)
    else expect(await ui.find({ type: 'Text', text: /^>_$/ })).toBeDefined()
    if (bodyColumns > 96) expect(await ui.find({ type: 'Text', text: /^shell · bg$/ })).toBeDefined()
    // The command that started it carries Claude's mark among the background commands.
    if (surface === 'desktop') expect(marks.some(m => m.props.alt === 'claude')).toBe(true)
    await ui.unmount()
  }
  // Running, under this session; its Stop ends the command that started it.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'terminal', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ type: 'Text', text: /└─ / })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^   └─ $/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: /^Helper of the run$/ } as never)).toBeDefined()
  await ui.press({ key: ((await ui.find({ type: 'Button', text: /^Executor round$/ } as never)) as { key: string }).key })
  expect(await ui.find({ type: 'Text', text: /running/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: /Stop/ } as never)).toBeDefined()
  await ui.unmount()
})

test("a run of agy this session's shell started has its family's mark, counter and pill, its command's name, and opens in its own CLI", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bgA1' } }) as never)
  const mount = (surface: 'desktop' | 'terminal', bodyColumns: number) =>
    $.ui.mount({ plugin: 'agent-radar', surface, component: 'Pane', requestId: 'agent-radar', props: { bodyColumns } as never })
  await $.session.start(START)
  // A list with none of the family has no counter for it.
  let ui = await mount('desktop', 110)
  expect(await ui.find({ type: 'Button', key: 'cb-codex' } as never)).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'cb-agy' } as never)).toBeUndefined()
  await ui.unmount()
  await $.tool.call({ tool: 'Bash', command: 'python roles.py review', description: 'Review round', run_in_background: true })
  const dir = '/h/.gemini/antigravity-cli', log = dir + '/log/cli-20261101_101010.log'
  w.scan.agy = [{
    path: dir + '/brain/R1/.system_generated/logs/transcript.jsonl', id: 'R1', log, mtime: Date.now(), tokIn: 900, tokOut: 100, reasoning: 60, ctx: 256_000, ctxWindow: 512_000,
    cwd: '/x/Tool', t0: new Date(Date.now() + 1000).toISOString(), title: 'Role: reviewer', model: 'gemini-4-neon', effort: 'xhigh', by: SID, busy: true, up: true, shellAt: Math.floor(Date.now() / 1000),
  }]
  w.disk[log] = [1, start]
  await clock.advance(3000)
  ui = await mount('desktop', 110)
  const marks = async () => ((await ui.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt?: string; source: string } }[]).filter(m => m.props.source.includes(AGY_MARK))
  // In the launch column and beside the command that started it.
  expect((await marks()).map(m => m.props.alt)).toEqual(['agy', 'agy'])
  for (const text of [/^Agy$/, /^ neon-4 $/, /^CLI · bg$/, /^50%$/, /^60%$/]) expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await ui.press({ key: 'cb-agy' })
  expect(await ui.find({ type: 'Text', text: /^ neon-4 $/ })).toBeUndefined()
  await ui.press({ key: 'cb-agy' })
  await ui.press({ key: ((await ui.findAll({ type: 'Button', text: /^Review round$/ } as never)) as unknown as { key: string }[])[0]!.key })
  expect(await ui.find({ type: 'Button', text: /Stop/ } as never)).toBeDefined()
  await ui.press({ key: ((await ui.find({ type: 'Button', text: /CLI$/ } as never)) as { key: string }).key })
  expect(w.argvs.find(a => a[0] === 'osascript')!.join(' ')).toContain("cd '/x/Tool' && agy --conversation 'R1'")
  // Its log's last lines, written as it ends, call for a scan at once rather than within a minute.
  const scans = () => w.modes().filter(m => m === 'all').length
  await clock.advance(6000)
  const before = scans()
  await clock.advance(6000)
  expect(scans()).toBe(before)
  w.disk[log] = [2, start + 1]
  await clock.advance(6000)
  expect(scans()).toBe(before + 1)
  await ui.press({ key: 's-all' })
  expect((await marks()).map(m => m.props.alt)).toContain('agy 1/1')
  await ui.unmount()
  // Under this session's own row. In text its mark is a triangle: the command's, and the counter's, which has no room
  // for the name there.
  ui = await mount('terminal', 34)
  await ui.press({ key: 's-proj' })
  expect(await ui.find({ type: 'Text', text: /^└─ $/ })).toBeDefined()
  expect((await ui.findAll({ type: 'Text', text: /^▲$/ })).length).toBe(2)
  await ui.unmount()
})

test("this session's row takes its thinking from its journal in the shared scan, and the context's write keeps it", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.scan.claude = [{ path: `/h/.claude/projects/-x-Proj/${SID}.jsonl`, mtime: Date.now(), tokIn: 10, tokOut: 400, reasoning: 100, cwd: '/x/Proj', t0: new Date(Date.now() - 60e3).toISOString() }]
  await $.session.start(START)
  await clock.advance(3000)
  // The pane opens on this session's details.
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ type: 'Text', text: /^Thinking 100 · 25% of output$/ })).toBeDefined()
  // And in its THKG cell; its tokens are the journal's too, the hooks having counted none.
  expect(await ui.find({ type: 'Text', text: /^25%$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Tokens 410$/ })).toBeDefined()
  await ui.unmount()
})

test("a resumed session's row counts its whole journal, which the load reads back, not only what the hooks saw since", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  // Quiet past the shared window, so only the load's own look back reads it; the hooks have seen no reply yet.
  w.recs = [{ path: `/h/.claude/projects/-x-Proj/${SID}.jsonl`, mtime: Date.now() - 86400e3, tokIn: 900_000, tokOut: 40_000, cacheRead: 800_000, cacheWrite: 50_000, model: 'claude-opus-5-5', effort: 'high', cwd: '/x/Proj' }]
  await $.session.start(START)
  await clock.advance(3000)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(await ui.find({ type: 'Text', text: /^Tokens 940k$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ opus-5-5 $/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Total $/ })).toBeDefined()
  await ui.unmount()
})

test('with Finished on, a session and a run of agy this one started that went quiet past the shared window are still listed', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.kin = [{ path: '/p/kid.jsonl', mtime: Date.now() - 86400e3, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date(Date.now() - 2 * 86400e3).toISOString(), title: 'Quiet since yesterday', entry: 'claude-desktop', desktop: { id: 'local_k', kind: 'code', parent: SID } }]
  w.kinAgy = [{ path: '/h/.gemini/antigravity-cli/brain/R0/.system_generated/logs/transcript.jsonl', id: 'R0', mtime: Date.now() - 3600e3, tokIn: 1, tokOut: 1, cwd: '/x/Other', t0: new Date(Date.now() - 7200e3).toISOString(), title: 'Reviewed an hour ago', model: 'gemini-4-neon', over: true, up: false, by: SID }]
  await $.session.start(START)
  await clock.advance(3000)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  expect(w.modes()).not.toContain('codex')
  await ui.press({ key: 'f-done' })
  await clock.advance(3000)
  expect(w.modes().filter(m => m === 'codex')).toHaveLength(1)
  expect(await ui.find({ text: /Quiet since yesterday/ } as never)).toBeDefined()
  expect(await ui.find({ text: /Reviewed an hour ago/ } as never)).toBeDefined()
  await clock.advance(30000)
  expect(w.modes().filter(m => m === 'codex')).toHaveLength(1)
  await ui.unmount()
})

test('a scan runs isolated, and on a Mac with a folder for the bytecode the system Python cannot keep beside its library', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.flags).toEqual(['-I', '-S', '-X', 'pycache_prefix=/h/Library/Caches/agent-radar'])
})

test('elsewhere a scan needs no such folder', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.uname = 'Linux'
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.flags).toEqual(['-I', '-S'])
})

test('on Windows the script comes in on stdin ahead of the last scan, the command line being too short for it, and the py launcher stands in for a missing python', async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.env = { OS: 'Windows_NT', HOME: 'C:\\Users\\u' }
  w.missing = ['python']
  await $.session.start(START)
  await clock.advance(6000)
  expect(w.flags).toEqual(['-3', '-I', '-S'])
  expect(w.code).toBe(BOOT)
  const input = w.inputs.at(-1)!
  expect(input.slice(0, input.indexOf('\0'))).toBe(SCAN_PY)
  expect(typeof JSON.parse(input.slice(input.indexOf('\0') + 1))).toBe('object')
  // The journal the mod names takes / like the scanner's paths.
  expect(w.runs.find(r => r[0] === 'ended')?.[2]).toBe(`C:/Users/u/.claude/projects/-x-Proj/${SID}.jsonl`)
})

test("on Windows Logs selects the journal in Explorer under USERPROFILE, Folder takes Windows' separators, and CLI opens Windows Terminal or copies PowerShell's words", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  // HOME set elsewhere, as MSYS or a roaming profile may: Claude Code keeps its journals under USERPROFILE.
  w.env = { OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\u', HOME: 'H:\\' }
  await $.session.start(START)
  await clock.advance(3000)
  const ui = await $.ui.mount({ plugin: 'agent-radar', surface: 'desktop', component: 'Pane', requestId: 'agent-radar', props: { bodyColumns: 110 } as never })
  const press = async (label: RegExp) => {
    await ui.press({ key: ((await ui.find({ type: 'Button', text: label } as never)) as { key: string }).key })
    await clock.advance(0)
  }
  await press(/Logs/)
  expect(w.argvs.at(-1)).toEqual(['explorer', `/select,C:\\Users\\u\\.claude\\projects\\-x-Proj\\${SID}.jsonl`])
  await press(/Folder/)
  expect(w.argvs.at(-1)).toEqual(['rundll32', 'url.dll,FileProtocolHandler', '\\x\\Proj'])
  await press(/CLI/)
  expect(w.argvs.at(-1)).toEqual(['wt', '-d', '\\x\\Proj', 'powershell', '-NoExit', '-Command', `claude --resume '${SID}'`])
  w.missing = ['wt']
  await press(/CLI/)
  expect(w.copied.at(-1)).toBe(`cd '/x/Proj'; claude --resume '${SID}'`)
  await ui.unmount()
})

test("what the scan said of Desktop's records stays with this chat, for the next scan and out of the store", async ($, on) => {
  const clock = mock.clock(on, { now: start })
  const w = session(on)
  w.scan.records = { '/d/local_1.json': { mtime: 1, size: 2 } }
  await $.session.start(START)
  await clock.advance(3000)
  expect(w.modes()).toContain('all')
  expect(JSON.stringify(w.store.allScan)).not.toContain('local_1')
  w.disk[DAY + '/rollout-b.jsonl'] = [10, Date.now()]
  await clock.advance(3000)
  // The rollouts' own read opens no record.
  expect(w.modes().at(-1)).toBe('only')
  expect(w.inputs.at(-1)).not.toContain('local_1')
  await clock.advance(60000)
  expect(w.modes().at(-1)).toBe('all')
  expect(w.inputs.at(-1)).toContain('local_1')
})
