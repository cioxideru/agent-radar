import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agent, Shell, Stats, View } from '../types'
import { AGY_MARK, ASK_MARK, chip, CLAUDE_MARK, CODEX_MARK, folderMark, meter, projectColor, REMOTE_MARK, sparkline, stackBar, TERM_MARK, WAIT_MARK, WATCH_MARK } from './charts'
import { STRINGS, type Lang, type Strings } from './i18n'
import { SCAN_PY } from './scan'

type $ = EngineInterface
type Family = Agent['family']
// dirs: the folders a new rollout lands in; watch: the folders of Desktop's records; titles: Desktop's title of each
// live session, by its id; repos: the repository of each listed folder that is a git worktree; agy: Antigravity's
// conversations, its CLI's and its app's.
// records: what Desktop's records say, which the next scan need not read again; it stays with this chat, out of the store.
// spawned: each chat another chat's shell started → [that chat, when last seen alive, when the shell that started it
// began], kept a day by the scans. kept: long journals gone quiet, as read, so they are read on when they grow again.
// states: what each living chat's process says it is doing, by the chat's id.
type Scan = { states?: Record<string, State>; codex: Rec[]; claude: Rec[]; agy?: Rec[]; kept?: Rec[]; title?: string; dirs?: string[]; watch?: string[]; titles?: Record<string, string>; repos?: Record<string, string>; spawned?: Record<string, [string, number, (number | null)?]>; records?: unknown }
// In the engine's words: busy, idle, or waiting for its person (`for` says for what), and since when.
type State = { is: string; at?: number | null; for?: string | null }
// The machine-wide scan both tabs draw from, as it lies in the shared store. `v` tells this shape: a chat still on an
// older mod writes none, a newer one another number, and each scans for itself rather than read the other's.
type Shared = { v: number; at: number; mins: number; s: Scan }
const SCHEMA = 9
type Rec = {
  // more: the scan's time was up before this journal's end, so its counts are short and the next scan goes on.
  path: string; mtime: number; size?: number; more?: boolean; tokIn: number; tokOut: number; cwd?: string; t0?: string
  model?: string; effort?: string; title?: string
  originator?: string
  // Whether its last turn is over, and stopped rather than finished; when that turn began, where the journal tells.
  over?: boolean; cut?: boolean; turn?: string | null
  // A subagent's record beside its journal; `parentAgentId` when another agent spawned it, not the session.
  // live: a chat claude remote-control holds open, listed however long it has been quiet.
  // by: the chat whose shell started this one (its process descends from that chat's); up: its process lives; busy: a
  // run of agy's is at work; shellAt: when the shell that started it began, in seconds.
  by?: string | null; busy?: boolean; up?: boolean; shellAt?: number | null
  entry?: string; live?: boolean; meta?: { description?: string; agentType?: string; requestShape?: string; parentAgentId?: string } | null
  // The `codex exec` and `agy` calls a Claude journal made: the scanner's own, carried so a cached journal still pairs its runs.
  launches?: unknown[]
  launch?: { path: string; cmd: string; title?: string; bg: boolean }
  id?: string; parent?: string; kind?: string
  // Antigravity's: as which agent another conversation started it, and the log of the living run that has it open.
  agent?: string; log?: string | null
  desktop?: { id: string; kind: 'code' | 'work'; cwd?: string; title?: string; parent?: string } | null
  requests?: number; turns?: number; cacheRead?: number; cacheWrite?: number; reasoning?: number; ctx?: number
  ctxWindow?: number; limitPct?: number; limitWindow?: number; branch?: string; tools?: [string, number][]; series?: number[]
}

const PANE = 'agent-radar'
const agents = atom({ plugin: 'agent-radar', key: 'agents' } as const, [] as Agent[])
const others = atom({ plugin: 'agent-radar', key: 'others' } as const, [] as Agent[])
const viewA = atom({ plugin: 'agent-radar', key: 'view' } as const, { scope: 'proj', showDone: false } as View)
const tick = atom({ plugin: 'agent-radar', key: 'tick' } as const, 0)
const shells = atom({ plugin: 'agent-radar', key: 'shells' } as const, [] as Shell[])
const asks = atom({ plugin: 'agent-radar', key: 'asks' } as const, [] as string[])

