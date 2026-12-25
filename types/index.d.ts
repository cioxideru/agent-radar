export type Agent = {
  id: string
  parentId?: string
  project: string
  title: string
  model: string
  // agy: Antigravity, its CLI's runs and its app's conversations.
  family: 'claude' | 'codex' | 'agy'
  effort?: string
  tokIn: number
  tokOut: number
  t0: number
  t1?: number
  // The engine's words for an agent, and `asks` for a chat that waits for its person.
  status: string
  // When a chat's present state began: its time counts from there. A run and an agent have none, their time being that
  // of the whole job.
  since?: number
  // What a chat that `asks` waits for, in the engine's words.
  asks?: string
  how: string
  cmd?: string
  rollout?: string
  open?: { url: string; kind: 'code' | 'work' }
  cwd?: string
  sid?: string
  journal?: string
  live?: boolean
  prompt?: string
  atype?: string
  taskId?: string
  // Started by another chat's shell command (a launcher script, `claude -p` in a Bash call), not by its Agent tool:
  // drawn with a terminal's mark.
  via?: 'shell'
  // When the shell of that command began, as the process table tells it: what pairs the row with the command. A run of
  // agy has it too, under its own mark.
  viaAt?: number
  stats?: Stats
}

export type Stats = {
  requests?: number
  turns?: number
  cacheRead?: number
  cacheWrite?: number
  reasoning?: number
  // The share of the output spent thinking, 0..1, by one journal's counts; absent where it records none.
  thinkShare?: number
  ctx?: number
  ctxWindow?: number
  limitPct?: number
  limitWindow?: number
  branch?: string
  tools?: [string, number][]
  series?: number[]
  lastAt?: number
}

// A background command of this session: a build, a watcher, a wait, or an agent launch (`codex exec`, `claude -p`, `agy -p`).
export type Shell = {
  id: string
  cmd: string
  title?: string
  t0: number
  t1?: number
  // When its call came back with a task: the command had begun by then, where `t0` is when it was asked for.
  at?: number
  status: string
  taskId?: string
  // A Monitor watch: it reports no end of its own, so it counts as running until its deadline.
  until?: number
  // What it is, for its mark: an agent launch by family, a Monitor watch, a command that sleeps and checks until
  // something happens, or a plain shell command (absent).
  kind?: Agent['family'] | 'monitor' | 'wait'
}

export type View = {
  scope: 'proj' | 'all'
  showDone: boolean
  sel?: string
  hidden?: string[]
  pinned?: string[]
  collapsed?: string[]
  // Only running agents instead of all of them.
  runningOnly?: boolean
  // Only the chats that wait for their person, among all sessions; the two exclude each other.
  asksOnly?: boolean
  // Families switched off in the pane: their agents are left out of the list.
  off?: Agent['family'][]
  confirm?: string
  note?: string
  // The background commands section folded (open by default), and the command whose details are open.
  shellsFolded?: boolean
  shellSel?: string
  // Every background command instead of the running ones only (the default).
  shellsAll?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    // asks: the other chats on this machine that wait for their person, by their journals.
    'agent-radar': { agents: Agent[]; others: Agent[]; view: View; tick: number; shells: Shell[]; asks: string[] }
  }
}
