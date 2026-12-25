# AGENTS.md

Guide for AI coding agents and contributors working on Agent Radar, a Claude Code mod (function-hooks plugin) for macOS, with Linux and Windows support.

## Layout

| Path | What it is |
|---|---|
| `.claude-plugin/plugin.json` | manifest: name, version, `userConfig.language`, types contract |
| `.claude-plugin/marketplace.json` | makes this repository a one-plugin marketplace |
| `hooks/hooks.json` | points the engine at `register.tsx` |
| `hooks/register.tsx` | the whole mod: hooks, polling, the Pane drawing, actions |
| `hooks/i18n.ts` | every user-visible string, `en` and `ru`; `Strings` is the English shape |
| `hooks/charts.ts` | SVG builders for the token stack bar, meters, the sparkline and the project pills; our own Claude, Codex, Antigravity, Remote Control, terminal, watch and wait marks |
| `hooks/scan.ts` | `scan.py` embedded as a string — generated, do not edit by hand |
| `scan.py` | journal scanner run with `python3 -I -S -c` (on Windows `python`, else the `py -3` launcher, and the script comes in on stdin ahead of the previous scan, split by a NUL, since a Windows command line holds at most 32767 characters: `BOOT` is the `-c` line there), and on macOS with `-X pycache_prefix=~/Library/Caches/agent-radar`, because `-I` turns off the bytecode folder Apple's Python otherwise keeps and its library has none, so it would compile what it imports at every start; paths come out with `/` on every system; prints `{codex: [...], claude: [...], agy: [...], dirs: [...]}` as JSON (`dirs`: the Codex day folders; `repos`: each listed folder, and the scanner's own, that is a git worktree, with the repository it belongs to, so a worktree outside `.claude/worktrees` groups under its project; a scan of Desktop's records adds `watch`, their folders, to which `all` adds the folder of the process records, whose time moves when a chat starts or ends, and Antigravity's `brain` and `log`, whose times move when a conversation or a run of `agy` starts; `all` also adds `titles`, each live session's Desktop title, `states`, what each living chat's process says of it in its record (`is` busy, idle or waiting, `for` what, `at` since when; read after the journals, so that it is the latest word, a chat at work or waiting being listed however long its journal has been quiet), and `spawned`, each chat another chat's shell started → `[that chat, when last seen alive, when the shell under that chat began]`: read from the process table (`ps`; on Windows its own calls, where `procStart` is the creation time it counts in 100 ns steps since 1601) while the child lives, a record believed only if its `procStart` is the process's own, carried in on stdin and kept a day; such a chat's row has `by`, `up` while any process of it lives, and `shellAt`, that shell's start, by which the mod finds the background command that started it). Modes: `all`, the machine-wide scan; `only <paths>`, those rollouts and the threads above them; `codex:<id>`, the sessions and runs of `agy` that session started, for its Finished rows; `ended`, once a load: what this session's journal says ended (by a notice, by a `TaskStop` of its task, or by being older than the session's process, which a command cannot outlive), the background commands it ran (one asked for in the foreground that the engine moved there itself too, told by the `backgroundTaskId` of its result), and `recs`, that journal and its subagents' read whole. The previous scan comes in on stdin: a journal unchanged since (same mtime and size) is taken from it unread, one that grew is read on from where that scan stopped (`at`, in bytes, with the counts of the row and its `go`), and a Desktop record is taken from its `records`, which the chat keeps out of the store. One chat's journal may hold gigabytes: a scan reads for 12 s, the least left first, and marks what it did not get to the end of `more`, which the next goes on with; `kept` carries, for a day and beside the rows, the long journals gone quiet and the copies a fork made, as read. Quiet parents of active rows are read too (a session for its subagent, an agent for a nested one, a Codex thread for its child), so no child is drawn as a root. A chat `claude remote-control` holds open is listed while its process lives (`~/.claude/sessions/*.json`); `ccr-tip.json` beside a journal marks a Remote Control chat even after it ends. A row's `reasoning` is its thinking tokens, a part of `tokOut`: Codex's `reasoning_output_tokens`, the sum of Claude's `output_tokens_details.thinking_tokens`, absent where a journal counts none. A chat forked from another opens with that chat's lines and copies of its subagents' journals, each line still naming the chat it was written in: those lines are skipped, so a fork starts at its own first line and counts its own tokens, and a wholly copied subagent journal is no row. `agy` holds Antigravity's conversations, its CLI's (`~/.gemini/antigravity-cli`) and its app's (`~/.gemini/antigravity`), from four places: `brain/<id>/.system_generated/logs/transcript.jsonl`, a line for each step with a reply's counts; `conversations/<id>.db`, a protobuf record for each reply with what the journal leaves out, its thinking (field 1.4.9) and the longest context (1.9.10.4); `conversation_summaries.db`, the folder, title and parent of each; `log/cli-*.log`, which names a run's process and what it has open, so a run is linked to the chat above it through `spawned` as a started chat is. A run's `up` says whether its process lives (null where no log tells: the app's), `busy` that it is at work. In every family `over` says the last turn has ended, by the journal's own lines (a Claude reply that calls no tool, a subagent's `SubagentHandback`, Codex's `task_complete` and `turn_aborted`), `cut` that it was stopped, and `turn` when it began, for Codex and Antigravity. A look must leave nothing beside those databases: one with a `-wal` beside it is opened `mode=ro`, any other `immutable=1`, since SQLite otherwise puts a `-wal` there itself |
| `types/index.d.ts` | `Agent`, `Stats`, `View` and the `PluginState['agent-radar']` contract |
| `tests/` | `radar.test.ts` (pure helpers), `pane.test.tsx` (mounted pane on terminal and desktop), `scan_test.py` (the scanner on fictional journals in a temporary home) |
| `docs/screenshots/` | README images, made from fictional data |