const CODEX = /(^|[\s;&|(])codex\s+(exec|e)\b/
// A headless run of agy, not its other subcommands.
const AGY = /(^|[\s;&|(/])agy\s([^|;&]*\s)?(-p|--print|--prompt|--(in|out)put-format)\b/
// A headless Claude run is an agent too, not a shell command to list.
// A command that waits for something: a loop that sleeps between looks, a bare sleep, a tool's own poll or wait.
const WAITS = /\b(while|until)\b[\s\S]*\bsleep\b|(^|[\s;&|(])sleep\s+\d|\s(poll|wait|watch)(\s|$)/
const CLAUDE_P = /(^|[\s;&|(])claude\s+(.*\s)?(-p|--print)\b/
// ponytail: the newest few are kept; past the budget the oldest ended ones go first, then running ones.
const MAX_SHELLS = 20
const ENDED = new Set(['completed', 'failed', 'killed'])
// Minutes since its last activity a row still counts as current, in both scopes; "Finished" shows the rest.
const ACTIVE_MIN = 15
// How far back this session's own scan looks.
const PROJ_MIN = 5
// ponytail: a fixed row budget (30 drew, 89 did not); pages or a "show more" if people want the old ones back.
const MAX_ROWS = 40
// ultra is above max, for when a model offers it; the engine knows low to max.
const EFF = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
// low → ultra: white, yellow, green, blue, purple, rose.
const EFF_COLOR = ['#e7e9ef', '#e8b23a', '#3fcf7f', '#5aa9e6', '#a98bf0', '#ff4d8d']
// Each level's code for a narrowed pane, two characters at most, the width of its column.
const EFF_CODE = ['Lw', 'Md', 'Hi', 'xH', 'Mx', 'U']
// Each level's name, written over its squares in a wide row.
const EFF_NAME = ['Low', 'Medium', 'High', 'xHigh', 'Max', 'Ultra']
// An effort's place in EFF, -1 for none or a level not known here; ultracode is ultra by another name.
const effIndex = (effort?: string) => EFF.indexOf(effort === 'ultracode' ? 'ultra' : effort ?? '')
const HOW: Record<string, string> = {
  'claude-desktop': 'Claude Desktop', cli: 'Claude Code CLI', 'remote-control': 'Remote Control', 'sdk-ts': 'Agent SDK', 'sdk-py': 'Agent SDK',
  codex_exec: 'codex exec', 'Codex Desktop': 'Codex Desktop',
}

let root = ''
// This session's project: its folder's name, or its repository's once a scan has found the folder to be a worktree.
let here = ''
// The pane's texts, picked by the `language` option when the module loads.
let t: Strings = STRINGS.en
// The families in the pane's order, by the names their counters carry; Antigravity goes by its CLI's, the shorter.
const NAMES: Record<Family, string> = { claude: 'Claude', codex: 'Codex', agy: 'Agy' }
const FAMILIES = Object.keys(NAMES) as Family[]
// Their marks in text, for the terminal.
const GLYPH: Record<Family, string> = { claude: '✳', codex: '◆', agy: '▲' }
// Launcher icons: our own drawn marks for each family, the same in the rows and the project pills. The apps'
// icon files blur or turn into a plate at 10-16 px, and drawn marks need no app installed, on any system.
const MARK: Record<Family, string> = { claude: CLAUDE_MARK, codex: CODEX_MARK, agy: AGY_MARK }
const ICONS: Record<string, string> = Object.fromEntries(Object.entries({ ...MARK, remote: REMOTE_MARK, term: TERM_MARK, watch: WATCH_MARK, wait: WAIT_MARK, asks: ASK_MARK }).map(([k, m]) =>
  [k, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${m}</svg>`]))
let home = ''
// The system this runs on, read at session start; macOS has the Claude Desktop links and Terminal.
type Os = 'mac' | 'linux' | 'win'
let os: Os = 'mac'
// The system's handler for a URL, folder or file; a file's folder where "show in Finder" has no equivalent. Windows
// wants its own separators in a path (the scanner's use /), and Explorer's /select is its "show in Finder".
export const winPath = (p: string) => (/^[a-z][a-z0-9+.-]+:/i.test(p) ? p : p.replace(/\//g, '\\'))
const opener = (target: string) =>
  os === 'mac' ? ['open', target] : os === 'win' ? ['rundll32', 'url.dll,FileProtocolHandler', winPath(target)] : ['xdg-open', target]
// Explorer wants /select,<path> as one word, which quoting splits where the path has a space: there the folder opens.
const reveal = (file: string) =>
  os === 'mac' ? ['open', '-R', file]
    : os === 'win' && !/\s/.test(file) ? ['explorer', '/select,' + winPath(file)] : opener(file.replace(/[\\/][^\\/]*$/, ''))
// Explorer answers 1 even when it did what it was asked.
const wentWell = (argv: string[], code: number) => code === 0 || (argv[0] === 'explorer' && code === 1)
let sessionId = ''
// The installed version for the pane's title, read once from the plugin's own plugin.json.
let version: string | undefined
async function loadVersion($: $) {
  if (version !== undefined) return version
  // `root` holds plugin.json: the plugin's folder or its .claude-plugin, depending on how the host counts it.
  const read1 = (p: string) => $.fs.read(p).then(s => String(JSON.parse(s as string).version ?? ''))
  return (version = await read1(`${$.plugin.root}/.claude-plugin/plugin.json`).catch(() => read1(`${$.plugin.root}/plugin.json`)).catch(() => ''))
}
// The current session's context window, used for Claude rows whose journal does not record one.
// ponytail: one window for every Claude model; a per-model table if they diverge.
let claudeWindow = 0
// The compaction window (/context's "Auto-compact window"), which caps the context below the model's own limit when
// auto-compaction or CLAUDE_CODE_AUTO_COMPACT_WINDOW sets it; read from the context breakdown at most once a minute.
let compactWindow = 0
let compactAt = 0
// One poll at a time, and one shared scan at a time: a press on the scope while the clock's scan runs joins it.
let polling = false
let sharing: Promise<Shared | undefined> | undefined
// The last shared scan this chat saw, and since when it owes a newer one.
let shared: Shared | undefined
let owedSince = 0
// How old the shared scan may be: 5 s while anything moves and the All tab or a change here asks for it, 10 s for an
// All tab with nothing moving, a minute for a quiet session's title and children. A mark left at a scan's start holds
// until the scan is in, or for longer than a scan may take: one that failed is not followed by the next at once.
const SCAN_MS = 30e3
const AGE = { moving: 5e3, still: 10e3, quiet: 60e3, mark: 1.5 * SCAN_MS }
// The 3 s clock's beats; a session with its Finished rows on looks up the sessions it started once a minute.
let beat = 0
let kinBeat = -Infinity
const REFRESH_BEATS = 20
// The store's `open` is asked every 12 s, and a session with nothing going on and its pane behind a tab polls every 15 s.
const SYNC_BEATS = 4
const IDLE_BEATS = 5
// Whether a surface draws the pane: while none does, the 1 s timer has no clock to move.
let placed = false
// This session's share of the machine: what `ownScan` took from the shared scan and the rollouts it read itself.
let lastProj: Scan | undefined
// The rollouts it read itself: its own unfinished ones and any new one, read the beat they change.
let own = new Map<string, Rec>()
// The sessions it started that went quiet past the shared window, while its Finished rows are on.
let kin: Scan = { codex: [], claude: [] }
// What the last scan read of Desktop's records.
let records: unknown
// What its files looked like at the last look: path → size and time. And the chats' records, every one of them.
let seen = new Map<string, string>()
const said = new Map<string, string>()
// The status line last sent; '' so the first poll of a load clears what the one before left.
let lastStatus: string | undefined = ''
// This load's look in its journal for background Codex runs that ended while no hook was listening, and whether what
// it found has been taken.
let look: Promise<Past | undefined> | undefined
let swept = false

// Context fill: green under half, blue to 75%, yellow to 90%, red above.
export const ctxColor = (share: number) => (share < 0.5 ? '#3fcf7f' : share < 0.75 ? '#5aa9e6' : share < 0.9 ? '#e8b23a' : '#f06a5f')
// Thinking's share of the output, in pinks of its own so it is never read as the context's fill: pale under a quarter,
// pink to half, orchid to three quarters, deep fuchsia above.
export const thinkColor = (share: number) => (share < 0.25 ? '#f9a8d4' : share < 0.5 ? '#f472b6' : share < 0.75 ? '#e879f9' : '#c026d3')
// An effort as the narrowed column writes it: its level's code, '?' for a level not known here, '—' for none.
export const effCode = (effort?: string) => EFF_CODE[effIndex(effort)] ?? (effort ? '?' : '—')
const journalOf = (cwd: string, id: string) => `${home}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/${id}.jsonl`
const enc = encodeURIComponent
// A new Claude Code session in the same folder that picks the work up from a journal.
export const handoffUrl = (cwd: string, title: string, journal: string) =>
  `claude://code/new?folder=${enc(cwd)}&q=${enc(t.handoffPrompt(title, journal))}&source=agent-radar`
// Quoting for a shell word inside an AppleScript string.
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
// The same for PowerShell, where a quote inside single quotes is doubled.
export const psq = (s: string) => `'${s.replace(/'/g, "''")}'`
export const asq = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

// A folder's last name, through a worktree to its project; a trailing separator (some journals write one) is not a name.
export const projectOf = (cwd = '') =>
  cwd.replace(/[\\/]+$/, '').replace(/[\\/]\.(claude|codex)[\\/]worktrees[\\/].*$/, '').split(/[\\/]/).pop() || cwd
// The same through a scan, which knows the repository of a worktree that lies anywhere else (repo/wt/<branch>).
const projectIn = (s: Pick<Scan, 'repos'>, cwd = '') => projectOf(s.repos?.[cwd] ?? cwd)
// A model as the rows show it: Codex's own models without the repeated "codex-" (codex-auto-review → auto-review), and
// Gemini's by their own names, as Claude's are (gemini-4-neon → neon-4), so the narrow model column is not spent on an
// ellipsis. The details keep the full name.
export const modelLabel = (m = '') => m.replace(/^codex-/, '').replace(/^gemini-([\d.]+)-(.+?)(-tiered)?$/, '$2-$1').replace(/^gemini-/, '')
// The same on a narrowed row, where every cell counts: a word goes down to its capital and the version to its digits,
// nothing between them, with GPT's name and a trailing date dropped (opus-5-5 → O55, fable-5-2 → F52, gpt-6-astra →
// 60A, gpt-6.1-sol → 61S, haiku-4-5-20251001 → H45). A lone major version gets its minor, so the version is always
// two digits as Claude's are. A one-word name ("codex", "o3") stays whole.
export const modelShort = (m = '') => {
  const parts = modelLabel(m).replace(/-\d{8}$/, '').replace(/^gpt-/i, '').split('-')
  if (parts.length < 2) return parts.join('-')
  const num = (w: string) => /^[\d.]+$/.test(w)
  const minor = parts.filter(num).join('').replace(/\./g, '').length === 1 ? '0' : ''
  return parts.map(w => (num(w) ? w.replace(/\./g, '') + minor : /^[a-z]+$/i.test(w) ? w[0]!.toUpperCase() : w.toUpperCase())).join('')
}
// A launch method without the family's name in front (Claude Desktop → Desktop, codex exec · bg → exec · bg), for
// rows where the family's mark stands beside it.
export const mechanism = (how: string) => how.replace(/^(Claude Code|Claude|Codex|codex|agy) /, '')
// Without the tenth of a million, for the narrowed token column.
export const fmtKShort = (n: number) => (n >= 1e6 ? Math.round(n / 1e6) + 'M' : fmtK(n))
export const fmtK = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n))
export const fmtT = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1e3)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  if (s < 60) return s + t.sec
  if (h === 0) return m + t.min
  return h < 24 ? `${h}${t.hour}${String(m).padStart(2, '0')}${t.min}` : `${Math.floor(h / 24)}${t.day}${h % 24}${t.hour}`
}

// Parses a `codex exec ...` command line into what the row shows before the rollout appears.
export function parseCodex(cmd: string) {
  const model = /(?:\s-m|--model)[=\s]+["']?([\w.\-]+)/.exec(cmd)?.[1]
  const effort = /reasoning_effort["'\s]*=["'\s]*(\w+)/.exec(cmd)?.[1] ?? /(?:\s-p|--profile)[=\s]+\S*?(low|medium|high|xhigh|max)\b/.exec(cmd)?.[1]
  const prompt = /["']([^"']{8,})["']\s*$/.exec(cmd.trim())?.[1]
  return { model, effort, prompt }
}

// A write draws the pane again, so what did not change is not written.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

async function upsert($: $, id: string, patch: Partial<Agent>, base?: Agent) {
  await update($, agents, list => {
    const i = list.findIndex(a => a.id === id)
    if (i < 0) return base ? [...list, { ...base, ...patch }].slice(-300) : list
    return list.map((a, j) => (j === i ? { ...a, ...patch } : a))
  })
}

const blank = (id: string, now: number): Agent => ({
  id, parentId: id === 'main' ? undefined : 'main', project: here || projectOf(root), title: t.agent + id.slice(0, 8),
  model: '', family: 'claude', tokIn: 0, tokOut: 0, t0: now, status: 'running', how: 'Agent',
})

// Apple's Python keeps its bytecode in a folder of the user's, and -I turns that off: its library has none and is
// read-only, so every start compiled 34 modules from source, half of what a scan costs. This flag brings it back in a
// folder of the mod's own. Any other Python just keeps a copy there, and one it cannot write leaves things as they were.
// Windows takes a command line of at most 32767 characters, and the script is most of that: there it comes in on
// stdin ahead of the previous scan, a NUL between them, and the -c line only splits them and runs it.
export const BOOT = "import io,sys;b=sys.stdin.buffer.read();i=b.index(bytes(1));sys.stdin=io.TextIOWrapper(io.BytesIO(b[i+1:]),'utf-8');exec(compile(b[:i],'scan.py','exec'))"
// Windows may have only the py launcher, or a python that is the Store's stub (it answers 9009): the first that runs
// is kept for the load, for the system it was found on: a scan asked for before the system is known must not settle it.
let python: { os: Os; exe: string[] } | undefined
// A run that fails or does not end in time brings nothing, and what called for it goes on without.
async function py($: $, args: string[], stdin = '{}', timeoutMs = SCAN_MS) {
  const cache = os === 'mac' ? ['-X', `pycache_prefix=${home}/Library/Caches/agent-radar`] : []
  const [code, input] = os === 'win' ? [BOOT, SCAN_PY + '\0' + stdin] : [SCAN_PY, stdin]
  const tries = python?.os === os ? [python.exe] : os === 'win' ? [['python'], ['py', '-3']] : [['python3']]
  for (const [n, exe] of tries.entries()) {
    const r = await $.process.run([...exe, '-I', '-S', ...cache, '-c', code, ...args], { timeoutMs, stdin: input }).catch(() => undefined)
    if (!r || (r.exitCode === 9009 && n < tries.length - 1)) continue
    if (r.exitCode !== 9009) python = { os, exe }
    return r.exitCode === 0 ? JSON.parse(r.stdout) : undefined
  }
}
// What a read brings, if it comes soon. The first look at gigabytes of journals takes a while, and a poll does not wait
// it out: the rest it draws needs no scan. A later beat takes it.
const inTime = <T,>($: $, read: Promise<T>) => Promise.race([read, $.clock.sleep(1500).then(() => undefined)])
// 'codex:<id>' adds the Desktop sessions that session started. `last`, the previous scan, goes in on stdin: a journal
// unchanged since (same mtime and size) is taken from it unread, one that grew is read on from where that scan stopped,
// and a Desktop record is taken by the `records` kept here.
// A scan that found this session's folder to be a worktree names its project, for the rows this session adds itself.
const learnHere = (s: Scan) => void (s.repos?.[root] && (here = projectIn(s, root)))
async function scan($: $, mode: string, mins: number, extra: string[], last?: Scan): Promise<Scan> {
  const r = (await py($, [mode, String(mins), ...extra], JSON.stringify({ ...last, records: mode === 'only' ? undefined : records }))) as Scan | undefined
  if (r?.records) (records = r.records), delete r.records
  if (r) learnHere(r)
  return r ?? { codex: [], claude: [] }
}

// A background `codex exec` with no rollout of its own (`codex exec resume` writes into an old one) ends only when
// the session is told its task ended: the notification names the Bash call by its tool_use_id.
export function taskEnded(text: string): { toolUseId: string; status: string } | undefined {
  const u = /<tool-use-id>(\w+)</.exec(text)?.[1], st = /<status>(\w+)</.exec(text)?.[1]
  return u && st ? { toolUseId: u, status: endStatus(st) } : undefined
}
const endStatus = (st: string) => (ENDED.has(st) ? st : st === 'stopped' ? 'killed' : 'completed')
const openBg = (a: Agent) => a.id.startsWith('cx:') && !a.rollout && a.how.endsWith(t.bg) && !ENDED.has(a.status)
// A row read from a journal on disk rather than kept by this session's hooks.
const scanned = (a: Agent) => a.family !== 'codex' && a.id === a.journal

// Windows paths are one in either separator and either case (c:\ and C:/ alike).
const pathKey = (p: string) => (os === 'win' ? p.replace(/\//g, '\\').toLowerCase() : p)
const inRoot = (cwd = '') => {
  const [c, r] = [pathKey(cwd), pathKey(root)]
  return c === r || c.startsWith(r + '/') || c.startsWith(r + '\\')
}
// The chat a journal belongs to: its own, for a subagent's the one it works in.
const sidOf = (path: string) => path.split('/subagents/')[0]!.split('/').pop()!.replace('.jsonl', '')
const isSub = (path: string) => path.includes('/subagents/')
// Whether a journal's last turn is on, undefined where it does not say, or not as far as it was read.
const turnOn = (r: Rec) => (r.more || r.over === undefined ? undefined : !r.over)
// A turn its journal leaves open is on through a long tool call too, until its row would leave the list; a journal that
// tells of no turn is at work while it is being written.
const stillOn = (r: Rec, now: number, told: unknown) => now - r.mtime < (told ? ACTIVE_MIN : 1) * 60e3
const codexStatus = (r: Rec, now: number) =>
  turnOn(r) === false ? (r.cut ? 'killed' : 'completed') : stillOn(r, now, turnOn(r)) ? 'running' : 'idle'

// A chat is doing what its process says. One whose process says nothing (an older Claude Code's, another machine's) is
// at work while its journal is being written and has not ended its turn; one a shell started is over with its process.
// A subagent's journal tells when it is over; until then it works if its chat does, and an idle chat has none at work.
const SAYS: Record<string, string> = { busy: 'running', waiting: 'asks', idle: 'idle' }
function claudeStatus(r: Rec, now: number, s: Pick<Scan, 'states'>) {
  const says = SAYS[s.states?.[sidOf(r.path)]?.is ?? '']
  if (!isSub(r.path)) return says ?? (r.by && r.up === false ? 'completed' : turnOn(r) !== false && stillOn(r, now, false) ? 'running' : 'idle')
  if (turnOn(r) === false) return r.cut ? 'killed' : 'completed'
  return says !== 'idle' && stillOn(r, now, says) ? 'running' : 'idle'
}
// When a chat's present state began: by its process's word (`at`), else by its journal. A process started anew says it
// is idle since then, though its chat has been quiet for longer.
const sinceOf = (st: string, r: Rec, at?: number | null) =>
  ENDED.has(st) ? undefined : st === 'idle' ? Math.min(at ?? r.mtime, r.mtime) : at ?? (r.turn ? Date.parse(r.turn) : undefined)
// How long a row has been at it: a chat in its present state, a run or an agent from its start to its end.
const timeOf = (a: Agent, now: number) => (a.since && !ENDED.has(a.status) ? now - a.since : (a.t1 ?? now) - a.t0)

// A conversation of Antigravity runs while its process is at work and is over with it, having failed if no reply ended
// its turn. One open in a terminal with its turn over waits for its person. Where no process is known (the app's
// conversations) it goes by its journal, as a Codex thread does.
const agyStatus = (r: Rec, now: number) =>
  r.busy ? 'running' : r.up === false ? (r.over ? 'completed' : 'failed') : r.up && !r.parent ? 'idle'
    : r.over ? 'completed' : now - r.mtime < 60e3 ? 'running' : 'idle'

const isRollout = (p: string) => p.includes('/.codex/sessions/')
// A rollout this session's list has no use for: another project's, nobody here launched it, and no thread above it
// is ours. Its writes are no reason to start Python. One whose first line is not there yet has no folder and counts.
function foreign(s: Scan, rows: Agent[]) {
  const byThread = new Map(s.codex.map(r => [r.id, r]))
  const mine = (r: Rec, depth = 0): boolean => {
    if (!r.cwd || inRoot(r.cwd) || r.launch || rows.some(a => a.rollout === r.path)) return true
    const up = r.parent ? byThread.get(r.parent) : undefined
    return !!up && depth < 8 && mine(up, depth + 1)
  }
  return new Set(s.codex.filter(r => !mine(r)).map(r => r.path))
}

// The files this session's list hangs on that changed since the last look, told by the file system for a fraction of
// a Python start: the rollouts of today and yesterday active within the window, the Desktop folder, the journals of
// the sessions this one started (with the log of a run of agy, whose last lines come after its last reply), and the open
// rollouts wherever they lie (`extra`). A folder of Desktop records takes
// 6 ms to list, so it is looked at by its own time alone, which any record written moves. And the records of chats that
// now say what the last scan did not hear (`restated`).
async function changed($: $, s: Scan, rows: Agent[], extra: string[], now: number) {
  const open = new Set(extra)
  const cur = new Map<string, string>()
  for (const d of s.dirs ?? [])
    for (const e of await $.fs.list(d).catch(() => []))
      if (now - e.mtimeMs <= PROJ_MIN * 60e3 || open.has(`${d}/${e.name}`)) cur.set(`${d}/${e.name}`, `${e.size}:${e.mtimeMs}`)
  for (const p of [...(s.watch ?? []), ...s.claude.map(r => r.path), ...(s.agy ?? []).flatMap(r => (r.log ? [r.path, r.log] : [r.path])), ...extra]) {
    if (cur.has(p)) continue
    const e = await $.fs.stat(p).catch(() => undefined)
    if (e) cur.set(p, `${e.size}:${e.mtimeMs}`)
  }
  const skip = foreign(s, rows)
  // A rollout new to this look has yet to be read; any other file was read by the scan that named it.
  const out = [...cur].filter(([p, v]) => (seen.has(p) ? seen.get(p) !== v : isRollout(p)) && !skip.has(p)).map(([p]) => p)
  seen = cur
  return [...out, ...(await restated($, s))]
}

// The records of the chats this list draws that say something else by now, and of any chat that began or ceased to wait
// for its person: that is told in every chat, and a minute is long for it. Only a record that changed is read.
async function restated($: $, s: Scan) {
  const dir = home + '/.claude/sessions', drawn = new Set(s.claude.map(r => sidOf(r.path))), out: string[] = []
  for (const e of await $.fs.list(dir).catch(() => [])) {
    const p = `${dir}/${e.name}`, v = `${e.size}:${e.mtimeMs}`
    if (said.get(p) === v) continue
    const d = await $.fs.read(p).then(t => JSON.parse(t as string) as { sessionId: string; status?: string }).catch(() => undefined)
    if (!d) continue
    said.set(p, v)
    const was = s.states?.[d.sessionId]?.is
    if (d.status !== was && (drawn.has(d.sessionId) || d.status === 'waiting' || was === 'waiting')) out.push(p)
  }
  return out
}

async function pollProject($: $) {
  const now = Date.now()
  const live = new Map((await $.agent.list()).map(a => [a.id, a.status as string]))
  const list = await read($, agents)
  const extra = list.filter(a => a.rollout && !ENDED.has(a.status)).map(a => a.rollout!)
  const me = (await Promise.resolve().then(() => $.session.id()).catch(() => undefined)) || sessionId
  // After a resume or /clear the process goes on under another id: the session's own row follows it.
  const moved = me !== sessionId
  if (moved) await upsert($, 'main', { sid: (sessionId = me), journal: journalOf(root, me) })
  // No Python of its own for a quiet session: what it needs comes from the shared scan, kept fresher until it has
  // seen a change in a child session or the Desktop folder. A rollout that changed is read here the same beat, on its
  // own; what has not changed stays as last read, and statuses that age with the clock are worked out from it below.
  const diff = lastProj ? await changed($, lastProj, list, extra, now) : []
  const rollouts = diff.filter(isRollout)
  if (diff.length > rollouts.length) owedSince = await $.clock.now()
  const rec = await pollAll($, !!owedSince && (shared?.at ?? 0) < owedSince)
  if (rollouts.length) for (const r of (await scan($, 'only', PROJ_MIN, rollouts, lastProj)).codex) own.set(r.path, r)
  if (rec) learnHere(rec.s)
  lastProj = ownScan(rec?.s ?? { codex: [], claude: [] }, me, own, extra, now)
  if (here && here !== list.find(a => a.id === 'main')?.project) await upsert($, 'main', { project: here })
  own = new Map(lastProj.codex.filter(r => own.has(r.path)).map(r => [r.path, r]))
  const { claude, agy = [], title } = lastProj
  if (title && title !== list.find(a => a.id === 'main')?.title) await upsert($, 'main', { title })
  // Once a load: what this session's journal says ended while no hook was listening (a resume, a reload), and the
  // background commands it ran before. The journal is read whole for it, so it has longer than a scan.
  const past = swept ? undefined : await inTime($, (look ??= py($, ['ended', '0', journalOf(root, me)], JSON.stringify(rec?.s ?? {}), 6 * SCAN_MS)))
  if (past) (swept = true), await update($, shells, l => pastShells(l, past))
  // Finished rows reach further back than the shared window: its own scan, once a minute while they are on.
  const view = await read($, viewA)
  if (view.showDone && view.scope === 'proj' && beat - kinBeat >= REFRESH_BEATS) {
    kinBeat = beat
    kin = await scan($, 'codex:' + me, PROJ_MIN, [], { codex: [], claude: kin.claude, agy: kin.agy, kept: rec?.s.kept, spawned: rec?.s.spawned })
  }
  const inScan = new Set([...claude, ...agy].map(r => r.path))
  const quiet = (l: Rec[] = []) => (view.showDone ? l.filter(r => !inScan.has(r.path)) : [])
  // Desktop sessions this one started sit under it, as Claude Desktop draws them, and so do the chats its shell
  // started and its runs of agy, each named by its command. Such a command is an agent launch: it takes the family's
  // mark among the others.
  const sh = await read($, shells)
  // Whatever they started and their subagents hang under them; the rest hang under this session's own row.
  const chats = claudeRows([...claude, ...quiet(kin.claude)], now, lastProj!).map(a => (a.parentId ? a : { ...a, parentId: 'main' }))
  const [kids, started] = fromShells([...chats, ...agyRows([...agy, ...quiet(kin.agy)], chats, now, lastProj!, me)], sh)
  if (sh.some(s => started.has(s.id) && s.kind !== started.get(s.id))) await update($, shells, l => l.map(s => (started.has(s.id) ? { ...s, kind: started.get(s.id) } : s)))
  const s = lastProj
  const state = await engineState($)
  const merged = (cur: Agent[]) => withState(withJournal(mergeProject(cur, s, kids, live, past?.done ?? {}, now), [...(rec?.s.claude ?? []), ...(past?.recs ?? [])], me), state, rec?.s.states?.[me], rec?.at ?? 0, now)
  const cur = await read($, agents)
  if (!same(merged(cur), cur)) await update($, agents, merged)
  if (rec) {
    const wait = rec.s.claude.filter(r => sidOf(r.path) !== me && claudeStatus(r, now, rec.s) === 'asks').map(r => r.path)
    if (!same(wait, await read($, asks))) await update($, asks, () => wait)
  }

  const usage = await $.session.usage(now - compactAt > 60e3 ? { breakdown: 'summary' } : undefined).catch(() => undefined)
  if (usage) {
    const raw = usage.context.breakdown?.rawMaxTokens
    if (raw) (compactWindow = raw), (compactAt = now)
    claudeWindow = compactWindow || usage.context.window
    const was = list.find(a => a.id === 'main')?.stats
    // Into the stats the row holds now, so the thinking the merge above just took from the journal stays.
    if (was?.ctx !== usage.context.tokens || was?.ctxWindow !== claudeWindow)
      await update($, agents, l => l.map(a => (a.id === 'main' ? { ...a, stats: { ...a.stats, ctx: usage.context.tokens, ctxWindow: claudeWindow, lastAt: now } } : a)))
  }
  const rows = await read($, agents)
  const [running, asking] = ['running', 'asks'].map(st => rows.filter(a => a.status === st && a.id !== 'main').length)
  const tok = rows.reduce((s, a) => s + a.tokIn + a.tokOut, 0)
  const status = running || asking ? t.statusLine(running!, asking!, fmtK(tok)) : undefined
  // Each call is a message to the host.
  if (status !== lastStatus) $.ui.status((lastStatus = status))
}

// This session's share of the machine-wide scan, the same rows its own scan of old read: the sessions it started, its
// title, the rollouts active within the window or still open (`extra`) with the threads above them, each in the newer
// of the shared record and its own read (`own`). A launch another session made is no launch here: that session is not
// listed here, so such a run is drawn as a stranger, as it always was.
export function ownScan(s: Scan, me: string, own: Map<string, Rec>, extra: string[], now: number): Scan {
  // Everything under this session: the chats it started, in Desktop or from its shell, those they started in turn,
  // and the subagents of them all. Its own subagents come through the hooks.
  const upOf = new Map([
    ...s.claude.filter(r => !isSub(r.path)).map(r => [sidOf(r.path), r.desktop?.parent ?? r.by] as const),
    ...(s.agy ?? []).map(r => [r.id!, r.parent ?? r.by] as const),
  ])
  const mine = (sid: string, depth = 0): boolean => {
    const up = upOf.get(sid)
    return !!up && (up === me || (depth < 8 && mine(up, depth + 1)))
  }
  const claude = s.claude.filter(r => mine(sidOf(r.path)))
  // Its runs of agy, and those nobody here started that are at work in this folder, as such rollouts are listed.
  const agy = s.agy?.filter(r => mine(r.id!) || (inRoot(r.cwd) && !ENDED.has(agyStatus(r, now))))
  const byPath = new Map(s.codex.map(r => [r.path, r]))
  for (const r of own.values()) {
    const was = byPath.get(r.path)
    if (!was || (r.mtime >= was.mtime && !r.more)) byPath.set(r.path, { ...r, launch: r.launch ?? was?.launch })
  }
  const all = [...byPath.values()]
  const byThread = new Map(all.map(r => [r.id, r]))
  const keep = new Set(all.filter(r => now - r.mtime <= PROJ_MIN * 60e3 || extra.includes(r.path)))
  for (const r of keep) {
    const up = r.parent ? byThread.get(r.parent) : undefined
    if (up) keep.add(up)
  }
  const launchers = new Set(claude.map(r => r.path))
  const codex = [...keep].map(r => (r.launch && !launchers.has(r.launch.path) ? { ...r, launch: undefined } : r))
  return { codex, claude, agy, states: s.states, title: s.titles?.[me], dirs: s.dirs, watch: s.watch, repos: s.repos }
}

// This session's list after a poll: the hooks' rows brought up to date from the live agents (`live`: id → status) and
// the rollouts on disk, the rollouts nobody here launched added, the Desktop children (`kids`) re-read. `told` is
// what the journal said ended before this load, by tool_use_id.
export function mergeProject(cur: Agent[], s: Scan, kids: Agent[], live: Map<string, string>, told: Record<string, string>, now: number): Agent[] {
  const byPath = new Map(s.codex.map(r => [r.path, r]))
  const claimed = new Set(cur.map(a => a.rollout).filter(Boolean))
  let next = cur.map(a => {
    const st = live.get(a.id)
    if (a.family === 'claude' && st) return { ...a, status: st, t1: ENDED.has(st) ? a.t1 ?? now : undefined }
    if (a.family !== 'codex') return a
    if (openBg(a) && told[a.id.slice(3)]) return { ...a, status: endStatus(told[a.id.slice(3)]!), t1: now }
    let r = a.rollout ? byPath.get(a.rollout) : undefined
    if (!a.rollout) {
      // ponytail: pairs a codex launch with the first new codex_exec rollout by time; two launches in the same second may swap.
      r = s.codex
        .filter(c => c.originator === 'codex_exec' && !claimed.has(c.path) && c.t0 && Date.parse(c.t0) >= a.t0 - 3e3 && Date.parse(c.t0) <= a.t0 + 120e3)
        .sort((x, y) => Date.parse(x.t0!) - Date.parse(y.t0!))[0]
      if (r) claimed.add(r.path)
    }
    // No rollout within the pairing window (an ephemeral run, a failed start): stop counting it as running.
    if (!r) return !a.rollout && a.how.endsWith(t.bg) && a.status === 'running' && now - a.t0 > 120e3 ? { ...a, status: 'idle' } : a
    const cs = ENDED.has(a.status) ? a.status : codexStatus(r, now)
    return {
      ...a, rollout: r.path, journal: r.path, sid: r.id ?? a.sid, stats: statsOf(r), model: r.model ?? a.model, effort: r.effort ?? a.effort, tokIn: r.tokIn, tokOut: r.tokOut,
      // An idle row's time stops at its last activity, as a journal row's does.
      status: cs, t1: ENDED.has(cs) ? a.t1 ?? r.mtime : cs === 'idle' ? r.mtime : undefined,
    }
  })
  // A child thread names its parent by rollout path; a run launched here is listed under its Bash call's id instead.
  const idOf = new Map(next.filter(a => a.rollout && a.id !== a.rollout).map(a => [a.rollout!, a.id]))
  const under = (a: Agent) => (a.parentId && idOf.has(a.parentId) ? { ...a, parentId: idOf.get(a.parentId)! } : a)
  // Rollouts nobody here launched: this project's that still run (Codex Desktop, another terminal), and any under a
  // listed row (a child thread of a run here, a run a Desktop child session launched), finished or not.
  const ids = new Set([...next, ...kids].map(a => a.id))
  for (const row of codexRows(s.codex, kids, now, s).map(under)) {
    if (claimed.has(row.id)) continue
    const nested = !!row.parentId && ids.has(row.parentId)
    if (nested || (inRoot(row.cwd) && row.status !== 'completed')) next = [...next, row]
  }
  // Rows added for shells that never ran go too (a launch keeps its row), as do the journal rows, re-read each poll.
  return [...next.map(under).filter(a => !(a.family === 'codex' && a.id === a.rollout && ranNothing(a) && !a.cmd) && !scanned(a)), ...kids]
}

// A rollout with no model and no tokens never ran a turn: Codex Desktop leaves such shells behind (an auto-review
// thread forked and never started). They are not agents, so they are not shown.
export const ranNothing = (r: { model?: string; tokIn: number; tokOut: number }) => (!r.model || r.model === '?') && !r.tokIn && !r.tokOut

// The share of a journal's output spent thinking. Both families count thinking as a part of the output, so it is at
// most the whole, and it is held there: a glyph bar cannot draw more. Absent where the journal records no count.
export const thinkShare = (r: { reasoning?: number; tokOut: number }) =>
  typeof r.reasoning === 'number' && r.tokOut > 0 ? Math.min(1, r.reasoning / r.tokOut) : undefined

// This session's own Claude rows count their tokens through the hooks, which carry no thinking count and start over
// with the session's process: a resumed chat would show only what it spent since. Their journals hold the whole
// session (`recs`: the shared scan's and this load's own look back), so a row takes tokens, cache and thinking from
// the record that counted the most wherever that is at least what the hooks counted, the hooks adding to it between
// scans, and its model and effort while the hooks have seen none. The thinking share is always the journal's own.
type JournalRec = Pick<Rec, 'path' | 'tokIn' | 'tokOut' | 'cacheRead' | 'cacheWrite' | 'reasoning' | 'model' | 'effort'>
export function withJournal(cur: Agent[], recs: JournalRec[], me: string): Agent[] {
  return cur.map(a => {
    if (a.family !== 'claude' || scanned(a)) return a
    const tail = a.id === 'main' ? `/${me}.jsonl` : `/${me}/subagents/agent-${a.id}.jsonl`
    const r = recs.filter(x => x.path.endsWith(tail)).sort((x, y) => y.tokIn + y.tokOut - x.tokIn - x.tokOut)[0]
    if (!r) return a
    const share = thinkShare(r)
    const thinking = share === undefined ? {} : { reasoning: r.reasoning, thinkShare: share }
    const named = { model: a.model || (r.model ?? '').replace(/^claude-/, ''), effort: a.effort ?? r.effort }
    return r.tokIn + r.tokOut < a.tokIn + a.tokOut
      ? { ...a, ...named, stats: { ...a.stats, ...thinking } }
      : { ...a, ...named, tokIn: r.tokIn, tokOut: r.tokOut, stats: { ...a.stats, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, ...thinking } }
  })
}

// This session's own state, in the engine's word; undefined from an engine that has none, an older one.
const engineState = ($: $) => Promise.resolve().then(() => $.session.info()).then(i => i.state, () => undefined)
// Its row takes that: at work, a background agent of its own at work included, waiting for its person, or neither. Since
// when is told by its record (`rec`), once a scan (made at `at`) has read it there; until then it is this look's time.
export function withState(cur: Agent[], state: { status: string; waitingFor?: string } | undefined, rec: State | undefined, at: number, now: number): Agent[] {
  const st = SAYS[state?.status ?? '']
  return !st ? cur : cur.map(a => {
    if (a.id !== 'main') return a
    const moved = a.status !== st || a.asks !== state!.waitingFor
    const since = moved ? now : rec?.at && rec.is === state!.status && at > (a.since ?? 0) ? rec.at : a.since
    return { ...a, status: st, asks: state!.waitingFor, since, t1: st === 'idle' ? since : undefined }
  })
}
// And between looks, what the turn hooks tell; a state it is in already goes on.
const turned = ($: $, status: string) => update($, agents, l => l.map(a =>
  a.id !== 'main' || a.status === status ? a : { ...a, status, asks: undefined, since: Date.now(), t1: status === 'idle' ? Date.now() : undefined }))

const statsOf = (r: Rec): Stats => ({
  // The context is the last reply's, which a journal not read to its end has yet to tell.
  requests: r.requests, turns: r.turns, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, reasoning: r.reasoning, thinkShare: thinkShare(r), ctx: r.more ? undefined : r.ctx,
  ctxWindow: r.ctxWindow, limitPct: r.limitPct, limitWindow: r.limitWindow, branch: r.branch, tools: r.tools, series: r.series,
  lastAt: r.mtime,
})

// Marks the listed background commands the session was told have ended, by their tool_use_id.
const endShells = ($: $, told: Record<string, string>) =>
  update($, shells, l => l.map(s => (!ENDED.has(s.status) && told[s.id] ? { ...s, status: endStatus(told[s.id]!), t1: Date.now() } : s)))

// A stopped task sends no notice of its end, whoever stopped it: the stop itself marks the command and the Codex run.
async function endTask($: $, task: string) {
  const end = <T extends { taskId?: string; status: string; t1?: number }>(l: T[]) =>
    l.map(x => (x.taskId === task && !ENDED.has(x.status) ? { ...x, status: 'killed', t1: Date.now() } : x))
  await update($, shells, end)
  await update($, agents, end)
}

type Past = { done: Record<string, string>; at: Record<string, string>; bg: { id: string; cmd: string; title?: string; ts?: string; timeout?: number }[]; recs?: Rec[] }
// An agent launch is listed too, under its family's mark.
export const kindOf = (cmd: string): Shell['kind'] => (CODEX.test(cmd) ? 'codex' : AGY.test(cmd) ? 'agy' : CLAUDE_P.test(cmd) ? 'claude' : WAITS.test(cmd) ? 'wait' : undefined)
// Over the budget, the oldest ended commands go first (`drop--` counts them off); running ones stay while any ended remain.
export function trimShells(list: Shell[]): Shell[] {
  let drop = list.length - MAX_SHELLS
  return list.filter(s => !(drop > 0 && ENDED.has(s.status) && drop--))
}
// The list as the journal tells it: commands it ran that are not listed yet, each ended where it was told so.
export function pastShells(list: Shell[], past: Past): Shell[] {
  const when = (ts?: string) => (ts ? Date.parse(ts) : Date.now())
  const known = new Set(list.map(s => s.id))
  const added = past.bg.filter(b => !known.has(b.id)).map((b): Shell => ({
    id: b.id, cmd: b.cmd, title: b.title, t0: when(b.ts), status: 'running',
    ...(b.timeout ? { until: when(b.ts) + b.timeout, kind: 'monitor' as const } : { kind: kindOf(b.cmd) }),
  }))
  return trimShells([...list, ...added].sort((x, y) => x.t0 - y.t0).map(s =>
    !ENDED.has(s.status) && past.done[s.id] ? { ...s, status: endStatus(past.done[s.id]!), t1: when(past.at[s.id]) } : s))
}
// A Monitor whose command exits early sends a notice as any task does; one that reaches its deadline names no call, so
// the deadline ends it here.
export const shellNow = (s: Shell, now: number): Shell => (s.until && !ENDED.has(s.status) && now > s.until ? { ...s, status: 'completed', t1: s.until } : s)

function recToCodex(r: Rec, now: number, s: Pick<Scan, 'repos'>): Agent {
  const t0 = r.t0 ? Date.parse(r.t0) : r.mtime
  const st = codexStatus(r, now)
  return {
    id: r.path, project: projectIn(s, r.cwd), title: r.title || (r.kind === 'guardian_review' ? t.autoReview : projectOf(r.cwd)), model: r.model ?? '?',
    family: 'codex', effort: r.effort, tokIn: r.tokIn, tokOut: r.tokOut, t0, t1: st === 'running' ? undefined : r.mtime,
    since: r.parent ? undefined : sinceOf(st, r), cwd: r.cwd, sid: r.id, journal: r.path,
    stats: statsOf(r), status: st, how: r.parent ? (r.kind === 'guardian_review' ? t.codexReview : t.codexSub) : HOW[r.originator ?? ''] ?? r.originator ?? 'codex', rollout: r.path,
  }
}

// Claude Desktop's own deep links: a Code session by its local_ id, a Cowork task through the waiting-for-you route.
export const openUrl = (id: string, kind: 'code' | 'work') =>
  `claude://code/${kind === 'code' ? 'continue' : 'needs-input'}?session=${encodeURIComponent(id)}&source=agent-radar`

function claudeRow(r: Rec, now: number, s: Pick<Scan, 'repos' | 'states'>): Agent {
  const sub = isSub(r.path)
  // A chat another chat's shell started is a `shell` launch whatever entry its journal names: a launcher run from Claude
  // Desktop passes Desktop's on.
  const shell = !sub && !!r.by
  const st = claudeStatus(r, now, s), says = sub ? undefined : s.states?.[sidOf(r.path)]
  // A subagent sits under its session, or under the agent that spawned it when nested: that agent's journal lies in
  // the same folder, named by the id its record gives.
  const home = r.path.split('/subagents/')[0]!
  const up = r.meta?.parentAgentId ? `${home}/subagents/agent-${r.meta.parentAgentId}.jsonl` : home + '.jsonl'
  return {
    id: r.path, parentId: sub ? up : undefined, project: projectIn(s, r.cwd),
    title: r.meta?.description ?? r.title ?? projectOf(r.cwd), model: (r.model ?? '?').replace(/^claude-/, ''),
    family: 'claude', effort: r.effort, tokIn: r.tokIn, tokOut: r.tokOut, t0: r.t0 ? Date.parse(r.t0) : r.mtime,
    t1: st === 'running' || st === 'asks' ? undefined : r.mtime, status: st, stats: statsOf(r),
    since: sub ? undefined : sinceOf(st, r, says?.at), asks: st === 'asks' ? says?.for ?? undefined : undefined,
    cwd: r.cwd, sid: sub ? undefined : sidOf(r.path), journal: r.path, live: r.live,
    open: r.desktop && !sub ? { kind: r.desktop.kind, url: openUrl(r.desktop.id, r.desktop.kind) } : undefined,
    how: sub ? (r.meta?.requestShape === 'background' ? 'Agent · ' + t.bg : 'Agent') + (r.meta?.agentType ? ' · ' + r.meta.agentType : '')
      : shell ? 'shell' : HOW[r.entry ?? ''] ?? r.entry ?? '?',
    ...(shell ? { via: 'shell' as const, ...(r.shellAt ? { viaAt: r.shellAt * 1000 } : {}) } : {}),
  }
}

// The Claude journals as rows: a Desktop session started from another one sits under it, when that one is listed too,
// and so does a chat the shell of another one, or of a run of agy, started.
function claudeRows(recs: Rec[], now: number, s: Pick<Scan, 'repos' | 'agy' | 'states'>): Agent[] {
  const bySid = new Map([...recs, ...(s.agy ?? [])].map(r => [r.id ?? r.path.split('/').pop()!.replace('.jsonl', ''), r.path]))
  return recs.map(r => {
    const row = claudeRow(r, now, s)
    const from = r.desktop?.parent ?? r.by
    const up = from && bySid.get(from)
    return up && !row.parentId ? { ...row, parentId: up } : row
  })
}

// Antigravity's conversations as rows: an agent under the conversation that started it, a run under the chat whose shell
// started it (this session's own row for `me`), or under the agent among `claude` whose Bash call named agy, titled as
// that call was. A run that has yet to reply is listed while its process lives.
function agyRows(recs: Rec[], claude: Agent[], now: number, s: Pick<Scan, 'repos'>, me?: string): Agent[] {
  const at = new Map([...recs.map(r => [r.id, r.path] as const), ...claude.flatMap(c => (c.sid ? [[c.sid, c.id] as const] : [])), [me, 'main'] as const])
  return recs.filter(r => r.up || r.launch || !ranNothing(r)).map(r => {
    const st = agyStatus(r, now), l = r.launch, up = r.parent ?? r.by
    return {
      id: r.path, parentId: claude.find(c => c.id === l?.path)?.id ?? (up ? at.get(up) : undefined),
      // The app's conversations may have no folder: those make a group of their own.
      project: projectIn(s, r.cwd) || 'Antigravity',
      title: l?.title || r.title || projectOf(r.cwd), model: (r.model ?? '').replace(/^claude-/, ''), family: 'agy', effort: r.effort,
      tokIn: r.tokIn, tokOut: r.tokOut, t0: r.t0 ? Date.parse(r.t0) : r.mtime, t1: st === 'running' ? undefined : r.mtime, status: st, stats: statsOf(r),
      since: r.parent ? undefined : sinceOf(st, r), cwd: r.cwd, sid: r.parent ? undefined : r.id, journal: r.path, cmd: l?.cmd,
      how: r.parent ? 'Agent' + (r.agent && r.agent !== 'self' ? ' · ' + r.agent : '')
        : r.path.includes('/antigravity-cli/') ? 'agy CLI' + (l?.bg ? ' · ' + t.bg : '') : 'Antigravity',
      ...(r.shellAt ? { viaAt: r.shellAt * 1000 } : {}),
    }
  })
}

// The chats this session's shell started take the background command that started each, as a codex run takes its
// Bash call: its title and command, its task while it runs, so Stop ends the run, and its end. The scanner tells when
// the shell under this session that the chat descends from began (`viaAt`, to the second): that shell is the Bash
// call's own, so the command is the one that started then (`at`: when its call came back with a task) and still ran.
// A command read back from the journal has only the time it was asked for, which a wait for permission parts from
// its start, so it gets two minutes. A chat a foreground call started has no command here and keeps its own name, and
// a command that names another family's program is not one of its. A run of agy is told its command the same way.
// Returns the rows and the commands that started one, which are agent launches, each with the family it started.
export function fromShells(kids: Agent[], list: Shell[]): [Agent[], Map<string, Family>] {
  const started = new Map<string, Family>()
  const rows = kids.map(a => {
    const at = a.viaAt
    const s = at === undefined ? undefined : list
      .filter(x => x.kind !== 'monitor' && [undefined, 'wait', a.family].includes(kindOf(x.cmd)) && (!x.t1 || x.t1 >= at - 2e3))
      .map(x => ({ x, d: at - (x.at ?? x.t0) }))
      .filter(({ x, d }) => (x.at ? d >= -6e3 && d <= 2e3 : d >= -2e3 && d <= 120e3))
      .sort((p, q) => Math.abs(p.d) - Math.abs(q.d))[0]?.x
    if (!s) return a
    started.set(s.id, a.family)
    const over = ENDED.has(s.status)
    return {
      ...a, title: s.title || a.title, cmd: s.cmd, how: (a.family === 'agy' ? 'agy CLI · ' : 'shell · ') + t.bg, taskId: over ? undefined : s.taskId,
      ...(over && ['running', 'asks'].includes(a.status) ? { status: s.status, t1: s.t1 ?? a.stats?.lastAt } : {}),
    }
  })
  return [rows, started]
}
// The Codex rollouts as rows: a child thread under its parent thread, a run under the journal row (among `claude`)
// whose Bash call launched it, titled as that call was. A launch stays even before its first turn: it is the run
// that was just started.
function codexRows(recs: Rec[], claude: Agent[], now: number, s: Pick<Scan, 'repos'>): Agent[] {
  const byThread = new Map(recs.map(r => [r.id, r.path]))
  return recs.filter(r => r.launch || !ranNothing(r)).map(r => {
    const row = recToCodex(r, now, s)
    const l = r.launch
    const up = r.parent && byThread.get(r.parent)
    if (up) return { ...row, parentId: up, project: projectIn(s, recs.find(c => c.path === up)?.cwd ?? r.cwd) }
    const parent = claude.find(c => c.id === l?.path)
    return l ? { ...row, project: parent?.project ?? row.project, parentId: l.path, title: l.title || row.title, how: l.bg ? 'codex exec · ' + t.bg : 'codex exec', cmd: l.cmd } : row
  })
}
export function fromScan(s: Scan, now: number): Agent[] {
  const claude = claudeRows(s.claude, now, s)
  return [...claude, ...codexRows(s.codex, claude, now, s), ...agyRows(s.agy ?? [], claude, now, s)]
}
const recsOf = (s: Scan) => [...s.claude, ...s.codex, ...(s.agy ?? [])]

// Every chat draws from one machine-wide scan in the shared store, so its cost does not grow with the chats. No chat
// leads: whoever finds it older than `age` makes the next, leaving a mark the others honor until it is in. It is best
// effort: a race costs a second scan, and a chat gone mid-scan the time its mark holds. A record with journals not read
// to their ends is due again in seconds, whatever the age asked for.
async function takeShared($: $, age: number, mins: number) {
  const now = await $.clock.now()
  const old = (r?: Shared) => !r || r.mins < mins || Math.abs(now - r.at) >= (recsOf(r.s).some(x => x.more) ? AGE.moving : age)
  if (!old(shared)) return shared
  const kept = (await $.store.get('allScan').catch(() => undefined)) as Shared | undefined
  if (kept?.v === SCHEMA) shared = kept
  if (!old(shared)) return shared
  const mark = await $.store.get('scanning').catch(() => undefined)
  if (typeof mark === 'number' && mark > (shared?.at ?? 0) && Math.abs(now - mark) < AGE.mark) return shared
  await $.store.set('scanning', now).catch(() => {})
  const s = await scan($, 'all', mins, [], shared?.s)
  // A scan that failed has no folders, and leaves the record as it was.
  if (!s.dirs) return shared
  shared = { v: SCHEMA, at: await $.clock.now(), mins, s }
  await $.store.set('allScan', shared).catch(() => {})
  return shared
}

// The shared scan as this chat needs it now, drawn if the All tab shows. A poll tells in `soon` whether something it
// draws has changed; a press on the All tab's switches says nothing, and elsewhere asks for no scan.
async function pollAll($: $, soon?: boolean) {
  const view = await read($, viewA)
  const all = view.scope === 'all'
  if (!all && soon === undefined) return
  const now = await $.clock.now()
  const moving = !!shared && recsOf(shared.s).some(r => now - r.mtime < 60e3)
  const age = all ? (moving ? AGE.moving : AGE.still) : soon ? AGE.moving : AGE.quiet
  const rec = (await inTime($, (sharing ??= takeShared($, age, all && view.showDone ? 120 : ACTIVE_MIN).finally(() => { sharing = undefined })))) ?? shared
  if (!all || !rec) return rec
  const rows = fromScan(rec.s, now)
  if (!same(rows, await read($, others))) await update($, others, () => rows)
  return rec
}

// Depth-first order with each child under its parent; a row whose parent is not shown becomes a root.
export function ordered(list: Agent[]) {
  const ids = new Set(list.map(a => a.id))
  const out: { a: Agent; depth: number; guide: string; cont: string; hasKids: boolean; root: string }[] = []
  const walk = (a: Agent, depth: number, guide: string, cont: string, root: string) => {
    const kids = list.filter(c => c.parentId === a.id).sort((x, y) => x.t0 - y.t0)
    out.push({ a, depth, guide, cont, hasKids: kids.length > 0, root })
    kids.forEach((c, i) => {
      const last = i === kids.length - 1
      walk(c, depth + 1, cont + (last ? '└─ ' : '├─ '), cont + (last ? '   ' : '│  '), root)
    })
  }
  list.filter(a => !a.parentId || !ids.has(a.parentId)).sort((x, y) => x.t0 - y.t0).forEach(a => walk(a, 0, '', '', a.id))
  return out
}

// Dark-first palette from the concept page; status and family read by color alone.
const C: Record<string, string> = {
  claude: '#a98bf0', codex: '#3cc4ae', agy: '#3b78ff', running: '#3fcf7f', asks: '#e8b23a', waiting: '#e8b23a', idle: '#6c7284', pending: '#e8b23a',
  completed: '#6c7284', failed: '#f06a5f', killed: '#f06a5f', muted: '#8a90a0', work: '#e0a46e', fresh: '#5aa9e6', cache: '#5c6378', rail: '#8a90a066',
}
const SOFT: Record<string, string> = { claude: '#a98bf026', codex: '#3cc4ae26', agy: '#3b78ff26', sel: '#a98bf01f' }
// Boxes have no corner radius of their own: a round border in the fill's own color draws the fill with rounded corners.
const BAR = '#8a90a01a'
const ROUND_SEL = { borderStyle: 'round', borderColor: SOFT.sel }
// The tint behind this chat's own session title: a light blue that also holds on a dark pane.
const ME = '#5aa9e640'
// Each project header bar's color: Claude in its logo's orange there, since purple squares already mean max effort.
const BAR_COLOR = { claude: '#D97757', codex: '#3cc4ae', agy: '#3b78ff' }
// The family filter labels in the header: the family colors a step more saturated, so they hold on a light pane.
const LABEL = { claude: '#9466ee', codex: '#1fb59b', agy: '#2f6fe4' }
// App launchers, written in their logo's color; `mark` when one has its own instead of the family's.
const APPS: Record<string, { color: string; mark?: string }> = {
  'Claude Desktop': { color: '#D97757' },
  'Claude Code CLI': { color: '#D97757' },
  'Remote Control': { color: '#D97757', mark: 'remote' },
  'Codex Desktop': { color: '#8B8CF8' },
  Antigravity: { color: '#3b78ff' },
}
// A chat another chat's shell started has a terminal's mark instead.
const markOf = (a: Agent) => ICONS[a.via ? 'term' : APPS[a.how]?.mark ?? a.family]!
// `field`: one cell of the details grid on a wide pane, sized to its longest usual value ("120 · 45 turns", "high" with its squares).
// The narrowest title a one-line row keeps: past it TIME goes, and past that again the list turns into cards.
const MIN_TITLE = 12
const W = { model: 11, modelShort: 5, cmodel: 11, eff: 6, effShort: 2, tok: 6, bar: 5, ctx: 5, thk: 5, time: 6, how: 16, field: 16 }


// The pane opens with this session's details showing, as if its row had been pressed.
async function openPane($: $) {
  await update($, viewA, v => ({ ...v, sel: 'main', note: undefined, confirm: undefined }))
  await $.ui.open({ id: PANE, title: 'Agent Radar' + ((await loadVersion($)) ? ' v' + version : '') })
}

// Whether the pane is wanted, shared by every chat through the store: opened or closed by hand in one, the others follow
// on their next poll. Never set means wanted, so a first session opens it.
const wanted = async ($: $) => (await $.store.get('open')) !== false
// The wanted state this chat last acted on: only a change made in another chat opens or closes the pane here, so a
// pane put up some other way stays, and a session with no surface does not retry its open on every poll.
let synced: boolean | undefined
const paneUp = async ($: $) => (await $.ui.panes()).some(p => p.id === PANE)
async function syncPane($: $) {
  const want = await wanted($)
  if (want === synced) return
  const up = await paneUp($)
  synced = want
  if (want && !up) await openPane($)
  if (!want && up) await $.ui.close({ id: PANE })
}

// Nothing is read while nothing shows it: closed in this chat, or a Desktop session no window shows (the app detaches
// from those). A terminal too narrow for the pane still shows the status line, so it goes like a pane behind another
// tab: with nothing going on it looks every fifth beat. A shown pane's clocks move with no write to draw them, so
// `tick` does: every second while an agent runs (the 1 s timer), every beat for a background command, every fifth beat
// for the minutes of an idle list.
async function poll($: $) {
  if (polling) return
  polling = true
  try {
    const pane = (await $.ui.panes()).find(p => p.id === PANE)
    placed = !!pane?.isPlaced
    if (!pane || (!pane.isPlaced && !(await $.session.surfaces()).length)) return
    const rows = await read($, agents)
    const running = rows.some(a => a.status === 'running')
    const busy = running || (await read($, shells)).some(s => !ENDED.has(shellNow(s, Date.now()).status))
    const idleBeat = beat % IDLE_BEATS === 0
    if (!pane.isShown && !busy && !idleBeat) return
    await pollProject($).catch(() => {})
    if (pane.isShown && !running && (busy || idleBeat)) await update($, tick, n => n + 1)
  } catch {
  } finally {
    polling = false
  }
}

export const register: Register = (on, options) => {
  t = STRINGS[(options.language as Lang) in STRINGS ? (options.language as Lang) : 'en']
  on('session.start', async ($, e, next) => {
    root = await $.session.cwd()
    // On Windows Claude Code and the scanner both go by USERPROFILE, whatever HOME says, and name it C:\Users\…; the
    // paths the mod builds take / like the scanner's.
    const [h, u] = [await $.env.get('HOME'), await $.env.get('USERPROFILE')]
    home = (((await $.env.get('OS')) === 'Windows_NT' ? u ?? h : h ?? u) ?? '').replace(/\\/g, '/')
    sessionId = await $.session.id()
    const now = Date.now()
    await upsert($, 'main', { project: projectOf(root) }, { ...blank('main', now), title: t.mainSession, how: t.claudeSession, status: 'idle', cwd: root, sid: sessionId, journal: journalOf(root, sessionId) })
    // Right after the session's own row exists (its first draw is not an empty list) and before the slower setup below.
    synced = await wanted($)
    if (synced) void openPane($).catch(() => {})
    os = (await $.env.get('OS')) === 'Windows_NT' ? 'win'
      : (await $.process.run(['uname', '-s']).catch(() => undefined))?.stdout.trim() === 'Linux' ? 'linux' : 'mac'
    await $.command.register({ name: 'agent-radar', description: t.cmdDescription })
    const onBeat = () => {
      // Another chat's open or close arrives within SYNC_BEATS: every chat asking the store each beat kept it hot.
      if (beat++ % SYNC_BEATS === 0) void syncPane($).catch(() => {})
      void poll($)
    }
    // Each chat has its own place in the 3 s, so chats reloaded together do not all find the shared scan stale at once.
    $.clock.after(1 + [...sessionId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 2999, 0), () => {
      onBeat()
      $.clock.every(3000, onBeat)
    })
    $.clock.every(1000, () => { if (placed) void read($, agents).then(l => { if (l.some(a => a.status === "running")) return update($, tick, n => n + 1) }).catch(() => {}) })
    return next(e)
  })

  // A client back on the session sees the rows at once, not after the next beat.
  on('session.attach', async ($, e, next) => {
    const r = await next(e)
    void poll($)
    return r
  })

  on('command.run', { command: 'agent-radar' }, async $ => {
    await $.store.set('open', true)
    await openPane($)
    return { text: t.opened }
  })

  // Closed by hand: the other chats close it too. Closes made by this mod (syncPane) or an unload change nothing.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    if (e.origin.kind === 'person') await $.store.set('open', false)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (r.deny || !r.agentId) return r
    const how = e.workflow ? 'Workflow' : e.isTeammate ? 'Teammate' : e.fork ? 'Fork' : e.background ? 'Agent · ' + t.bg : 'Agent'
    await upsert(
      $, r.agentId,
      {
        parentId: e.parentAgentId ?? 'main', title: e.description || e.subagentType, model: r.model.replace(/^claude-/, ''),
        how: how + ' · ' + e.subagentType, prompt: e.prompt, atype: e.subagentType, cwd: e.cwd ?? root,
        cmd: `Agent({ subagent_type: "${e.subagentType}", model: "${e.model ?? 'inherit'}", background: ${e.background}${e.cwd ? `, cwd: "${e.cwd}"` : ''} })`,
      },
      blank(r.agentId, Date.now()),
    )
    return r
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await turned($, 'running')
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    // Its turn over, this session may still be at work, its background agents being so: the next poll has the engine's
    // word on it. An engine with none leaves it idle.
    if (id === undefined) {
      if (!(await engineState($))) await turned($, 'idle')
      return next(e)
    }
    // A listed agent's status is corrected by the next poll; a workflow agent is never listed, so this is its end.
    const listed = (await $.agent.list()).find(a => a.id === id)
    await upsert($, id, listed ? { status: listed.status, t1: ENDED.has(listed.status) ? Date.now() : undefined }
      : { status: e.isAborted ? 'killed' : 'completed', t1: Date.now() })
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const r = yield* next(e)
    const u = r.usage
    if (u) {
      const id = e.agentId ?? 'main'
      await update($, agents, list => {
        const found = list.some(a => a.id === id)
        const base = found ? list : [...list, blank(id, Date.now())]
        return base.map(a =>
          a.id !== id ? a : {
            ...a, model: (u.model || e.model).replace(/^claude-/, ''), effort: typeof e.effort === 'string' ? e.effort : a.effort,
            tokIn: a.tokIn + u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens,
            tokOut: a.tokOut + u.output_tokens,
            // The cache too, so the details split the input as the journal does, on top of what it said.
            stats: {
              ...a.stats, lastAt: Date.now(),
              cacheRead: (a.stats?.cacheRead ?? 0) + u.cache_read_input_tokens, cacheWrite: (a.stats?.cacheWrite ?? 0) + u.cache_creation_input_tokens,
            },
          })
      })
    }
    return r
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const cmd = e.command, bg = !!e.run_in_background, codex = CODEX.test(cmd)
    const id = 'cx:' + e.tool_use_id, sid = e.tool_use_id
    // Every background command is listed with the others, an agent launch under its family's mark.
    const shell: Shell = { id: sid, cmd, title: e.description, t0: Date.now(), status: 'running', kind: kindOf(cmd) }
    if (bg) await update($, shells, l => trimShells([...l, shell]))
    const p = parseCodex(cmd)
    if (codex) await upsert($, id, {}, {
      id, parentId: e.agentId ?? 'main', project: here || projectOf(root), title: e.description || p.prompt || 'codex exec',
      model: p.model ?? 'codex', family: 'codex', effort: p.effort, tokIn: 0, tokOut: 0, t0: Date.now(),
      status: 'running', how: bg ? 'codex exec · ' + t.bg : 'codex exec', cmd, cwd: root,
    })
    const r = await next(e)
    const failed = !!(r.deny || r.isError)
    const taskId = (r.result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId
    if (bg) await update($, shells, l => l.map(s => (s.id !== sid ? s : failed ? { ...s, status: 'failed', t1: Date.now() } : { ...s, taskId, at: Date.now() })))
    // A foreground command the engine moved to the background itself (its timeout ran out, a message came in, Ctrl+B)
    // comes back with a task and still runs: it is a background command from here on.
    const moved = !bg && !failed && !!taskId
    if (moved) await update($, shells, l => trimShells([...l, { ...shell, taskId }]))
    if (codex && !bg && !moved) await upsert($, id, { status: failed ? 'failed' : 'completed', t1: Date.now() })
    else if (codex && taskId) await upsert($, id, { taskId, how: 'codex exec · ' + t.bg })
    return r
  }).catch(($, e, next) => next(e))

  // A Monitor is a background watch: it sits with the background commands until its deadline.
  on('tool.call', { tool: 'Monitor' }, async ($, e, next) => {
    if (!e.command) return next(e)
    const id = e.tool_use_id, t0 = Date.now()
    await update($, shells, l => trimShells([...l, { id, cmd: e.command!, title: e.description, t0, status: 'running', kind: 'monitor' as const, until: t0 + Math.min(e.timeout_ms || 300000, 1800000) }]))
    const r = await next(e)
    const taskId = (r.result as { taskId?: string } | undefined)?.taskId
    await update($, shells, l => l.map(s => (s.id !== id ? s : r.deny || r.isError ? { ...s, status: 'failed', t1: Date.now() } : { ...s, taskId })))
    return r
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const r = await next(e)
    const task = (r.result as { task_id?: string } | undefined)?.task_id ?? e.task_id ?? e.shell_id
    if (task && !r.deny && !r.isError) await endTask($, task)
    return r
  }).catch(($, e, next) => next(e))

  // The notification a background task sends when it ends; a codex run with no rollout of its own ends here.
  // The queue's record of it comes the moment the task ends, the row itself only once the tool then running is done.
  // It runs on every row the session keeps, so it never holds the row up: the row goes on first, the mark follows.
  on('session.append', async ($, e, next) => {
    const r = await next(e)
    try {
      const end = e.door === 'queue' || e.origin?.kind === 'task-notification'
        ? taskEnded((e.message?.content ?? []).map(b => ('text' in b && typeof b.text === 'string' ? b.text : '')).join('')) : undefined
      if (end) void update($, agents, l => l.map(a => (a.id === 'cx:' + end.toolUseId && openBg(a) ? { ...a, status: end.status, t1: Date.now() } : a))).catch(() => {})
      if (end) void endShells($, { [end.toolUseId]: end.status }).catch(() => {})
    } catch {}
    return r
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Input = 'Input' in els ? els.Input : undefined
    // Drawings only where they are drawn: the terminal resolves an Svg element too, but paints it as an empty box,
    // so it gets the text fallbacks instead.
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const view = await read($, viewA)
    await read($, tick)
    const bgCmds = view.scope === 'proj' ? (await read($, shells)).map(s => shellNow(s, Date.now())) : []
    const mine = await read($, agents)
    const all = view.scope === 'proj' ? mine : await read($, others)
    // This chat's own session, marked in both scopes: its row here, and its journal's row among all sessions.
    // Asked live: after a resume or /clear the process goes on under another id than the one session start saw.
    const meSid = (await Promise.resolve().then(() => $.session.id()).catch(() => undefined)) || mine.find(a => a.id === 'main')?.sid
    const isMe = (a: Agent) => a.id === 'main' || (!!meSid && a.sid === meSid)
    const hidden = new Set(view.hidden ?? [])
    const pinned = new Set(view.pinned ?? [])
    const collapsed = new Set(view.collapsed ?? [])
    // Hiding an agent hides everything it launched, so a hidden root takes its whole tree with it.
    const allById = new Map(all.map(a => [a.id, a]))
    const isHidden = (a?: Agent): boolean => !!a && (hidden.has(a.id) || isHidden(a.parentId ? allById.get(a.parentId) : undefined))
    const now = Date.now()
    // Current: at work, waiting for its person, or not ended and active within the window. A subagent left waiting since
    // yesterday is not.
    const current = (a: Agent) => a.status === 'running' || a.status === 'asks' || a.live || (!ENDED.has(a.status) && now - (a.stats?.lastAt ?? a.t1 ?? a.t0) < ACTIVE_MIN * 60e3)
    // Every ancestor (from `pool`) of a listed row is listed with it, so a child is never drawn as a root of its own:
    // a quiet session whose subagent still runs, a parent past the row budget.
    const withParents = (rows: Agent[], pool: Agent[]) => {
      const by = new Map(pool.map(a => [a.id, a]))
      const out = new Map(rows.map(a => [a.id, a]))
      for (const a of rows) for (let p = by.get(a.parentId ?? ''); p && !out.has(p.id); p = by.get(p.parentId ?? '')) out.set(p.id, p)
      return [...out.values()]
    }
    const visible = all.filter(a => !isHidden(a))
    const list = withParents(visible.filter(a => view.showDone || a.id === 'main' || current(a)), visible)
    const ctxOf = (a: Agent) => {
      const w = a.stats?.ctxWindow ?? (a.family === 'claude' ? claudeWindow : 0)
      return a.stats?.ctx && w ? Math.min(1, a.stats.ctx / w) : undefined
    }
    const cols = e.props.bodyColumns ?? 100
    const web = e.surface !== 'terminal'
    // Narrowing steps: the launch column goes first, then effort shrinks to a two-character code and models to their
    // short names, then TIME goes, and only then do rows become two-line cards. TIME goes when the narrowed row's fixed
    // cells (padding, dot, model, effort, tokens, context, thinking, time and the seven gaps) leave the title fewer
    // than MIN_TITLE cells; cards come when the same row without TIME and its gap does. The table has no header row:
    // each cell reads by its look, and the details name everything.
    const narrowRow = 2 + 2 + W.modelShort + W.effShort + (web ? W.bar : 4 + 1 + W.bar) + W.ctx + W.thk + W.time + 7
    const showTime = cols >= narrowRow + MIN_TITLE
    const compact = cols < narrowRow - W.time - 1 + MIN_TITLE, tight = cols < 88, showHow = cols >= 96, showEff = true
    const effW = tight ? W.effShort : W.eff, modelW = tight ? W.modelShort : W.model
    // Token column: count over a bar (desktop), count beside a bar (terminal); narrowed with the effort column.
    const barW = web ? (tight ? W.bar : W.bar + 2) : W.bar, numW = tight ? 4 : W.tok
    const fmtTok = tight ? fmtKShort : fmtK
    // A card's second line still has room for the five-square effort meter down to this width: padding, dot, model,
    // meter, tokens, context, thinking, their gaps and a few cells of tree indent.
    const cardEffLong = cols >= 2 + 2 + W.cmodel + W.eff + barW + W.ctx + W.thk + 6 + 6
    // A Button's width in cells, for the lines that shorten their labels rather than wrap. The terminal frames a label
    // as `[ label ]`. A desktop sets it in a proportional face inside a little over two cells of padding: a letter
    // takes less than a cell there, a mark (◉ ☑ ●) more; measured on Claude Desktop, with other alphabets counted whole.
    const btnW = (label: string) => (web
      ? 2.3 + [...label].reduce((w, ch) => w + (ch > '\u2000' ? 1.3 : ch > '\u007f' ? 1 : 0.85), 0)
      : 4 + label.length)
    const setView = (p: Partial<View>) => update($, viewA, v => ({ ...v, ...p }))
    // How many chats wait for their person, on the whole machine whichever tab shows: under This session the others are
    // known by their journals alone, and its own row, brought up to date by the engine, stands for itself.
    const asking = view.scope === 'all' ? list.filter(a => a.status === 'asks').length
      : (await read($, asks)).filter(id => !hidden.has(id)).length + Number(mine.some(a => a.id === 'main' && a.status === 'asks'))
    const only = view.scope === 'all' && view.asksOnly ? 'asks' : view.runningOnly ? 'running' : undefined
    const running = list.filter(a => a.status === 'running').length
    const tokIn = list.reduce((s, a) => s + a.tokIn, 0), tokOut = list.reduce((s, a) => s + a.tokOut, 0), tok = tokIn + tokOut
    // The counters double as switches, all on by default: one switched off leaves its agents out of the list.
    // The counts stay those of the whole list.
    const off = new Set(view.off ?? [])
    const listed = list.filter(a => !off.has(a.family) && (!only || a.status === only))
    // Claude Desktop draws nothing at all past a couple of thousand elements: past MAX_ROWS the oldest ended rows go.
    const keep = new Set([...listed].sort((x, y) => +ENDED.has(x.status) - +ENDED.has(y.status) || (y.live ? now : y.t1 ?? now) - (x.live ? now : x.t1 ?? now))
      .slice(0, MAX_ROWS).map(a => a.id))
    // A switched-off family's rows are no parents here; a running-only list still shows the parent of a running row.
    const shown = withParents(listed.filter(a => keep.has(a.id) || a.id === 'main' || a.id === view.sel), list.filter(a => !off.has(a.family)))
    const shownIds = new Set(shown.map(a => a.id))
    const left = listed.filter(a => !shownIds.has(a.id)).length
    const maxTok = Math.max(1, ...shown.map(a => a.tokIn + a.tokOut))
    // TIME is as wide as the longest time shown, up to the room "21h30m" needs, so a list of minutes keeps no empty
    // cells beside THKG; centered there on graphical surfaces, as the columns before it are. The narrowing above counts
    // its widest, so a growing time never moves the list to another step.
    const timeW = Math.min(W.time, Math.max(2, ...shown.map(a => fmtT(timeOf(a, now)).length)))
    const timeAlign = web ? 'center' : 'flex-end'
    // 'main' stands for this session: in "All" it is the scanned row carrying this session's id.
    const selId = view.sel === 'main' && view.scope === 'all' ? shown.find(a => a.family === 'claude' && a.sid === meSid)?.id : view.sel
    const sel = shown.find(a => a.id === selId)
    // A pinned agent and everything under it form the first group; the rest group by project.
    const byId = new Map(shown.map(a => [a.id, a]))
    const rootOf = (a: Agent): Agent => (a.parentId && byId.has(a.parentId) ? rootOf(byId.get(a.parentId)!) : a)
    const PINNED = ' pinned'
    const groupOf = (a: Agent) => (pinned.has(rootOf(a).id) ? PINNED : rootOf(a).project.toLowerCase())
    const projects = [...new Map(shown.map(a => [groupOf(a), groupOf(a) === PINNED ? t.pinnedGroup : rootOf(a).project])).entries()].sort(([x], [y]) => x.localeCompare(y))

    // A row's state: a dot in its color, and for a chat that waits for its person a mark of its own, so it is told by
    // shape as well. Its words follow the title (`askWords`) wherever that keeps its narrowest width beside them, and
    // on the terminal, which wraps a title it has no room for, the whole of it and its star or chevron.
    const dot = (status: string) => status !== 'asks' ? <Text color={C[status] ?? C.muted}>●</Text>
      : Svg ? <Svg source={ICONS.asks!} alt={t.status.asks!} width={15} height={15} /> : <Text bold color={C.asks}>?</Text>
    const askWords = (a: Agent, room: number) => a.status === 'asks' && room >= Math.max(MIN_TITLE, web ? 0 : a.title.length + 3) + t.status.asks!.length + 3 && (
      <Box key={'w' + a.id.slice(-48)} flexShrink={0} marginLeft={1}><Text bold color={C.asks} backgroundColor={web ? C.asks + '26' : undefined}>{` ${t.status.asks} `}</Text></Box>
    )
    const time = (a: Agent) => <Text mono={web || undefined} bold={a.status === 'asks' || undefined} color={a.status === 'asks' ? C.asks : undefined} dimColor={!!a.t1}>{fmtT(timeOf(a, now))}</Text>

    // A 3 px bar stretched across its cell, so the number above sits close and the row stays one line plus a hair.
    const thinBar = (share: number, color: string, alt = Math.round(share * 100) + '%') =>
      Svg && <Svg source={meter(share, color, 360, 4).replace('<svg ', '<svg preserveAspectRatio="none" ')} alt={alt} height={3} />
    // A share as the CTX column draws it: the percent over a bar, colored by `colorOf`; a dash where there is none.
    const pctCell = (key: string, w: number, s: number | undefined, colorOf: (s: number) => string) => {
      const pct = s === undefined ? '—' : Math.round(s * 100) + '%'
      const color = s === undefined ? C.muted : colorOf(s)
      const fill = s ? Math.max(1, Math.round(s * w)) : 0
      return web ? (
        <Box key={key} width={w} flexShrink={0} flexDirection="column" alignItems="center">
          <Text mono size="footnote" color={color}>{pct}</Text>
          {Svg
            ? <Box width={w} flexShrink={0}>{thinBar(s ?? 0, color!, pct)}</Box>
            : <Box width={w} flexShrink={0} overflow="hidden">
                <Text mono color={color}>{'━'.repeat(fill)}</Text>
                <Text mono color={C.muted} dimColor>{'━'.repeat(w - fill)}</Text>
              </Box>}
        </Box>
      ) : (
        <Box key={key} width={w} flexShrink={0} justifyContent="flex-end"><Text color={color}>{pct}</Text></Box>
      )
    }
    // Share of the context window in use, colored by how full it is.
    const ctxCell = (a: Agent) => pctCell('x' + a.id.slice(-40), W.ctx, ctxOf(a), ctxColor)
    // Share of the output spent thinking, in pinks of its own, where the journal counts it.
    const thinkCell = (a: Agent) => pctCell('h' + a.id.slice(-40), W.thk, a.stats?.thinkShare, thinkColor)
    // Tokens spent: the count in small type over a bar scaled to the busiest agent shown (desktop); count and bar side by side (terminal).
    const tokCell = (a: Agent) => {
      const t = a.tokIn + a.tokOut
      const filled = Math.max(t ? 1 : 0, Math.round((t / maxTok) * barW))
      return web ? (
        <Box key={'k' + a.id.slice(-40)} width={barW} flexShrink={0} flexDirection="column" alignItems="center">
          <Text mono size="footnote">{fmtTok(t)}</Text>
          {Svg
            ? <Box width={barW} flexShrink={0}>{thinBar(t / maxTok, C[a.family]!)}</Box>
            : <Box width={barW} flexShrink={0} overflow="hidden">
                <Text mono color={C[a.family]}>{'━'.repeat(filled)}</Text>
                <Text mono color={C.muted} dimColor>{'━'.repeat(barW - filled)}</Text>
              </Box>}
        </Box>
      ) : (
        <Box key={'k' + a.id.slice(-40)} flexDirection="row" gap={1} flexShrink={0}>
          <Box width={numW} flexShrink={0} overflow="hidden" justifyContent="flex-end"><Text>{fmtTok(t)}</Text></Box>
          <Box width={barW} flexShrink={0} overflow="hidden">
            <Text color={C[a.family]}>{'━'.repeat(filled)}</Text>
            <Text color={C.muted} dimColor>{'━'.repeat(barW - filled)}</Text>
          </Box>
        </Box>
      )
    }
    // Effort as five squares, the filled ones all in the level's color: low one white, medium two yellow, high three
    // green, xhigh four blue, max five purple; ultra fills all five in its rose.
    const effText = (effort?: string) => {
      const i = effIndex(effort)
      const n = Math.min(5, i + 1)
      return (
        <Text mono={web || undefined}>
          <Text color={n ? EFF_COLOR[i] : C.muted}>{n ? '■'.repeat(n) : '—'}</Text>
          <Text color={C.muted}>{n ? '□'.repeat(5 - n) : ''}</Text>
        </Text>
      )
    }
    // The wide effort cell: the level's name in its color over the squares, as CTX writes its percent over its bar; a
    // level not known here by its own word, in gray. The terminal's one-line rows keep the squares alone.
    const effLong = (effort?: string) => {
      if (!web) return effText(effort)
      const i = effIndex(effort)
      return (
        <Box flexDirection="column" alignItems="center">
          {!!effort && <Text mono size="footnote" color={EFF_COLOR[i] ?? C.muted}>{EFF_NAME[i] ?? effort}</Text>}
          {effText(effort)}
        </Box>
      )
    }
    // A bold two-character code in the level's color instead of five squares, for a pane too narrow for the full meter.
    const effShort = (effort?: string) => (
      <Text bold mono={web || undefined} color={EFF_COLOR[effIndex(effort)] ?? C.muted}>{effCode(effort)}</Text>
    )
    // A project's agents as one low pill per family next to its name (left out when the family has none there):
    // a square per agent, running in the family's color, those that wait for their person in amber, the rest gray. When
    // the squares would not fit on the header line, each pill holds bold numbers instead, in the same order and colors.
    const groupCubes = (list: Agent[], name: string) => {
      const fams = FAMILIES.filter(f => list.some(a => a.family === f))
      // Name, its gap, and per pill its squares plus about five cells of icon, padding and gap; the pane's padding.
      const counts = name.length + 1 + list.length + fams.length * 5 + 4 > cols
      return fams.map(f => {
        const mine = list.filter(a => a.family === f)
        const [live, ask] = ['running', 'asks'].map(st => mine.filter(a => a.status === st).length) as [number, number]
        const rest = mine.length - live - ask, color = BAR_COLOR[f]
        // Graphical surfaces: a rounded gray pill drawn as an image; the terminal: plain colored text.
        if (Svg) {
          const c = chip([{ n: live, color }, { n: ask, color: C.asks! }, { n: rest, color: C.muted! }], counts, MARK[f])
          return <Svg key={'q-' + f} source={c.source} alt={`${f} ${live}/${mine.length}`} width={c.w} height={c.h} />
        }
        return counts
          ? <Text key={'q-' + f} bold><Text color={color}>{String(live)}</Text>{ask ? <Text color={C.asks}>{' ' + ask}</Text> : ''}{rest ? <Text color={C.muted}>{' ' + rest}</Text> : ''}</Text>
          : <Text key={'q-' + f}><Text color={color}>{'■'.repeat(live)}</Text><Text color={C.asks}>{'■'.repeat(ask)}</Text><Text color={C.muted}>{'■'.repeat(rest)}</Text></Text>
      })
    }
    // The project header's mark: a drawn folder on graphical surfaces, a colored square in the terminal.
    const groupMark = (g: string) => {
      if (g === PINNED) return false
      const color = projectColor(g)
      return Svg
        ? <Svg key={'pm-' + g} source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${folderMark(color)}</svg>`} alt={g} width={18} height={18} />
        : <Text key={'pm-' + g} color={color}>■</Text>
    }
    // Fold toggle on a root row with children: a chevron, down when open and right when folded with the number of
    // agents under it in its own color. A text glyph inside the button, so the whole chevron takes the click.
    const foldBtn = (a: Agent, n: number) => {
      if (n <= 0) return false
      const folded = collapsed.has(a.id)
      // Desktop: solid bold ⏷ and ⏵ triangles at heading size, easy to see and hit; the terminal keeps
      // the wider ᐯ and ᐳ, which line up in its cells.
      return (
        <Button key={'v' + a.id.slice(-48)} plain onPress={() => void update($, viewA, v => ({
          ...v, collapsed: folded ? (v.collapsed ?? []).filter(x => x !== a.id) : [...(v.collapsed ?? []), a.id],
        }))}>
          {Svg ? <Text bold size="heading" color={C.muted}>{folded ? '⏵' : '⏷'}</Text>
            : <Text bold color={C.muted}>{folded ? 'ᐳ' : 'ᐯ'}</Text>}
          {folded ? <Text bold color={C.fresh}>{' ' + n}</Text> : ''}
          {' '}
        </Button>
      )
    }
    // What a one-line row has left for its title: the pane less the padding, the fixed cells and the gaps between them.
    const titleRoom = cols - (2 + 2 + modelW + effW + (web ? barW : numW + 1 + barW) + W.ctx + W.thk + (showTime ? W.time + 1 : 0) + (showHow ? W.how + 1 : 0) + 6)
    const row = (a: Agent, guide: string, fold?: ReturnType<typeof foldBtn>) => {
      const k = a.id.slice(-48)
      const isSel = a.id === selId
      return (
        <Box key={'r' + k} flexDirection="row" gap={1} paddingX={1} width="100%" alignItems="center" backgroundColor={isSel && web ? SOFT.sel : undefined} {...(isSel && web ? ROUND_SEL : {})}>
          <Box width={2} flexShrink={0}>{dot(a.status)}</Box>
          <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" flexDirection="row" alignItems="center">
            {guide && <Text mono={web || undefined} color={C.muted}>{guide}</Text>}
            {fold}
            {/* The title alone gives way to a long name, so the ↗ after it keeps its place and never runs into the model. */}
            <Box flexShrink={1} minWidth={0} overflow="hidden">
              {/* This chat's own session: a light blue tint on a Box around the title, since a desktop button
                  draws its label in its own color whatever the Text asks for. */}
              <Box flexShrink={1} minWidth={0} backgroundColor={isMe(a) ? ME : undefined}>
                <Button key={'t' + k} plain onPress={() => void setView({ sel: isSel ? undefined : a.id, note: undefined, confirm: undefined })}>
                  <Text bold={isSel} wrap="truncate-end">{pinned.has(a.id) && <Text color={C.waiting}>★ </Text>}{a.title}</Text>
                </Button>
              </Box>
            </Box>
            {askWords(a, titleRoom - guide.length - (a.open ? 2 : 0) - (a.via && !showHow ? 3 : 0))}
            {a.open && <Box flexShrink={0}>{openBtn(a)}</Box>}
            {a.via && !showHow && <Box flexShrink={0} marginLeft={1}>{viaMark(a)}</Box>}
          </Box>
          <Box width={modelW} flexShrink={0} overflow="hidden">
            <Text color={C[a.family]} backgroundColor={web ? SOFT[a.family] : undefined} wrap="truncate-end">{' ' + ((tight ? modelShort : modelLabel)(a.model) || '…') + ' '}</Text>
          </Box>
          {showEff && (
            <Box width={effW} flexShrink={0} overflow="hidden">
              {tight ? effShort(a.effort) : effLong(a.effort)}
            </Box>
          )}
          {tokCell(a)}
          {ctxCell(a)}
          {thinkCell(a)}
          {showTime && <Box key={'t' + k} width={timeW} flexShrink={0} overflow="hidden" justifyContent={timeAlign}>{time(a)}</Box>}
          {showHow && <Box width={W.how} flexShrink={0} overflow="hidden">{howCell(a)}</Box>}
        </Box>
      )
    }
    // A press on it opens that session's chat in Claude Desktop.
    // The family's mark, then the mechanism without the family's name, which the mark already says: Desktop, CLI,
    // exec · bg, Agent · Explore. Desktop apps keep their app's color, the rest are dim. Text alone on the terminal.
    const howCell = (a: Agent) => {
      const app = APPS[a.how]
      const color = app?.color
      if (!Svg) return <Text color={color} dimColor={!app} wrap="truncate-end">{a.how}</Text>
      return (
        <Box flexDirection="row" gap={1} alignItems="center" minWidth={0}>
          <Svg source={markOf(a)} alt={app?.mark || a.via ? a.how : a.family} width={16} height={16} />
          <Text color={color} dimColor={!app} wrap="truncate-end">{mechanism(a.how)}</Text>
        </Box>
      )
    }
    // A shell launch's terminal mark beside its title, wherever no launch column shows it: drawn on graphical
    // surfaces, a prompt in text on the terminal.
    const viaMark = (a: Agent) => a.via && (Svg
      ? <Svg key={'m' + a.id.slice(-48)} source={markOf(a)} alt={a.how} width={14} height={14} />
      : <Text key={'m' + a.id.slice(-48)} color={C.muted}>{'>_'}</Text>)
    const openBtn = (a: Agent) =>
      a.open && (
        <Button key={'o' + a.id.slice(-48)} plain onPress={() => run(opener(a.open!.url), t.chatOpened)}>
          {/* The same mark as the Chat action: ↗ in Claude's color for Code, in Cowork's for a task. */}
          <Text color={a.open.kind === 'code' ? C.claude : C.work}>{' ↗'}</Text>
        </Button>
      )
    // Narrow pane: one agent is two lines, task and time on top, model, effort and tokens under it.
    // `guide` and `cont` draw the tree in text where the surface joins box glyphs (the terminal); `pad` is their width.
    // The second line's cells are fixed, so a card narrower than they are gives them up step by step rather than run
    // past the pane's edge: the effort meter for its code, the model's name for its short one, then THKG, then CTX.
    // `inset` is what the tree takes beside the card (a desktop's rail, three cells a level). A chosen card's frame is
    // a hairline on a desktop, well inside the card's own padding, so it costs nothing here. The launch after them
    // shows only where a mark and a few letters of it fit.
    const cardNeed = (lv: number) => 2 + 2 + 1 + (lv < 2 ? W.cmodel : W.modelShort) + 1 + (lv ? W.effShort : W.eff) + 1
      + (web ? barW : numW + 1 + barW) + (lv < 4 ? 1 + W.ctx : 0) + (lv < 3 ? 1 + W.thk : 0)
    const card = (a: Agent, guide: string, cont: string, pad: number, fold?: ReturnType<typeof foldBtn>, inset = pad ? pad + 1 : 0) => {
      const k = a.id.slice(-48)
      const isSel = a.id === selId
      const room = cols - inset
      const lv = [cardEffLong ? 0 : 1, 2, 3].find(l => cardNeed(l) <= room) ?? 4
      // An app launcher's mark sits beside the title, its mechanism (Desktop, CLI) stays on the second line, and so
      // does a shell launch's terminal; other launchers keep mark and mechanism together there.
      const app = APPS[a.how]
      const icon = Svg && (app || a.via) && markOf(a)
      return (
        <Box key={'c' + k} flexDirection="column" paddingX={1} width="100%" backgroundColor={isSel && web ? SOFT.sel : undefined} {...(isSel && web ? ROUND_SEL : {})}>
          <Box flexDirection="row" gap={1} width="100%">
            {pad > 0 && <Box width={pad} flexShrink={0}><Text color={C.muted}>{guide}</Text></Box>}
            <Box width={2} flexShrink={0}>{dot(a.status)}</Box>
            <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" flexDirection="row" alignItems="center">
              {fold}
              {/* This chat's own session: a light blue tint on a Box around the title, since a desktop button
                  draws its label in its own color whatever the Text asks for. */}
              <Box flexShrink={1} minWidth={0} backgroundColor={isMe(a) ? ME : undefined}>
                <Button key={'t' + k} plain onPress={() => void setView({ sel: isSel ? undefined : a.id, note: undefined, confirm: undefined })}>
                  <Text bold={isSel} wrap="truncate-end">{pinned.has(a.id) && <Text color={C.waiting}>★ </Text>}{a.title}</Text>
                </Button>
              </Box>
              {/* The first line is the padding, the dot, the title, the marks after it and the time, a gap between each. */}
              {askWords(a, room - 2 - 2 - timeW - 2 - (a.open ? 3 : 0) - (icon || a.via ? 3 : 0))}
            </Box>
            {/* Outside the shrinking title, so a squeezed card truncates the title instead of piling these up. */}
            {(a.open || icon || a.via) && (
              <Box flexShrink={0} flexDirection="row" gap={1} alignItems="center">
                {openBtn(a)}
                {icon ? <Svg source={icon} alt={a.how} width={16} height={16} /> : viaMark(a)}
              </Box>
            )}
            <Box width={timeW} flexShrink={0} justifyContent="flex-end">{time(a)}</Box>
          </Box>
          {/* Second line: the same fixed cells on every card, so models, effort and tokens line up down the list. */}
          <Box flexDirection="row" gap={1} width="100%">
            {pad > 0 && <Box width={pad} flexShrink={0}><Text color={C.muted}>{cont}</Text></Box>}
            <Box width={2} flexShrink={0} />
            <Box width={lv < 2 ? W.cmodel : W.modelShort} flexShrink={0} overflow="hidden">
              <Text color={C[a.family]} backgroundColor={web ? SOFT[a.family] : undefined} wrap="truncate-end">{' ' + ((lv < 2 ? modelLabel : modelShort)(a.model) || '…') + ' '}</Text>
            </Box>
            {lv
              ? <Box width={W.effShort} flexShrink={0} alignItems="center">{effShort(a.effort)}</Box>
              : <Box width={W.eff} flexShrink={0} alignItems="center">{effLong(a.effort)}</Box>}
            {tokCell(a)}
            {lv < 4 && ctxCell(a)}
            {lv < 3 && thinkCell(a)}
            {room - cardNeed(lv) >= 6 && (
              <Box flexGrow={1} flexShrink={1} minWidth={0}>{icon
                ? <Text color={app?.color} dimColor={!app} wrap="truncate-end">{mechanism(a.how)}</Text>
                : howCell(a)}</Box>
            )}
          </Box>
        </Box>
      )
    }
    // Details grid cell: half the box on a narrow pane, so there are always two columns however far it is squeezed;
    // a fixed width on a wide one, so the cells flow three or four to a row.
    const fw = compact ? '50%' : W.field
    const field = (label: string, value: string) => (
      <Box key={'f' + label} flexDirection="column" width={fw} paddingRight={1}>
        <Text dimColor>{label}</Text>
        <Text wrap="truncate-end">{value}</Text>
      </Box>
    )
    const ago = (ms?: number) => (ms ? fmtT(now - ms) + t.ago : '—')
    // A chart on graphical surfaces, a glyph bar in the terminal.
    const chart = (source: string, alt: string, share?: number, color?: string) =>
      Svg ? <Svg source={source} alt={alt} /> : share !== undefined
        ? <Text><Text color={color}>{'━'.repeat(Math.round(share * 30))}</Text><Text color={C.muted}>{'━'.repeat(30 - Math.round(share * 30))}</Text></Text>
        : <Text dimColor>{alt}</Text>
    const legend = (items: [string, number | undefined, string][]) => (
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        {items.filter(([, v]) => (v ?? 0) > 0).map(([label, v, color]) => (
          <Text key={'l' + label}><Text color={color}>● </Text>{label + ' '}<Text bold>{fmtK(v ?? 0)}</Text></Text>
        ))}
      </Box>
    )
    // What can be done with an agent, by what the mod can reach: this session's own subagents and runs through
    // its tools, Claude Desktop sessions through the app's links, Codex through the shell.
    const say = (note: string) => update($, viewA, v => ({ ...v, note, confirm: undefined }))
    const run = (argv: string[], done: string) =>
      void $.process.run(argv).then(r => say(wentWell(argv, r.exitCode) ? done : t.failed + (r.stderr || r.exitCode).toString().slice(0, 200)), () => say(t.cannotRun + argv[0]))
    // A refused or failed call says why; one that went through runs `then` too.
    const tool = (args: Parameters<typeof $.tool.call>[0], done: string, then?: () => Promise<unknown>) =>
      void $.tool.call(args).then(r => {
        if ('deny' in r && r.deny) return say(t.denied + r.deny)
        if ('isError' in r && r.isError) return say(t.failed + String(('text' in r && r.text) || '').slice(0, 200))
        return Promise.resolve(then?.()).then(() => say(done))
      }, err => say(t.failed + String(err).slice(0, 200)))
    const copy = (text: string, what: string) =>
      void $.ui.copy({ text, surface: e.surface }).then(r => say(r.isCopied ? t.copied(what) : t.noClipboard))
    // Terminal.app on macOS; elsewhere terminals differ too much to drive, so the command goes to the clipboard.
    // On Windows, Windows Terminal where it is installed, with PowerShell in it; the clipboard gets PowerShell's words.
    const terminal = (cwd: string, cmd: string, done: string) => {
      if (os === 'mac')
        return run(['osascript', '-e', `tell application "Terminal" to do script "${asq(`cd ${shq(cwd)} && ${cmd}`)}"`, '-e', 'tell application "Terminal" to activate'], done)
      const typed = os === 'win' ? `cd ${psq(cwd)}; ${cmd}` : `cd ${shq(cwd)} && ${cmd}`
      if (os !== 'win') return copy(typed, t.launchWhat)
      void $.process.run(['wt', '-d', winPath(cwd), 'powershell', '-NoExit', '-Command', cmd])
        .then(r => (r.exitCode === 0 ? say(done) : copy(typed, t.launchWhat)), () => copy(typed, t.launchWhat))
    }
    // One colored glyph and one word per action.
    const btn = (key: string, icon: string, word: string, color: string, onPress: () => void, primary?: boolean) => (
      <Button key={key + sel?.id.slice(-32)} variant={primary ? 'primary' : undefined} onPress={onPress}>
        <Text color={primary ? undefined : color}>{icon}</Text>{' ' + word}
      </Button>
    )
    // This session's background shell commands: a folded section under the agents, each command opening its own
    // details. Newest first; the command line is all there is to tell them apart when Claude gave no description.
    // An agent launch carries its family's mark, as in the rows above; a watch an eye, since it looks for something;
    // a command that sleeps and checks until something happens an hourglass; a plain command the prompt. The terminal
    // has no eye or hourglass that every font draws, so there a dotted circle and a clock face stand for them.
    const kindMark = (s: Shell) => s.kind && s.kind in GLYPH
      ? (Svg ? <Svg source={ICONS[s.kind]!} alt={s.kind} width={16} height={16} /> : <Text color={C[s.kind]}>{GLYPH[s.kind as Family]}</Text>)
      : (s.kind === 'monitor' || s.kind === 'wait') && Svg ? <Svg source={ICONS[s.kind === 'wait' ? 'wait' : 'watch']!} alt={s.kind} width={16} height={16} />
      : <Text color={C.muted}>{s.kind === 'monitor' ? '⊙' : s.kind === 'wait' ? '◔' : '❯'}</Text>
    const shellRows = () => {
      if (!bgCmds.length) return []
      const active = bgCmds.filter(s => !ENDED.has(s.status))
      const open = !view.shellsFolded
      // A choice of two like the scope above, the running commands by default. A pane too narrow for the line
      // shortens it as the scope's is, rather than wrap: the radio marks go, the chosen one staying primary, then the
      // running ones are a dot and their count, as on the counters' line, and last the count of all stands alone.
      const word = tight ? t.shellsShort : t.shells
      const picks = (lv: number) => [!view.shellsAll, !!view.shellsAll].map((chosen, all) =>
        (lv ? '' : chosen ? '◉ ' : '○ ') + (all ? (lv < 3 ? t.shellsAll(bgCmds.length) : String(bgCmds.length)) : lv < 2 ? t.shellsActive(active.length) : '● ' + active.length))
      const [actLabel, allLabel] = [0, 1, 2].map(picks).find(p => 2 + 2 + word.length + 1 + btnW(p[0]!) + 1 + btnW(p[1]!) <= cols) ?? picks(3)
      const pick = (key: string, chosen: boolean, label: string, all: boolean) => (
        <Button key={key} variant={chosen ? 'primary' : undefined} onPress={() => void update($, viewA, v => ({ ...v, shellsAll: all, shellsFolded: false }))}>
          {label}
        </Button>
      )
      const out = [
        <Box key="sh-head" flexDirection="row" gap={1} alignItems="center" flexWrap="wrap" paddingX={1} marginTop={1}>
          <Button key="sh-fold" plain onPress={() => void update($, viewA, v => ({ ...v, shellsFolded: open }))}>
            {Svg ? <Text bold size="heading" color={C.muted}>{open ? '⏷' : '⏵'}</Text> : <Text bold color={C.muted}>{open ? 'ᐯ' : 'ᐳ'}</Text>}
            <Text bold>{' ' + word}</Text>
          </Button>
          {pick('sh-active', !view.shellsAll, actLabel!, false)}
          {pick('sh-all', !!view.shellsAll, allLabel!, true)}
        </Box>,
      ]
      if (!open) return out
      for (const s of [...(view.shellsAll ? bgCmds : active)].reverse()) {
        const isOpen = view.shellSel === s.id
        out.push(
          <Box key={'sh-' + s.id} flexDirection="row" paddingX={1} backgroundColor={isOpen ? SOFT.sel : undefined}>
            <Box width={2} flexShrink={0}><Text color={C[s.status] ?? C.muted}>●</Text></Box>
            <Box width={3} flexShrink={0}>{kindMark(s)}</Box>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Button key={'shb-' + s.id} plain onPress={() => void update($, viewA, v => ({ ...v, shellSel: isOpen ? undefined : s.id, confirm: undefined }))}>
                <Text wrap="truncate-end">{s.title || s.cmd.split('\n')[0]!}</Text>
              </Button>
            </Box>
            <Box width={W.time} flexShrink={0} justifyContent="flex-end"><Text mono dimColor>{fmtT((s.t1 ?? now) - s.t0)}</Text></Box>
          </Box>,
        )
        if (isOpen) out.push(
          <Box key={'shd-' + s.id} flexDirection="column" gap={1} paddingX={2} paddingY={1} marginX={1} borderStyle="round" borderColor={C.rail}>
            <Text color={C[s.status] ?? C.muted}>{t.status[s.status] ?? s.status}</Text>
            <Box flexDirection="row" flexWrap="wrap">
              {field(t.started, ago(s.t0))}
              {field(t.took, fmtT((s.t1 ?? now) - s.t0))}
            </Box>
            <Text mono wrap="wrap">{s.cmd.slice(0, 2000)}</Text>
            <Box flexDirection="row" flexWrap="wrap" gap={1}>
              {s.taskId && !ENDED.has(s.status) && (view.confirm === 'sh:' + s.id
                ? btn('sh-stop-yes', '■', t.btn.sure, C.failed!, () => tool({ tool: 'TaskStop', task_id: s.taskId! }, t.stopped, () => endTask($, s.taskId!)), true)
                : btn('sh-stop', '■', t.btn.stop, C.failed!, () => void update($, viewA, v => ({ ...v, confirm: 'sh:' + s.id, note: t.confirmStop }))))}
              {btn('sh-cmd', '⧉', t.btn.cmd, C.muted!, () => copy(s.cmd, t.launchWhat))}
            </Box>
          </Box>,
        )
      }
      return out
    }
    const actions = (a: Agent) => {
      const mine = view.scope === 'proj'
      const sub = mine && a.family === 'claude' && a.id !== 'main' && !scanned(a)
      const stopId = sub ? a.id : a.taskId
      const out: ReturnType<typeof Button>[] = []
      if (a.open) out.push(btn('a-open', '↗', t.btn.chat, C.claude!, () => run(opener(a.open!.url), t.chatOpened), true))
      // Only the session this mod runs in can be compacted from here; in "All sessions" it is the row with its id.
      if (a.family === 'claude' && a.sid === meSid)
        out.push(btn('a-compact', '⇊', t.btn.compact, C.fresh!, () => void $.session.compact().then(r => say('skip' in r && r.skip ? t.compactSkipped + r.skip : t.compacted), err => say(t.compactFailed + String(err).slice(0, 200)))))
      // Handoff opens Claude Desktop, which has no Linux build.
      if (os !== 'linux' && a.cwd && a.journal && (a.family === 'codex' || a.sid))
        out.push(btn('a-hand', '⇄', t.btn.handoff, C.work!, () => run(opener(handoffUrl(a.cwd!, a.title, a.journal!)), t.handedOff)))
      if (stopId && !ENDED.has(a.status))
        out.push(view.confirm === a.id
          ? btn('a-stop-yes', '■', t.btn.sure, C.failed!, () => tool({ tool: 'TaskStop', task_id: stopId }, t.stopped, () => endTask($, stopId)), true)
          : btn('a-stop', '■', t.btn.stop, C.failed!, () => void update($, viewA, v => ({ ...v, confirm: a.id, note: t.confirmStop }))))
      if (sub && !ENDED.has(a.status))
        out.push(btn('a-ask', '?', t.btn.status, C.fresh!, () => tool({ tool: 'SendMessage', to: a.id, summary: 'Agent Radar', message: t.askStatus }, t.asked)))
      if (sub && a.prompt && a.atype)
        out.push(btn('a-again', '↻', t.btn.again, C.running!, () => void $.agent.spawn({ prompt: a.prompt!, description: a.title, subagentType: a.atype! }).then(r => say('deny' in r && r.deny ? t.denied + r.deny : t.restarted), err => say(t.failed + String(err).slice(0, 200)))))
      // The same session opened in its own CLI in Terminal. Antigravity's app keeps its conversations apart from agy's.
      if (a.sid && a.cwd && a.how !== 'Antigravity')
        out.push(btn('a-cli', '❯_', t.btn.cli, C[a.family]!, () =>
          terminal(a.cwd!, { claude: 'claude --resume ', codex: 'codex resume ', agy: 'agy --conversation ' }[a.family] + shq(a.sid!), t.inTerminal)))
      if (a.cwd) out.push(btn('a-dir', '🗀', t.btn.folder, C.work!, () => run(opener(a.cwd!), t.folderOpened)))
      if (a.journal) out.push(btn('a-log', '≡', t.btn.logs, C.muted!, () => run(reveal(a.journal!), t.logShown)))
      if (a.cmd) out.push(btn('a-cmd', '⧉', t.btn.cmd, C.muted!, () => copy(a.cmd!, t.launchWhat)))
      out.push(btn('a-id', '⧉', t.btn.id, C.muted!, () => copy(a.sid ?? a.id, t.idWhat)))
      out.push(btn('a-pin', pinned.has(a.id) ? '★' : '☆', pinned.has(a.id) ? t.btn.unpin : t.btn.pin, C.waiting!, () =>
        void update($, viewA, v => ({ ...v, pinned: pinned.has(a.id) ? (v.pinned ?? []).filter(x => x !== a.id) : [...(v.pinned ?? []), a.id] }))))
      out.push(btn('a-hide', '⊘', t.btn.hide, C.muted!, () => void update($, viewA, v => ({ ...v, hidden: [...(v.hidden ?? []), a.id], sel: undefined, note: undefined }))))
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" flexWrap="wrap" gap={1}>{out}</Box>
          {sub && !ENDED.has(a.status) && Input && (
            <Input key={'msg' + a.id.slice(-32)} placeholder={t.messagePlaceholder} submitLabel={t.send}
              onSubmit={text => text.trim() && tool({ tool: 'SendMessage', to: a.id, summary: 'Agent Radar', message: text }, t.messageSent)} />
          )}
        </Box>
      )
    }
    const detail = sel && (() => {
      const st = sel.stats ?? {}
      const fam = C[sel.family]!
      const cr = st.cacheRead ?? 0, cw = st.cacheWrite ?? 0
      const fresh = Math.max(0, sel.tokIn - cr - cw)
      const n = effIndex(sel.effort) + 1
      const ctxShare = ctxOf(sel)
      const win = st.ctxWindow ?? (sel.family === 'claude' ? claudeWindow : 0)
      return (
        <Box key="detail" flexDirection="column" gap={1} borderStyle="round" borderColor={fam} paddingX={2} paddingY={1} marginY={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            {dot(sel.status)}
            <Text bold>{sel.title}</Text>
            {openBtn(sel)}
            <Box flexGrow={1} />
            <Text color={C[sel.status] ?? C.muted} backgroundColor={web ? (C[sel.status] ?? C.muted) + '26' : undefined}>{' ' + (t.status[sel.status] ?? sel.status) + ' '}</Text>
          </Box>
          <Box flexDirection="row" flexWrap="wrap" columnGap={compact ? 0 : 2} rowGap={1}>
            <Box flexDirection="column" width={fw} paddingRight={1}>
              <Text dimColor>{t.f.model}</Text>
              <Text color={fam} backgroundColor={web ? SOFT[sel.family] : undefined} wrap="truncate-end">{' ' + (sel.model || '—') + ' '}</Text>
            </Box>
            <Box flexDirection="column" width={fw} paddingRight={1}>
              <Text dimColor>{t.f.effort}</Text>
              <Text>{effText(sel.effort)}<Text color={n ? EFF_COLOR[n - 1] : undefined}>{' ' + (sel.effort ?? '')}</Text></Text>
            </Box>
            {sel.asks && field(t.f.asks, t.asksWhat[sel.asks] ?? sel.asks)}
            {/* A chat's time in its present state, and then how long ago it began, which the row does not tell. */}
            {field((sel.since && t.forHow[sel.status]) || t.f.running, fmtT(timeOf(sel, now)))}
            {!!sel.since && field(t.f.begun, ago(sel.t0))}
            {field(t.f.activity, ago(st.lastAt))}
            {st.requests !== undefined && field(t.f.requests, String(st.requests) + (st.turns ? ` · ${st.turns} ${t.f.turns}` : ''))}
            <Box flexDirection="column" width={fw} paddingRight={1}>
              <Text dimColor>{t.f.launch}</Text>
              {howCell(sel)}
            </Box>
            {field(t.f.project, sel.project + (st.branch && st.branch !== 'HEAD' ? ' · ' + st.branch : ''))}
          </Box>
          <Box flexDirection="column">
            <Text><Text dimColor>{t.tokens}</Text><Text bold>{fmtK(sel.tokIn + sel.tokOut)}</Text></Text>
            {chart(stackBar([
              { v: fresh, color: C.fresh! }, { v: cr, color: C.cache! }, { v: cw, color: C.waiting! }, { v: sel.tokOut, color: fam },
            ]), t.breakdown)}
            {legend([[t.legend.fresh, fresh, C.fresh!], [t.legend.cacheRead, cr, C.cache!], [t.legend.cacheWrite, cw, C.waiting!], [t.legend.out, sel.tokOut, fam]])}
          </Box>
          {/* How much of the output went to thinking: the models whose journals count it apart, every family's here. */}
          {st.thinkShare !== undefined && (
            <Box flexDirection="column">
              <Text>
                <Text dimColor>{t.thinking}</Text><Text bold>{fmtK(st.reasoning ?? 0)}</Text>
                <Text dimColor>{' · '}<Text color={thinkColor(st.thinkShare)} bold>{Math.round(st.thinkShare * 100) + '%'}</Text>{t.ofOutput}</Text>
              </Text>
              {chart(meter(st.thinkShare, thinkColor(st.thinkShare)), t.thinkAlt, st.thinkShare, thinkColor(st.thinkShare))}
            </Box>
          )}
          {st.ctx !== undefined && (
            <Box flexDirection="column">
              <Text>
                <Text dimColor>{t.context}</Text><Text bold>{fmtK(st.ctx)}</Text>
                {ctxShare !== undefined && <Text dimColor>{`${t.of}${fmtK(win)} · `}<Text color={ctxColor(ctxShare)} bold>{Math.round(ctxShare * 100) + '%'}</Text></Text>}
              </Text>
              {ctxShare !== undefined && chart(meter(ctxShare, ctxColor(ctxShare)), t.ctxAlt, ctxShare, ctxColor(ctxShare))}
            </Box>
          )}
          {st.limitPct !== undefined && (
            <Box flexDirection="column">
              <Text><Text dimColor>{t.codexLimit}</Text><Text bold>{Math.round(st.limitPct) + '%'}</Text><Text dimColor>{st.limitWindow === 10080 ? t.weekWindow : st.limitWindow ? t.hWindow(Math.round(st.limitWindow / 60)) : ''}</Text></Text>
              {chart(meter(st.limitPct / 100, ctxColor(st.limitPct / 100)), t.limitAlt, st.limitPct / 100, ctxColor(st.limitPct / 100))}
            </Box>
          )}
          {(st.series?.length ?? 0) > 1 && (
            <Box flexDirection="column">
              <Text dimColor>{t.activityTitle}</Text>
              {chart(sparkline(st.series!, fam), t.activityAlt)}
            </Box>
          )}
          {(st.tools?.length ?? 0) > 0 && (
            <Box flexDirection="column">
              <Text dimColor>{t.tools}</Text>
              <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={1}>
                {st.tools!.map(([name, count]) => (
                  <Text key={'tool' + name} backgroundColor={web ? '#8a90a026' : undefined}>{' ' + name.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '') + ' '}<Text color={fam} bold>{String(count) + ' '}</Text></Text>
                ))}
              </Box>
            </Box>
          )}
          {actions(sel)}
          {view.note && <Text color={C.muted}>{view.note}</Text>}
          {sel.cmd && <Text color={C.muted} wrap="wrap">{sel.cmd}</Text>}
          {sel.rollout && <Text dimColor wrap="truncate-start">{sel.rollout}</Text>}
        </Box>
      )
    })()
    // One block per root agent with everything it launched. Graphical surfaces draw the nesting as one solid
    // rail beside the children; the terminal joins box glyphs. A selected agent's details open after its whole
    // root block, so a tree is never split.
    const rows = (items: Agent[]) => {
      const ids = new Set(items.map(a => a.id))
      const kids = (id?: string) =>
        items
          .filter(c => (id ? c.parentId === id : !c.parentId || !ids.has(c.parentId)))
          .sort((x, y) => (id ? 0 : Number(pinned.has(y.id)) - Number(pinned.has(x.id))) || x.t0 - y.t0)
      const holds = (a: Agent, id?: string): boolean => !!id && (a.id === id || kids(a.id).some(c => holds(c, id)))
      const count = (a: Agent): number => kids(a.id).reduce((n, c) => n + 1 + count(c), 0)
      const node = (a: Agent, fold?: ReturnType<typeof foldBtn>, shut?: boolean, depth = 0): ReturnType<typeof Box> => {
        const ch = shut ? [] : kids(a.id)
        return (
          <Box key={'n' + a.id.slice(-48)} flexDirection="column" width="100%">
            {compact ? card(a, '', '', 0, fold, depth * 3) : row(a, '', fold)}
            {ch.length > 0 && (
              <Box flexDirection="row" width="100%">
                <Box width={2} flexShrink={0} marginLeft={1} flexDirection="row" justifyContent="center">
                  <Box width="12%" backgroundColor={C.rail} />
                </Box>
                <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>{ch.map(c => node(c, undefined, false, depth + 1))}</Box>
              </Box>
            )}
          </Box>
        )
      }
      const flat = web ? [] : ordered(items)
      return kids().flatMap(r => {
        // Asked for the chats that wait, the list opens the roots that hide one.
        const shut = collapsed.has(r.id) && only !== 'asks'
        const fold = foldBtn(r, count(r))
        return [
          ...(web
            ? [node(r, fold, shut)]
            : flat.filter(x => x.root === r.id && (!shut || x.a === r)).map(({ a, guide, cont, hasKids }) => {
                const open = hasKids && !(shut && a === r)
                const f = a === r ? fold : undefined
                return compact ? card(a, guide, cont + (open ? '│' : ''), guide.length || (open ? 1 : 0), f) : row(a, guide, f)
              })),
          ...(detail && holds(r, selId) && (!shut || selId === r.id) ? [detail] : []),
        ]
      })
    }

    // Counters that filter the list. Running keeps its green circle outside the Button and shows only running agents
    // while pressed, its label on a light green tint;
    // Claude, Codex and Agy each switch their family off and on, Agy only where the list has any: not everyone has it.
    // The name keeps its color outside the Button (a desktop draws a Button's text in its own color); the count is the
    // Button, with a checkbox showing the switch. Off, the name turns gray and the Button dims. On the narrowest pane
    // the family's mark stands for its name.
    const tally = FAMILIES.map(f => [f, list.filter(a => a.family === f).length] as const).filter(([f, n]) => n || f !== 'agy')
    const family = (f: Family, n: number) => (
      <Box key={'c-' + f} flexDirection="row" alignItems="center" gap={1}>
        {brief < 2 ? <Text bold color={off.has(f) ? C.muted : LABEL[f]}>{NAMES[f]}</Text>
          : Svg ? <Svg source={ICONS[f]!} alt={NAMES[f]} width={16} height={16} />
          : <Text bold color={off.has(f) ? C.muted : LABEL[f]}>{GLYPH[f]}</Text>}
        <Button key={'cb-' + f} dimColor={off.has(f)} onPress={() => void update($, viewA, v => ({
          ...v, off: off.has(f) ? (v.off ?? []).filter(x => x !== f) : [...(v.off ?? []), f],
        }))}>
          {brief > 2 ? '' : off.has(f) ? '☐ ' : '☑ '}<Text bold>{String(n)}</Text>
        </Button>
      </Box>
    )
    // The token sums join the counters' line only where they fit on it whole. Counted in cells: the panel's frame and
    // paddings, the dot and its label, each family's name and its count in a Button (`btnW`), the gaps between.
    // A pane too narrow for them shortens its labels step by step rather than wrap a line: the running count loses
    // its word, the dot beside it saying the same, then each family's name gives way to its two-cell mark, and last the
    // checkboxes go: a family switched off still has its Button dimmed. Where even so a count of those that wait has no
    // room, the running ones give theirs.
    const counter = (lv: number, f: Family, n: number) => 1 + (lv < 2 ? NAMES[f].length : 2) + 1 + btnW((lv < 3 ? '☑ ' : '') + n)
    const runLabel = (lv: number) => (lv ? String(running) : t.runningN(running))
    // The chats that wait for their person, counted beside the running ones while there are any, or while the list shows
    // them alone: it can be switched back then. A press shows them, among all sessions.
    const showAsks = asking > 0 || only === 'asks'
    const askLabel = (lv: number) => (lv ? String(asking) : t.asksN(asking))
    const countersAt = (lv: number) => 6 + (lv > 3 ? -1 : 2 + runLabel(lv).length) + (showAsks ? (web ? 4 : 3) + askLabel(lv).length : 0) + tally.reduce((w, [f, n]) => w + counter(lv, f, n), 0)
    const countersW = countersAt(0)
    const brief = [0, 1, 2, 3].find(lv => countersAt(lv) <= cols) ?? (showAsks && only !== 'running' ? 4 : 3)
    // The switches above them the same way: short words first (a hidden count without its word), then the rule goes
    // and the scope's radio marks with it, the chosen one staying primary.
    const head = (lv: number) => {
      const radio = (chosen: boolean) => (lv === 2 ? '' : chosen ? '◉ ' : '○ '), s = lv ? t.scopeShort : t.scope
      return {
        proj: radio(view.scope === 'proj') + s.proj, all: radio(view.scope === 'all') + s.all, rule: lv < 2,
        done: (view.showDone ? '☑ ' : '☐ ') + (lv ? t.finishedShort : t.finished), hid: lv ? ' ' + hidden.size : t.hidden(hidden.size),
      }
    }
    const headW = (h: ReturnType<typeof head>) =>
      4 + btnW(h.proj) + 1 + btnW(h.all) + (h.rule ? 2 : 0) + 1 + btnW(h.done) + (hidden.size ? 1 + btnW('⊘' + h.hid) : 0)
    const hd = [0, 1].map(head).find(h => headW(h) <= cols) ?? head(2)
    const sumIO = `${t.sumIn} ${fmtK(tokIn)}  ${t.sumOut} ${fmtK(tokOut)}  `, sumTotal = `${t.sumTotal} ${fmtK(tok)}`
    const showTotal = countersW + 1 + sumTotal.length <= cols
    const showIO = !tight && countersW + 1 + sumIO.length + sumTotal.length <= cols
    return (
      <Box flexDirection="column" gap={1}>
        {/* The switches sit on one full-width panel, set apart from the list of sessions under it: a tint on graphical
            surfaces, a rounded frame in the terminal. */}
        <Box key="bar" flexDirection="column" gap={1} width="100%" paddingX={1} paddingY={1}
          backgroundColor={web ? BAR : undefined} borderStyle="round" borderColor={web ? BAR : C.muted}>
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {/* The scope is a choice of one, drawn as radio buttons a space apart with the chosen one primary; finished
                agents are a switch, drawn as a checkbox like the families' counters, set apart by a rule. */}
            <Box key="scope" flexDirection="row" gap={1}>
              <Button key="s-proj" variant={view.scope === 'proj' ? 'primary' : undefined} onPress={() => void setView({ scope: 'proj', asksOnly: false })}>
                {hd.proj}
              </Button>
              <Button key="s-all" variant={view.scope === 'all' ? 'primary' : undefined} onPress={() => void setView({ scope: 'all', asksOnly: false }).then(() => pollAll($))}>
                {hd.all}
              </Button>
            </Box>
            {hd.rule && <Box key="rule" alignItems="center"><Text color={C.muted}>│</Text></Box>}
            <Button key="f-done" onPress={() => void setView({ showDone: !view.showDone }).then(() => pollAll($))}>
              {hd.done}
            </Button>
            {hidden.size > 0 && (
              <Button key="f-hidden" onPress={() => void setView({ hidden: [] })}><Text color={C.muted}>⊘</Text>{hd.hid}</Button>
            )}
          </Box>
          <Box flexDirection="row" gap={1} flexWrap="wrap" paddingX={1}>
            {brief < 4 && (
              <Box key="c-running" flexDirection="row" alignItems="center">
                <Text color={C.running}>●</Text>
                {/* The tint hugs the Button itself, so it never reaches past what a press lands on. No round border here:
                    a desktop draws a border a whole cell wide, which would make this one control taller than its row. */}
                <Box marginLeft={1} backgroundColor={only === 'running' ? C.running + '40' : undefined}>
                  <Button key="cb-running" plain onPress={() => void setView({ runningOnly: !view.runningOnly, asksOnly: false })}>{runLabel(brief)}</Button>
                </Box>
              </Box>
            )}
            {showAsks && (
              <Box key="c-asks" flexDirection="row" alignItems="center">
                {dot('asks')}
                <Box marginLeft={1} backgroundColor={only === 'asks' ? C.asks + '40' : undefined}>
                  <Button key="cb-asks" plain onPress={() => void setView({ scope: 'all', asksOnly: only !== 'asks', runningOnly: false }).then(() => pollAll($))}>{askLabel(brief)}</Button>
                </Box>
              </Box>
            )}
            {tally.map(([f, n]) => family(f, n))}
            {/* Token sums by width: in, out and total on a wide pane, the total alone as it narrows, and nothing once
                even that would not fit beside the counters, rather than a line of its own. */}
            {showTotal && (
              <Text>
                {showIO && <Text><Text dimColor>{t.sumIn + ' '}</Text>{fmtK(tokIn) + '  '}<Text dimColor>{t.sumOut + ' '}</Text>{fmtK(tokOut) + '  '}</Text>}
                <Text dimColor>{t.sumTotal + ' '}</Text>{fmtK(tok)}
              </Text>
            )}
          </Box>
        </Box>
        <Box flexDirection="column">
          {shown.length === 0 && <Box paddingX={1}><Text dimColor>{only === 'asks' ? t.noAsks : view.scope === 'all' ? t.scanning : t.none}</Text></Box>}
          {left > 0 && <Box paddingX={1}><Text dimColor>{t.moreRows(left)}</Text></Box>}
          {view.scope === 'proj'
            ? [...rows(shown), ...shellRows()]
            : projects.flatMap(([g, p]) => [
                <Box key={'p' + p} flexDirection="row" gap={1} alignItems="center" paddingX={1} marginTop={1}>
                  {/* A folder in the project's own color, a star for the pinned group; the name a size up in the
                      surface's own text color, which holds on a light pane and a dark one. */}
                  {groupMark(g)}
                  <Text bold size="heading">{p}</Text>
                  {groupCubes(shown.filter(a => groupOf(a) === g), p)}
                </Box>,
                ...rows(shown.filter(a => groupOf(a) === g)),
              ])}
        </Box>
      </Box>
    )
  })
}
