# Agent Radar

**English** · [Русский](README.ru.md)

A live pane for [Claude Code](https://code.claude.com) that shows every agent working for you: Claude subagents and the Codex and Antigravity (`agy`) runs they launch, nested under whoever started them, with model, effort, tokens, context fill, the share of output spent thinking, time and launch method, and which chats are waiting for you.

![Agent Radar pane](docs/screenshots/pane.png)

> [!NOTE]
> Agent Radar is a Claude Code **mod** — a plugin built on Claude Code's function-hooks technology (`hooks/register.tsx`, drawn through `ui.render` into a Pane). It is built and tested on **macOS**. **Linux and Windows** are supported; Windows is also checked on a real Windows 11 machine, Linux not yet: the pane and both scopes work the same; *CLI* opens Windows Terminal on Windows where it is installed and copies the resume command elsewhere, and on Linux there is no Claude Desktop, so *open chat* and *handoff* are absent.

> Screenshots show fictional projects and numbers.

## Features

- **Two scopes.** *This session* shows the current session, its subagents, the Desktop sessions it started, the Claude chats its shell commands started with whatever those started in turn and their subagents, and the Codex and Antigravity runs they launched; rows quiet for 15 minutes wait for *Finished*, as in *All*. *All* scans every Claude Code, Codex and Antigravity session active in the last 15 minutes (2 hours with *Finished* on), grouped by project; each project header carries a small pill per family with a square per agent, running ones in the family's color, those that wait for you in amber.
- **Waiting for you.** A Claude chat stopped at a question, a permission or a dialog has an amber question mark in place of its dot, *needs you* beside its title where there is room, and the minutes it has waited. The count at the top covers every chat on the machine in both tabs; a press on it lists those chats alone, and the details say what each waits for. A chat that has finished its turn is not marked. Only Claude's chats have the mark: the journals of Codex and Antigravity give no sure sign of such a wait.
- **Exact state.** Whether a chat works, waits or is inactive is its own process's word, not a guess by its journal: one in the middle of a long build is not taken for inactive, and one that has finished does not go on as running for another minute. A chat's time counts from the moment it began to work, to wait or went quiet, and the details say when the chat itself began. A subagent and a Codex thread are over when their journals say so.
- **Background commands.** Under *This session*, a section lists the commands this session and its subagents run in the background: builds, watchers, waits, `Monitor` watches, and agent launches (`codex exec`, `claude -p`, `agy -p`, a launcher script once its chat is found) under their family's mark. *Active* (the default) shows the running ones, *All* every one. A command opens its own details: status, start, how long it ran, the full command line, *Stop* and *Command*. A `Monitor` watch carries an eye, a command that sleeps and checks until something happens an hourglass. A command ends when the session is told its task ended or stops it, and one left from before the session was last started is over too; a watch ends at its deadline.
- **One row per agent:** status dot, task title, model, effort (five squares: low · medium · high · xhigh · max; in the desktop app the level's name over them in its color), tokens in + out with a bar scaled to the busiest agent, context window fill (green < 50%, blue < 75%, yellow < 90%, red), the share of the output spent thinking where the journal counts it (pale pink < 25%, pink < 50%, orchid < 75%, fuchsia), time (a chat's in its present state, a run's or an agent's from its start), how it was launched: the Claude, Codex or Antigravity mark and the method (Desktop, CLI, Agent SDK, `exec`, background or not); a chat from `claude rc` has its own Remote Control mark.
- **Nesting.** A Codex run launched from a subagent's Bash call appears under that subagent; Codex subagents appear under their parent thread. A Claude chat started from another session's shell (a launcher script, `claude -p` in a Bash call) appears under that session with a terminal mark, found by its process descending from the session's; under *This session* it takes the title and command of the background command whose shell it descends from, *Stop* ends that command, and it is over the moment its process or that command ends. A run of Antigravity's CLI is found the same way, whether the shell named `agy` or a script started it, and sits under that session with its own mark, the agents it started under it. A session with agents under it folds to one row with their count.
- **Details** open under the clicked row's tree: token breakdown (new input, cache read/write, output), the share of the output spent thinking where the journal counts it (Claude, Codex and Antigravity), context and Codex rate-limit meters, an activity sparkline, the tools used, the exact launch command.
- **Actions**: open the chat in Claude Desktop, compact, hand off to a new session, stop (with confirmation), ask for status, message a subagent, restart, resume in Terminal (`claude --resume` / `codex resume` / `agy --conversation`), reveal folder or journal, copy command or ID, pin, hide.
- **Compact layout** for narrow panes: first effort narrows to a bold two-character code in its level's color (Lw · Md · Hi · xH · Mx · U for low to ultra) and models to short codes (O55, F52, 60A, N40), then the TIME column goes, and only then rows become two lines per agent, columns still aligned.
- **English and Russian** interface.

**Details** of the selected row:

![Details](docs/screenshots/details.png)

**All**: every session, grouped by project:

![All sessions](docs/screenshots/all-sessions.png)

**Compact** layout in a narrow pane:

<img src="docs/screenshots/compact.png" alt="Compact" width="500">

## Requirements

- macOS, Linux or Windows
- Claude Code with mods support (function-hooks plugins), in the terminal or in the Claude desktop app
- Python 3 (`python3`; on Windows `python` or the `py` launcher) — used to scan session journals
- Optional: [Codex CLI](https://github.com/openai/codex) or Codex Desktop, Antigravity or its CLI `agy` (checked with 1.6 on macOS), Claude Desktop — their sessions show up when present

## Install

At the Claude Code prompt:

```
/plugin install agent-radar --marketplace cioxideru/agent-radar
```

Answer `y` to add the marketplace and pick the *user* scope so the pane opens in every session. From a shell:

```bash
claude plugin marketplace add cioxideru/agent-radar
```

```bash
claude plugin install agent-radar@agent-radar --scope user
```

The pane opens by itself when a session starts, and opening or closing it by hand in one chat does the same in the others within about ten seconds. After you close it, new sessions start without it until `/agent-radar` opens it again.

### Update and remove

```bash
claude plugin marketplace update agent-radar
```

```bash
claude plugin update agent-radar@agent-radar
```

```bash
claude plugin uninstall agent-radar@agent-radar
```

Inside a running session, `/reload-plugins` picks up a new version without a restart.

### From a clone

To try a local copy without installing it, start Claude Code with the folder as a plugin directory:

```bash
git clone https://github.com/cioxideru/agent-radar.git
```

```bash
claude --plugin-dir ./agent-radar
```

## Settings

| Option | Values | Default |
|---|---|---|
| `language` | `en`, `ru` | `en` |

Change it in `/config` (row *agent-radar.language*) or in `settings.json`:

```json
{ "pluginConfigs": { "agent-radar": { "options": { "language": "ru" } } } }
```

## How it works

There is no server and no network access. The mod runs inside Claude Code and reads what is already on disk:

| Source | What it gives |
|---|---|
| Claude Code hooks (`agent.spawn`, `turn.step`, `tool.call`) | this session's subagents, their tokens and the `codex exec` commands they run |
| `~/.claude/projects/**/*.jsonl` | other Claude Code sessions and subagents |
| `~/.claude/sessions/*.json` | what each running chat is doing: at work, inactive or waiting for you, for what and since when |
| `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, `~/.codex/session_index.jsonl` | Codex runs: model, effort, tokens, context, rate limits, titles |
| `~/.gemini/antigravity-cli`, `~/.gemini/antigravity` | Antigravity's conversations, its CLI's and its app's: model, effort, tokens, thinking, context, folder, and which run is at work |
| `~/Library/Application Support/Claude/claude-code-sessions` (`%APPDATA%\Claude` on Windows) | which sessions belong to Claude Desktop, for the *open chat* link |

A small Python scanner (`scan.py`, embedded in `hooks/scan.ts`) reads the journals of all sessions, and every chat draws both tabs from that one scan through the mod's store, so its cost does not grow with the chats: the first chat to find it stale makes the next one, every 5 to 10 s while the *All* tab shows, once a minute otherwise. Between scans the mod looks at file sizes and times every 3 s, a Codex run that started or grew is read on its own at once, and a chat that begins to wait for you, or no longer does, brings the next scan in seconds. Nothing is read while the pane is closed or no window shows the session, and a journal is read on from where the last scan stopped, so even one of gigabytes is read whole only once: over a few scans if it takes that long, its numbers growing meanwhile. A quiet session whose subagent still works is read along with it, so the subagent is drawn under it and never as a root of its own. On macOS the scanner keeps its compiled bytecode in `~/Library/Caches/agent-radar`: run isolated, as it is, Apple's Python has none and would compile everything at every start. The folder can be deleted at any time.

## Development

See [AGENTS.md](AGENTS.md) for the layout, checks and conventions.

```bash
claude --plugin-dir ~/path/to/agent-radar
```

## License

[Apache-2.0](LICENSE). Not affiliated with Anthropic, OpenAI or Google; Claude, Codex, Gemini and Antigravity are trademarks of their owners.