`.claude-plugin/types/` is written by the engine when the mod loads and is git-ignored.

## Installing in Claude Code

Users install from this repository as a marketplace (full steps in `README.md`, *Install*):

```bash
claude plugin marketplace add cioxideru/agent-radar
```

```bash
claude plugin install agent-radar@agent-radar --scope user
```

While developing, load the working copy instead: `claude --plugin-dir .`, then `/reload-plugins` after each edit.

## Checks

Run all four before a commit:

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

```bash
npx -y -p typescript@5.6.3 tsc -p tsconfig.json
```

```bash
python3 -I tests/scan_test.py
```

`tsc` needs `.claude-plugin/types/`, which appears after the mod has been loaded once (`claude --plugin-dir .`).

## Rules

- **Edit `scan.py`, then regenerate `hooks/scan.ts`** (keep the comment line on top; the script must not contain a backtick):

  ```bash
  { head -1 hooks/scan.ts; echo 'export const SCAN_PY = String.raw`'; cat scan.py; echo '`'; } > /tmp/scan.ts && mv /tmp/scan.ts hooks/scan.ts
  ```

- **Strings go through `i18n.ts`.** Add the key to `en` first, then to `ru` (the type forces it). Logic must never compare against translated text; `t.bg` is the only translated marker read back, and only within one load.
- **Element rules of the Pane:** a `Button` holds strings and `Text` only; `Box` width is a number of cells or a percentage; `Svg` sizes are CSS pixels and only exist on graphical surfaces — always keep a text fallback for the terminal.
- **State** lives in `atom`s declared in `types/index.d.ts` (`agents`, `others`, `view`, `tick`, `shells` for this session's background commands, `asks` for the other chats that wait for their person); module variables reset on every reload. What chats share goes through `$.store`: `open` (whether the pane is wanted, asked every fourth beat of the 3 s clock), `allScan` (the machine-wide scan both tabs draw from, `{ v, at, mins, s }`; bump `SCHEMA` when its shape changes, or what a row counts: its journal is read on from there) and `scanning` (the time a chat started the next one, honored until that one is in, 45 s at most). No chat leads: whoever finds the record too old scans it, at 5 s while the All tab shows and anything moves, or a child session or the Desktop folder changed, or a chat's record says what the last scan did not hear (`restated`: a chat of this list, or any that began or ceased to wait), 10 s for a still All tab, a minute otherwise, and at 5 s while a journal is not read to its end. A poll waits 1.5 s for a scan and no longer: it goes on with the record it has, and a scan that failed or ran past its 30 s leaves that as it was. Journals are read only while something shows the session: the pane `isPlaced`, or any surface attached, since a terminal too narrow for the pane still shows the status line (a Desktop session no window shows has no client attached). A session's own Python is `only`, for a rollout that `changed` finds new or grown and that is not `foreign`; with nothing going on, a pane behind a tab looks every fifth beat. `$.ui.status` and the atoms are written only when the value changes; a shown pane's clocks move through `tick`, every fifth beat while the list is idle.
- **State of a row.** A chat's is its process's word (`claudeStatus`, from the scan's `states`; this session's own from the engine, `engineState`), with `asks` for one that waits for its person; only a chat whose process says nothing goes by its journal's age and its turn's end. Its time (`timeOf`) counts from `since`, when that state began. A subagent and a Codex thread are over when their journal says so, and until then at work for as long as their rows are current. Do not read a finished turn as a wait, and do not mark a family whose journals give no sure sign of one.
- **Columns of the table.** THKG is `reasoning / tokOut` (`thinkShare`), since every family counts thinking inside the output. This session's own Claude rows count their tokens through the hooks, which carry no thinking and start over with the session's process, so a resumed chat would count from nothing: `withJournal` gives such a row its journal's tokens, cache and thinking (from the shared scan or the load's `recs`) wherever the journal counted at least as much, the hooks adding to them between scans. A narrowing pane goes step by step: the launch column (under 96 columns), effort codes and short model names (under 88), then TIME, then two-line cards; TIME and the cards come when the row's fixed cells (`W`) would leave the title fewer than `MIN_TITLE` cells, counted with TIME at its widest so a growing time never changes the step. The table has no header row: each cell reads by its look, and the details name everything; a row's time cell is keyed `t` and the row's id, its Box `r`, a card's `c`, which is how tests tell them apart. The words beside a chat that waits (`askWords`) show only where its title keeps `MIN_TITLE` cells, and on the terminal, which wraps a title it has no room for, the whole of it; the mark in the dot's place always does. The token sums above the table join the counters' line only where they fit on it whole (`showTotal`, `showIO`): they drop, never wrap. Narrower still, the two top lines shorten their labels by the same count of cells rather than wrap: the switches take short words (`scopeShort`, `finishedShort`, a hidden count without its word), then lose the rule and the radio marks, the chosen scope staying primary (`head`); the counters lose the word after the running count, then each family's name gives way to its mark, then the checkboxes go, and last the running count, if some chat waits (`brief`); the background commands' two switches lose their radio marks, then the running ones become a dot and their count, then the count of all stands alone. A Button's cells come from `btnW`: `[ label ]` on the terminal, a narrower proportional label on a desktop, as measured there. A card's second line is fixed cells too, counted per card (`cardNeed`) against the pane less what the tree takes beside it (a chosen card's frame is a hairline and costs nothing): it gives up the model's whole name for the short one, then THKG, then CTX, and shows the launch after them only where a few cells are left.
- **macOS first, Linux and Windows kept working.** `os` is read at session start; go through `opener` / `reveal` instead of calling `open`, and keep macOS-only extras (Terminal via `osascript`) behind `os === 'mac'` with a fallback. Do not ship app icons or other third-party assets: the marks in `charts.ts` are our own small drawings.
- **No network, no secrets.** The mod reads local journals only. Never put real project names, paths or transcripts in tests, docs or screenshots.
- Keep diffs small and in the style of the surrounding code: short helpers, comments that say why.

## Releasing

Bump `version` in `.claude-plugin/plugin.json`, run the checks, commit, tag `vX.Y.Z`, push. Users update with `/plugin marketplace update agent-radar`.
