// Generated from ../scan.py (embed with: { echo 'export const SCAN_PY = String.raw`'; cat scan.py; echo '`'; }). Edit scan.py, then regenerate.
export const SCAN_PY = String.raw`
import json, os, re, sys, time, glob, datetime
mode, mins, extra = sys.argv[1], float(sys.argv[2]), sys.argv[3:]
# 'codex:<session id>' also reads the Desktop sessions that session started.
mode, _, me = mode.partition(':')
now = time.time()
# Paths use / on every system, so the mod can split them the same way on Windows.
H = os.path.expanduser('~').replace(os.sep, '/')
# The last scan's rows, by path, from stdin: a journal unchanged since (same mtime and size) is taken from it unread.
cache, last = {}, {}
try:
    last = json.loads(sys.stdin.buffer.read().decode('utf-8', 'replace') or '{}') if not sys.stdin.isatty() else {}
    cache = {r['path']: r for k in ('codex', 'claude', 'agy', 'kept') for r in (last.get(k) or [])}
except (ValueError, OSError, AttributeError):
    pass

def files(pattern, **kw):
    return [p.replace(os.sep, '/') for p in glob.glob(pattern, **kw)]

def stats(paths):
    out = {}
    for p in paths:
        try:
            out[p] = os.stat(p)
        except OSError:
            continue
    return out

def recent(paths):
    return {p: st for p, st in stats(paths).items() if now - st.st_mtime <= mins * 60 or p in extra}

# A journal only grows, and one chat's may hold gigabytes: a changed one is read on from where the last scan stopped
# ('at', in bytes), with the counts it left in the row and in its 'go'. A scan reads for 12 s, well within the time the
# mod gives it, or all it read would be lost: a journal it did not get to the end of is marked 'more', and the next scan
# goes on there. A load's look back is made once and reads to the end.
UNTIL = now + 12 if mode != 'ended' else float('inf')

def parse(p, st, read):
    r = cache.get(p)
    if r and abs(r.get('mtime', 0) - st.st_mtime * 1000) < 1 and r.get('size') == st.st_size and not r.get('more'):
        return r
    if not (r and r.get('at')) or not ends(p, r['at']):
        r = {'at': 0}
    r = read(p, st.st_mtime, r)
    r['size'] = st.st_size
    return r

def ends(p, at):
    # Whether a line still ends where the last scan stopped: a journal cut short or replaced is read anew.
    with open(p, 'rb') as f:
        f.seek(at - 1)
        return f.read(1) == b'\n'

def lines(p, r):
    # The journal's lines past 'at', which moves on with them; one still being written waits for the next scan. Time up
    # or not, every journal gives a megabyte, so each row has its start, its folder and its model.
    r.pop('more', None)
    with open(p, 'rb', 1 << 20) as f:
        n = f.seek(r['at'])
        for l in f:
            if not l.endswith(b'\n'):
                return
            if r['at'] - n > 1 << 20 and time.time() > UNTIL:
                r['more'] = True
                return
            r['at'] += len(l)
            yield l

BINS = 32

def iso(t):
    try:
        return datetime.datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp()
    except (AttributeError, ValueError):
        return None

def plot(pts, t, v):
    # A sparkline that grows: sums over equal spans of time from the first point on ('a'), a second each at first. Past
    # twice BINS of them each two become one, so there are always enough to draw and never many to keep.
    if not t:
        return
    if not pts:
        pts.update(a=t, w=1, v=[])
    while (t - pts['a']) / pts['w'] >= 2 * BINS:
        w = pts['v'] + [0] * (len(pts['v']) % 2)
        pts['v'], pts['w'] = [x + y for x, y in zip(w[::2], w[1::2])], pts['w'] * 2
    i = max(0, int((t - pts['a']) / pts['w']))
    pts['v'] += [0] * (i + 1 - len(pts['v']))
    pts['v'][i] += v

def load(l):
    try:
        return json.loads(l if isinstance(l, str) else l.decode('utf-8', 'replace'))
    except ValueError:
        return {}

# Every family's row says whether its last turn is over ('over') and, where the journal tells, whether it was stopped
# rather than finished ('cut') and when the last turn began ('turn').

def codex(p, mt, r):
    r.update(path=p, mtime=mt * 1000)
    if 'go' not in r:
        r.update(tokIn=0, tokOut=0, requests=0, go={'tools': {}, 'pts': {}})
    tools, pts = r['go']['tools'], r['go']['pts']
    for l in lines(p, r):
        head = l[:160].decode('ascii', 'replace')
        if '"session_meta"' in head:
            m = load(l).get('payload', {})
            r.update(id=m.get('id'), cwd=m.get('cwd'), originator=m.get('originator'), t0=m.get('timestamp'),
                     parent=m.get('parent_thread_id'), kind=m.get('thread_source'))
            spawn = ((m.get('source') or {}).get('subagent') or {}) if isinstance(m.get('source'), dict) else {}
            spawn = spawn.get('thread_spawn') if isinstance(spawn, dict) else None
            if isinstance(spawn, dict) and spawn.get('agent_path'):
                r['title'] = spawn['agent_path'].rsplit('/', 1)[-1].replace('_', ' ')
        elif '"turn_context"' in head:
            c = load(l).get('payload', {})
            r['model'] = c.get('model')
            r['effort'] = c.get('effort') or c.get('reasoning_effort')
        elif '"token_count"' in head:
            d = load(l)
            pl = d.get('payload', {})
            info = pl.get('info') or {}
            u = info.get('total_token_usage') or {}
            if not u:
                continue
            plot(pts, iso(d.get('timestamp')), u.get('output_tokens', 0) - r['tokOut'])
            r['requests'] += 1
            r['tokIn'], r['tokOut'] = u.get('input_tokens', 0), u.get('output_tokens', 0)
            r['cacheRead'], r['reasoning'] = u.get('cached_input_tokens', 0), u.get('reasoning_output_tokens', 0)
            r['ctx'] = (info.get('last_token_usage') or {}).get('input_tokens')
            r['ctxWindow'] = info.get('model_context_window')
            lim = (pl.get('rate_limits') or {}).get('primary') or {}
            if lim.get('used_percent') is not None:
                r['limitPct'], r['limitWindow'] = lim['used_percent'], lim.get('window_minutes')
        elif '"function_call"' in head or '"custom_tool_call"' in head:
            n = load(l).get('payload', {}).get('name') or '?'
            tools[n] = tools.get(n, 0) + 1
        elif '"task_started"' in head:
            r['over'], r['cut'], r['turn'] = False, False, load(l).get('timestamp')
        elif '"task_complete"' in head or '"turn_aborted"' in head:
            r['over'], r['cut'] = True, '"turn_aborted"' in head
        elif '"user_message"' in head and 'title' not in r:
            r['title'] = str(load(l).get('payload', {}).get('message', ''))[:140]
    r['tools'] = sorted(tools.items(), key=lambda x: -x[1])[:6]
    r['series'] = pts.get('v', [])
    return r

def claude(p, mt, r):
    # launches: the codex exec and agy Bash calls this journal made, kept with it so a cached journal still pairs its runs.
    r.update(path=p, mtime=mt * 1000)
    if 'go' not in r:
        r.update(dict.fromkeys(('tokIn', 'tokOut', 'cacheRead', 'cacheWrite', 'requests', 'turns'), 0), launches=[],
                 go={'own': 0, 'lent': 0, 'tools': {}, 'pts': {}, 'reply': [None, [0] * 5], 'at': 0})
    go = r['go']
    tools = go['tools']
    # A chat forked from another (a side question, a branch of the talk) starts as a copy of that chat's journal and
    # of its subagents' journals, whose lines still name the chat they were written in. Those lines are that chat's:
    # counted here they would give the fork its start, its tokens and its agents over again.
    mine = b'"sessionId":"' + os.path.basename(p.split('/subagents/')[0].replace('.jsonl', '')).encode() + b'"'
    for l in lines(p, r):
        if b'"sessionId":"' in l and mine not in l:
            go['lent'] += 1
            if 'cwd' not in r and b'"cwd"' in l:
                r['cwd'] = load(l).get('cwd') or r.get('cwd')
                if not r['cwd']:
                    del r['cwd']
            continue
        go['own'] += 1
        # The session's start and folder from its first lines, whatever kind they are: a session with no reply yet
        # still has a prompt with a cwd.
        if ('t0' not in r or 'cwd' not in r) and b'"timestamp"' in l:
            d = load(l)
            # In a fork a line that names no chat (a file snapshot) may be a copied one: its time is not the start.
            if d.get('timestamp') and (not go['lent'] or mine in l):
                r.setdefault('t0', d['timestamp'])
            if d.get('cwd'):
                r.setdefault('cwd', d['cwd'])
        # A user line says so near its start, and one with a tool's result may be megabytes long: no looking through it
        # for a reply. One quoting an assistant line (a journal read back into the chat) is a turn all the same.
        if b'"type":"user"' in l[:400]:
            told(r, l)
        elif b'"type":"assistant"' in l:
            d = load(l)
            if d.get('type') != 'assistant':
                if d.get('type') == 'user':
                    told(r, l)
                continue
            m = d.get('message') or {}
            # A reply that calls no tool ends the turn; older journals leave the reason out of a reply's first lines.
            r['over'], r['cut'] = m.get('stop_reason') not in (None, 'tool_use', 'pause_turn'), False
            if m.get('usage'):
                count(r, m.get('id') or d.get('requestId'), m['usage'], iso(d.get('timestamp')) or 0)
            r['branch'] = d.get('gitBranch') or r.get('branch')
            r['model'] = m.get('model') or r.get('model')
            r['effort'] = d.get('effort') or r.get('effort')
            r['entry'] = d.get('entrypoint') or r.get('entry')
            for b in m.get('content') if isinstance(m.get('content'), list) else []:
                if not (isinstance(b, dict) and b.get('type') == 'tool_use'):
                    continue
                tools[b.get('name')] = tools.get(b.get('name'), 0) + 1
                # The tool a subagent hands its report back with, its last call.
                r['over'] = r['over'] or b.get('name') == 'SubagentHandback'
                cmd = str((b.get('input') or {}).get('command', '')) if isinstance(b.get('input'), dict) else ''
                kind = 'codex' if 'codex' in cmd and ' exec' in cmd else 'agy' if AGY.search(cmd) else None
                if kind:
                    r['launches'].append({'kind': kind, 'ts': d.get('timestamp'), 'path': p, 'cmd': cmd[:600], 'title': b['input'].get('description'), 'bg': bool(b['input'].get('run_in_background'))})
        elif b'"type":"user"' in l:
            told(r, l)
        elif b'"custom-title"' in l[:40] or b'"ai-title"' in l[:40]:
            d = load(l)
            r['title'] = d.get('customTitle') or d.get('aiTitle') or r.get('title')
    r['tools'] = sorted(tools.items(), key=lambda x: -x[1])[:6]
    r['series'] = go['pts'].get('v', [])
    r['meta'] = meta(p)
    # A subagent's journal with no line of its own chat is such a copy whole, and no agent of this chat.
    r['copy'] = '/subagents/' in p and go['lent'] > 0 and not go['own']
    # Remote Control leaves this file beside the journals of its chats, where it stays after they end.
    if os.path.exists(p[:-6] + '/ccr-tip.json'):
        r['entry'] = 'remote-control'
    # A chat Remote Control started keeps its title beside the journal, not in it.
    if 'title' not in r and os.path.exists(p[:-6] + '/custom-title.json'):
        r['title'] = (side(p[:-6] + '/custom-title.json') or {}).get('customTitle')
    return r

def told(r, l):
    # A user line that brings no tool's result is a word to the agent, and a turn is on from there, unless it tells that
    # its person cut one short.
    if b'"tool_result"' not in l:
        r['turns'] += b'"isMeta":true' not in l
        r['over'] = r['cut'] = b':"[Request interrupted by user' in l[:1000]

def count(r, reply, u, t):
    # A reply comes in several lines, one after another, each with its counts so far: the next one of the same reply
    # adds only what is new. Thinking is a part of the output, where the API counts it apart: older journals and
    # synthetic replies have no count.
    think = (u.get('output_tokens_details') or {}).get('thinking_tokens')
    read, wrote = u.get('cache_read_input_tokens', 0), u.get('cache_creation_input_tokens', 0)
    new, go = [u.get('input_tokens', 0) + wrote + read, u.get('output_tokens', 0), read, wrote, think or 0], r['go']
    was = go['reply'][1] if go['reply'][0] == reply else [0] * 5
    r['requests'] += go['reply'][0] != reply
    go['reply'] = [reply, new]
    for k, n, w in zip(('tokIn', 'tokOut', 'cacheRead', 'cacheWrite'), new, was):
        r[k] += n - w
    if isinstance(think, int):
        r['reasoning'] = r.get('reasoning', 0) + new[4] - was[4]
    plot(go['pts'], t, new[1] - was[1])
    # The context is the newest reply's input.
    if t >= go['at']:
        go['at'], r['ctx'] = t, new[0]

# Antigravity: its CLI (agy) and its app keep their conversations in two folders of one shape.
AG = H + '/.gemini/antigravity'
# A headless run of agy in a shell command, not its other subcommands.
AGY = re.compile(r'(?:^|[\s;&|(/])agy\s(?:[^|;&]*\s)?(?:-p|--print|--prompt|--(?:in|out)put-format)\b')

def agyfiles(i='*'):
    return files(AG + '*/brain/' + i + '/.system_generated/logs/transcript.jsonl')

def agy(p, mt, r):
    # The journal of a conversation: a line for each step, written when the step is over. A reply counts the input it
    # took from the cache apart from the rest.
    r.update(path=p, mtime=mt * 1000, id=p.split('/')[-4])
    if 'go' not in r:
        r.update(dict.fromkeys(('tokIn', 'tokOut', 'cacheRead', 'requests', 'turns'), 0), go={'tools': {}, 'pts': {}, 'gen': [0, 0]})
    go = r['go']
    for l in lines(p, r):
        d = load(l)
        r.setdefault('t0', d.get('created_at'))
        if d.get('type') == 'USER_INPUT':
            r['turns'], r['turn'] = r['turns'] + 1, d.get('created_at')
        if 'title' not in r and d.get('content'):
            # The request without its wrapping; an agent that another started has that one's message in its place.
            m = re.search(r'<USER_REQUEST>\s*(.+)|\bcontent=(.+)', str(d['content']))
            r['title'] = opening((m.group(1) or m.group(2)) if m else str(d['content']))
        if isinstance(d.get('input_tokens'), int):
            cached, said = d.get('cache_read_tokens') or 0, d.get('output_tokens') or 0
            r['ctx'] = d['input_tokens'] + cached
            for k, n in (('tokIn', r['ctx']), ('tokOut', said), ('cacheRead', cached), ('requests', 1)):
                r[k] += n
            plot(go['pts'], iso(d.get('created_at')), said)
        if d.get('model'):
            r['model'], r['effort'] = leveled(d['model'])
        for c in d.get('tool_calls') or []:
            go['tools'][c.get('name')] = go['tools'].get(c.get('name'), 0) + 1
        # A reply that calls no tool ends the turn, unless it is one that failed.
        r['over'] = d.get('type') == 'PLANNER_RESPONSE' and d.get('status') == 'DONE' and not d.get('tool_calls')
    # What the journal leaves out, a reply's thinking and how long the context may grow, is in the conversation's own
    # database, a record for each reply. The newest may still be written to: it is read again with those after it.
    i, n = go['gen']
    for i, b in ask(p.split('/brain/')[0] + '/conversations/' + r['id'] + '.db', 'SELECT idx, data FROM gen_metadata WHERE idx >= ? ORDER BY idx', i):
        go['gen'] = [i, n]
        n += field(b, 1, 4, 9) or 0
        r['reasoning'], r['ctxWindow'] = n, field(b, 1, 9, 10, 4) or r.get('ctxWindow')
    r['tools'] = sorted(go['tools'].items(), key=lambda x: -x[1])[:6]
    r['series'] = go['pts'].get('v', [])
    return r

def opening(t):
    # A request as a title: its first sentence, or the words of it a row has room for, since a terminal wraps the rest.
    t = t.strip().split('\n')[0]
    m = re.match(r'(.{8,60}?)[.;?!](?:\s|$)', t)
    return m.group(1) if m else t if len(t) <= 60 else t[:60].rsplit(None, 1)[0] + '…'

def leveled(m):
    # A model's name there ends in the effort it was asked for.
    f = re.match(r'(.+)-(none|low|medium|high|xhigh|max)$', m)
    return f.groups() if f else (m, None)

def ask(db, sql, *args):
    # A look into one of Antigravity's SQLite files that leaves nothing behind. One in use has its log of changes beside
    # it, and is read with that, as any reader does. One at rest has none: it is opened as a file nobody will change, or
    # SQLite would put a log there, or refuse.
    try:
        import sqlite3
        from urllib.parse import quote
        how = 'mode=ro' if os.path.exists(db + '-wal') else 'immutable=1'
        c = sqlite3.connect('file://' + '/' * (db[0] != '/') + quote(db, '/:') + '?' + how, uri=True, timeout=0.5)
        try:
            return c.execute(sql, args).fetchall()
        finally:
            c.close()
    except Exception:
        return []

def field(b, *path):
    # The first value at a path of field numbers in a binary record (protobuf), None where there is none.
    i = 0
    def num():
        nonlocal i
        v = s = 0
        while True:
            v, s, i = v | (b[i] & 127) << s, s + 7, i + 1
            if b[i - 1] < 128:
                return v
    try:
        while i < len(b):
            k, v = num(), None
            if k & 7 == 0:
                v = num()
            elif k & 7 == 2:
                n = num()
                v, i = b[i:i + n], i + n
            else:
                i += {1: 8, 5: 4}[k & 7]
            if k >> 3 == path[0]:
                return field(v, *path[1:]) if path[1:] else v
    except (IndexError, KeyError, TypeError):
        pass

def agybook():
    # Antigravity's own list of its conversations, by id: the folder each works in, its title, the one that started it
    # and as which agent.
    book = {}
    for db in files(AG + '*/conversation_summaries.db'):
        for i, title, dirs, up, agent in ask(db, 'SELECT conversation_id, title, workspace_uris, parent_conversation_id, agent_name FROM conversation_summaries'):
            from urllib.parse import unquote
            first = (load(dirs) or [''])[0] if str(dirs).startswith('["file://') else ''
            cwd = re.sub(r'^file://(/(?=\w:))?', '', unquote(first))
            book[i] = {k: v for k, v in (('title', title), ('cwd', cwd), ('parent', up), ('agent', agent)) if v}
    return book

def talk(p, st, book):
    # A conversation's row, or none if its files say what this scanner does not know: Antigravity promises no shape for
    # them, and what it changes must not take the other families' rows along.
    try:
        r = parse(p, st, agy)
        r.update(book.get(r['id']) or {})
        return r
    except Exception:
        return None

def agyruns():
    # What each run of agy has open, by the log it keeps: named by the second it was begun, its process on the first lines,
    # then each conversation it opens, the last being the one it is in. As records like Claude's own, so a run is found
    # under the chat whose shell started it. An old log is read only while its process lives.
    runs = {}
    for p in sorted(files(AG + '-cli/log/cli-*.log')):
        try:
            with open(p, 'rb') as f:
                pid, st = re.search(rb'process with pid (\d+)', f.read(1024)), os.fstat(f.fileno())
                if not pid or now - st.st_mtime > mins * 60 and not alive(int(pid.group(1))):
                    continue
                f.seek(max(0, st.st_size - (1 << 20)))
                t = f.read().decode('utf-8', 'replace')
            began = time.mktime(time.strptime(p[-19:-4], '%Y%m%d_%H%M%S'))
        except (OSError, ValueError):
            continue
        # A headless run says so, and names its model before the journal does.
        m = re.search(r'Print mode: starting \(.*?model="([^"]*)"', t)
        for i in re.findall(r'(?:(?:Created|Streaming) conversation |conversationID=")([0-9a-f-]{36})', t):
            runs[i] = {'sessionId': i, 'pid': int(pid.group(1)), 'began': began, 'log': p, 'print': bool(m), 'model': m.group(1) if m else ''}
    return runs

def side(p):
    try:
        return load(open(p, encoding='utf-8', errors='replace').read())
    except OSError:
        return None

def records():
    # What the chats' processes keep of themselves, a file each while it lives.
    return [side(p) or {} for p in files(H + '/.claude/sessions/*.json')]

def meta(p):
    # A subagent's record beside its journal: description, agent type, request shape, its parent agent when nested.
    return side(p[:-6] + '.meta.json')

WIN = sys.platform == 'win32'

K32 = []

def k32():
    # Windows' own calls, for what os.kill and ps do elsewhere, bound once. A handle is a pointer: its type is set, or
    # it is cut.
    if not K32:
        import ctypes as c
        k = c.WinDLL('kernel32', use_last_error=True)
        k.OpenProcess.restype = k.CreateToolhelp32Snapshot.restype = c.c_void_p
        k.OpenProcess.argtypes = (c.c_ulong, c.c_int, c.c_ulong)
        k.CloseHandle.argtypes = (c.c_void_p,)
        k.WaitForSingleObject.argtypes, k.WaitForSingleObject.restype = (c.c_void_p, c.c_ulong), c.c_ulong
        k.GetProcessTimes.argtypes = (c.c_void_p,) + (c.POINTER(c.c_ulonglong),) * 4
        k.Process32FirstW.argtypes = k.Process32NextW.argtypes = (c.c_void_p, c.c_void_p)
        K32[:] = c, k
    return K32

def alive(pid, start=None):
    # os.kill would end the process on Windows, so there the process is opened and asked whether it still runs (a
    # wait that times out at once), and, as Windows soon gives a dead process's id to another, whether it began when
    # the record says (a number there). One we may not open is someone's, so alive, and so is one that cannot be asked.
    if WIN:
        if not isinstance(pid, int) or not 0 < pid < 2 ** 32:
            return False
        try:
            c, k = k32()
            h = k.OpenProcess(0x101000, False, pid)
            if not h:
                return c.get_last_error() == 5
            try:
                if k.WaitForSingleObject(h, 0) != 0x102:
                    return False
                t, was = [c.c_ulonglong() for _ in range(4)], str(start or '').strip()
                return not was.isdigit() or not k.GetProcessTimes(h, *map(c.byref, t)) or str(t[0].value) == was
            finally:
                k.CloseHandle(h)
        except Exception:
            return True
    try:
        os.kill(pid, 0)
    except PermissionError:
        pass
    except (OSError, TypeError):
        return False
    return True

def repo(cwd):
    # The repository a git worktree belongs to, wherever the worktree lies: its .git is a file naming
    # <repo>/.git/worktrees/<name>. A folder with a .git folder of its own, or none above it, is its own project.
    d = cwd
    while d and d != H and os.path.dirname(d) != d:
        g = os.path.join(d, '.git')
        if os.path.isdir(g):
            return None
        if os.path.isfile(g):
            try:
                to = open(g, encoding='utf-8', errors='replace').read().strip().partition('gitdir:')[2].strip()
            except OSError:
                return None
            m = re.match(r'(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$', os.path.normpath(os.path.join(d, to)))
            return m.group(1).replace(os.sep, '/') if m else None
        d = os.path.dirname(d)
    return None

def remote(recs):
    # The chats claude remote-control holds open: their journals go quiet between turns, so only the process records
    # say they are alive. Desktop chats with Remote Control on carry a hostSessionId.
    return {d['sessionId'] for d in recs if d.get('sessionId') and d.get('bridgeSessionId') and not d.get('hostSessionId') and alive(d.get('pid'), d.get('procStart'))}

def ptable():
    # Every process's parent and when it began, as the records name it: ps's words, read in UTC, and on Windows the
    # creation time Windows gives, in 100 ns steps since 1601, written as a number.
    up, began = {}, {}
    if not WIN:
        import subprocess
        try:
            table = subprocess.run(['ps', '-A', '-o', 'pid=,ppid=,lstart='], capture_output=True, text=True, timeout=5,
                                   env=dict(os.environ, TZ='UTC', LC_ALL='C')).stdout
        except subprocess.SubprocessError:
            table = ''
        for f in (l.split() for l in table.splitlines()):
            if len(f) >= 2 and f[0].isdigit() and f[1].isdigit():
                up[int(f[0])], began[int(f[0])] = int(f[1]), ' '.join(f[2:])
        return up, began
    c, k = k32()
    class E(c.Structure):
        _fields_ = [('size', c.c_ulong), ('use', c.c_ulong), ('pid', c.c_ulong), ('heap', c.c_size_t), ('mod', c.c_ulong),
                    ('threads', c.c_ulong), ('ppid', c.c_ulong), ('pri', c.c_long), ('flags', c.c_ulong), ('exe', c.c_wchar * 260)]
    e, snap = E(), k.CreateToolhelp32Snapshot(2, 0)
    e.size = c.sizeof(E)
    ok = k.Process32FirstW(snap, c.byref(e))
    while ok:
        up[e.pid] = e.ppid
        ok = k.Process32NextW(snap, c.byref(e))
    k.CloseHandle(snap)
    t = [c.c_ulonglong() for _ in range(4)]
    for p in up:
        h = k.OpenProcess(0x1000, False, p)
        if h:
            if k.GetProcessTimes(h, *map(c.byref, t)):
                began[p] = str(t[0].value)
            k.CloseHandle(h)
    return up, began

def secs(s):
    # A start in seconds since 1970, from either way of naming it.
    if s.isdigit():
        return int(s) // 10 ** 7 - 11644473600
    import calendar
    try:
        return calendar.timegm(time.strptime(s, '%a %b %d %H:%M:%S %Y'))
    except ValueError:
        return None

def launched(recs):
    # The records whose processes live, and the chats another chat's shell started (a launcher script, a claude -p in a
    # Bash call): such a chat's process descends from the other's, through the shell and whatever ran in it. Those come
    # as chat → [the chat above it, when the process right under that chat began: the shell of the Bash call, which is
    # how the mod tells which command started it]. Desktop's own chats (hostSessionId) never do, so the process table is
    # asked only for the rest, and for a record the last scan did not have, whose process may be another by now.
    live = [d for d in recs if d.get('sessionId') and alive(d.get('pid'), d.get('procStart'))]
    known = {(i, v.get('pid')) for i, v in (last.get('states') or {}).items()}
    if all(d.get('hostSessionId') and (d['sessionId'], d['pid']) in known for d in live):
        return {}, live
    try:
        up, began = ptable()
    except Exception:
        up, began = {}, {}
    if not up:
        # The table did not come (a busy machine, a ps that failed): no start can be checked, and none of them is over
        # for that.
        return {}, live
    def same(d):
        # A record outlives a chat that was killed, and its process id goes to another process in time: the record
        # names when its own began, in ps's words, or on Windows as it counts it. One that names none, or otherwise, is
        # believed. A run of agy opened its log at 'began', sooner or later after it started itself, so whoever has its
        # process id and started after that is another (a few seconds aside, as Linux works its starts out).
        if d.get('began'):
            return (secs(began.get(d['pid'], '')) or float('inf')) < d['began'] + 10
        was = ' '.join(str(d.get('procStart') or '').split())
        return not re.match(r'\d+$' if WIN else r'[A-Z][a-z]{2} [A-Z][a-z]{2} +\d+ [\d:]{8} \d{4}$', was) or was == began.get(d.get('pid'))
    def newer(p, q):
        # Windows keeps a dead parent's id in its children, and gives that id to the next process: a parent is never
        # younger than its child. ps's words do not compare, and its parents are always the live ones. A process that
        # would not be asked has no start, and tells nothing.
        a, b = began.get(p), began.get(q)
        return WIN and bool(a and b) and int(a) > int(b)
    live = [d for d in live if same(d)]
    chat = {d['pid']: d['sessionId'] for d in live}
    links = {}
    for d in (d for d in live if not d.get('hostSessionId')):
        p, under = up.get(d['pid']), d['pid']
        for _ in range(16):
            if newer(p, under):
                p = None
            if not p or p == 1 or p in chat:
                break
            p, under = up.get(p), p
        if p in chat and p != d['pid']:
            links[d['sessionId']] = [chat[p], secs(began.get(under, ''))]
    return links, live

# Background tasks this journal was told have ended, by the tool call that started them, and the background shell
# commands it ran (newest last), so a load picks up what ran before it.
if mode == 'ended':
    done, at, bg = {}, {}, []
    # task: a background task's id → the Bash call that started it; stops: the tasks a TaskStop call ended, which
    # sends no notice of its own.
    task, stops = {}, {}
    # asked: each Bash call's line, by the ids in it, for a command the engine moved to the background itself (its
    # timeout ran out, a message came in): nothing in the call says so, only the task its result names.
    asked = {}
    def ran(b, ts):
        i = b['input']
        return {'id': b.get('id'), 'cmd': i['command'], 'title': i.get('description'), 'ts': ts}
    # The session's own journal and its subagents': a subagent's background commands are the session's too.
    journals = [q for j in extra for q in [j] + files(j[:-6] + '/subagents/agent-*.jsonl')]
    # When this session's process began: a background command belongs to the process that started it, so one from
    # before then is over, told or not (a resumed chat, a restarted app). quit is the journal's last word before it.
    began, quit = 0, None
    for d in records():
        if extra and d.get('sessionId') == os.path.basename(extra[0])[:-6] and alive(d.get('pid'), d.get('procStart')) and isinstance(d.get('startedAt'), (int, float)):
            began = max(began, d['startedAt'] / 1000)
    for p in journals:
        # A fork's journal opens with the lines of the chat it came from: that chat's commands are not this one's.
        mine = b'"sessionId":"' + os.path.basename(p.split('/subagents/')[0].replace('.jsonl', '')).encode() + b'"'
        for l in open(p, 'rb', 1 << 20):
            if b'"sessionId":"' in l and mine not in l:
                continue
            if began and p == extra[0] and b'"timestamp":"' in l[-4000:] + l[:4000]:
                m = re.search(rb'"timestamp":"([^"]+)"', l[:4000]) or re.search(rb'"timestamp":"([^"]+)"', l[-4000:])
                if m and (iso(m.group(1).decode()) or began) < began:
                    quit = m.group(1).decode()
            # A user line, which a tool's result may make megabytes long, is not looked through for what only a reply has.
            reply = b'"type":"user"' not in l[:400] and b'"type":"assistant"' in l
            if reply and b'"name":"Bash"' in l:
                asked.update((i.decode(), l) for i in re.findall(rb'"id":"([^"]+)"', l))
            if reply and (b'"run_in_background":true' in l or b'"name":"Monitor"' in l or b'"name":"TaskStop"' in l):
                d = load(l)
                for b in (d.get('message') or {}).get('content') or []:
                    if not (isinstance(b, dict) and b.get('type') == 'tool_use' and isinstance(b.get('input'), dict)):
                        continue
                    i = b['input']
                    if b.get('name') == 'Bash' and i.get('run_in_background') and i.get('command'):
                        bg.append(ran(b, d.get('timestamp')))
                    elif b.get('name') == 'Monitor' and i.get('command'):
                        bg.append(dict(ran(b, d.get('timestamp')), timeout=min(int(i.get('timeout_ms') or 300000), 1800000)))
                    elif b.get('name') == 'TaskStop' and i.get('task_id'):
                        stops[i['task_id']] = d.get('timestamp')
            if b'"backgroundTaskId"' in l and b'"type":"user"' in l:
                d = load(l)
                res = d.get('toolUseResult')
                content = (d.get('message') or {}).get('content')
                for b in content if isinstance(res, dict) and res.get('backgroundTaskId') and isinstance(content, list) else []:
                    if isinstance(b, dict) and b.get('type') == 'tool_result' and b.get('tool_use_id'):
                        u = task[res['backgroundTaskId']] = b['tool_use_id']
                        c = load(asked.get(u, '{}')) if all(x['id'] != u for x in bg) else {}
                        bg += [ran(x, c.get('timestamp')) for x in (c.get('message') or {}).get('content') or []
                               if isinstance(x, dict) and x.get('id') == u and (x.get('input') or {}).get('command')]
            if reply or b'<task-notification>' not in l:
                continue
            for n in re.findall(r'<task-notification>(.*?)</task-notification>', l.decode('utf-8', 'replace')):
                u, st = re.search(r'<tool-use-id>(\w+)<', n), re.search(r'<status>(\w+)<', n)
                if u and st:
                    done[u.group(1)] = st.group(1)
                    at[u.group(1)] = load(l).get('timestamp')
    for t, ts in stops.items():
        if task.get(t) and task[t] not in done:
            done[task[t]], at[task[t]] = 'killed', ts
    for b in bg:
        if began and b['id'] not in done and (iso(b['ts']) or began) < began:
            done[b['id']], at[b['id']] = 'killed', quit or b['ts']
    # And each journal read whole: the hooks count a session's tokens only from its process's start, so a resumed chat
    # would show what it spent since then; the journal holds them all.
    recs = [r for r in (parse(p, os.stat(p), claude) for p in journals) if not r['copy']]
    print(json.dumps({'done': done, 'at': at, 'bg': bg, 'recs': recs}))
    sys.exit()

def desktop():
    # Claude Desktop keeps one record per session: its own id (what claude:// links take), the CLI transcript id, the
    # folder it was opened in and the session that started it. What a record says comes back in 'records' and goes in
    # with the next scan: unchanged (same mtime and size) it is not read again, 200 files being a scan's largest part.
    A = {'darwin': H + '/Library/Application Support', 'win32': os.environ.get('APPDATA', '').replace(os.sep, '/')}.get(sys.platform, H + '/.config') + '/Claude/'
    paths = files(A + 'claude-code-sessions/*/*/local_*.json') + files(A + 'local-agent-mode-sessions/**/local_*.json', recursive=True)
    # The mod looks at these between scans: Desktop replaces a record to change it, so the folder's time tells of any.
    out['watch'] = sorted({os.path.dirname(p) for p in paths})
    kept, recs = last.get('records') or {}, {}
    for p, st in stats(paths).items():
        r = kept.get(p)
        if not r or r['mtime'] != st.st_mtime or r['size'] != st.st_size:
            d = side(p) or {}
            r = {'mtime': st.st_mtime, 'size': st.st_size, 'id': d.get('sessionId'), 'cli': d.get('cliSessionId'), 'cwd': d.get('cwd'), 'title': d.get('title'),
                 'from': (d.get('spawnedFrom') or {}).get('sessionId'), 'off': bool(d.get('isArchived')), 'kind': 'code' if 'claude-code-sessions' in p else 'work'}
        recs[p] = r
    out['records'] = recs
    cli = {r['id']: r['cli'] for r in recs.values() if r['cli']}
    return {r['cli']: {'id': r['id'], 'kind': r['kind'], 'cwd': r['cwd'], 'title': r['title'], 'parent': cli.get(r['from'])}
            for r in recs.values() if r['cli'] and not r['off']}

def withDesk(r, desk):
    r['desktop'] = desk.get(os.path.basename(r['path'].split('/subagents/')[0])[:36].replace('.jsonl', ''))
    if r['desktop'] and r['desktop']['cwd'] and '/subagents/' not in r['path']:
        r['cwd'] = r['desktop']['cwd']
    return r

def parents(paths, desk, spawned):
    # The journals the given ones hang under: a subagent's session and, when nested, its parent agent; a Desktop
    # session's starter; the chat whose shell started it. Read even when quiet, so no child is drawn as a root of its own.
    out = set()
    for p in paths:
        if '/subagents/' in p:
            s = p.split('/subagents/')[0]
            out.add(s + '.jsonl')
            up = (meta(p) or {}).get('parentAgentId')
            if up:
                out.add(s + '/subagents/agent-' + str(up) + '.jsonl')
        else:
            d = desk.get(os.path.basename(p)[:36])
            up = (d or {}).get('parent') or (spawned.get(os.path.basename(p)[:-6]) or [None])[0]
            if up:
                out.update(files(H + '/.claude/projects/*/' + up + '.jsonl'))
    return out - set(paths)

days = {(datetime.date.today() - datetime.timedelta(days=i)).strftime('%Y/%m/%d') for i in (0, 1)}
out = {'codex': [], 'claude': [], 'agy': [], 'dirs': [H + '/.codex/sessions/' + d for d in sorted(days)]}
# 'only' reads the rollouts it is given and nothing else: a session's own, between shared scans.
cx = ([] if mode == 'only' else [p for d in days for p in files(H + '/.codex/sessions/' + d + '/rollout-*.jsonl')]) + extra
for p, st in recent(set(cx)).items():
    out['codex'].append(parse(p, st, codex))
# A child thread's parent rollout, read even when quiet; the rollout's name ends in its thread id.
seen = {r.get('id') for r in out['codex']}
want = {r['parent'] for r in out['codex'] if r.get('parent') and r['parent'] not in seen}
while want:
    found = stats(q for pid in want for q in files(H + '/.codex/sessions/*/*/*/rollout-*-' + pid + '.jsonl'))
    seen |= want
    out['codex'] += [parse(p, st, codex) for p, st in found.items()]
    want = {r['parent'] for r in out['codex'] if r.get('parent') and r['parent'] not in seen}
try:
    index = open(H + '/.codex/session_index.jsonl', encoding='utf-8', errors='replace').read()
except OSError:
    index = ''
for r in out['codex']:
    # Its name is on the last line that gives its id: searched for, not parsed, since few rollouts ask of many lines.
    at = index.rfind('"' + str(r.get('id')) + '"')
    name = load(index[index.rfind('\n', 0, at) + 1:].split('\n', 1)[0]).get('thread_name') if at >= 0 else None
    if name:
        r['title'] = name
if mode == 'all':
    desk = desktop()
    procs = records()
    held = remote(procs)
    runs = agyruns()
    links, live = launched(procs + list(runs.values()))
    # Every chat whose process lives, Desktop's too: a started chat with none has ended, whatever its journal's age.
    living = {d['sessionId'] for d in live}
    # Who started whom, kept a day past the child's end: its process is gone then, and a finished run stays under the
    # chat that started it. The previous scan carries it in: chat → [the chat above it, when last seen alive, when the
    # shell that started it began].
    spawned = {k: v for k, v in (last.get('spawned') or {}).items() if isinstance(v, list) and len(v) >= 2 and now - v[1] < 86400}
    spawned.update((k, [v[0], now, v[1]]) for k, v in links.items())
    out['spawned'] = spawned
    # The folder of the process records: its time moves when a chat starts or ends, and only then, so the mod asks for
    # the next scan as soon as a launcher's chat appears rather than within a minute.
    # So are the folders where Antigravity puts a new conversation and a run of agy its log.
    out['watch'] = out['watch'] + [H + '/.claude/sessions'] + files(AG + '*/brain') + files(AG + '-cli/log')
    # Every session's Desktop title, so a quiet one that is not listed below still reads its own here.
    out['titles'] = {d['sessionId']: desk[d['sessionId']]['title'] for d in procs if (desk.get(d.get('sessionId')) or {}).get('title')}
    # Antigravity's conversations: the recent ones, those a living run has open however long their journals have been
    # quiet, and the quiet ones above them.
    ag = recent(agyfiles())
    ag.update(stats(q for i in set(runs) & living for q in agyfiles(i)))
    book, add = agybook() if ag else {}, set(ag)
    while add:
        add = stats(q for i in {(book.get(p.split('/')[-4]) or {}).get('parent') for p in add} - {None} for q in agyfiles(i))
        add = {p: st for p, st in add.items() if p not in ag}
        ag.update(add)
    for r in filter(None, (talk(p, st, book) for p, st in ag.items())):
        # An agent works in the process of the conversation that started it, however far up.
        i = r['id']
        for _ in range(8):
            i = i if i in runs else (book.get(i) or {}).get('parent') or i
        run = runs.get(i) or {}
        if run.get('model') and not r.get('model'):
            r['model'], r['effort'] = leveled(run['model'])
        # A headless run is at work as long as its process lives: its turn waits for the agents and commands it started.
        # Of a conversation no log names (the app's, one of an older log) nobody can say whether its process lives.
        r['up'] = i in living if run else None
        r['busy'] = bool(r['up'] and (not r.get('over') or run['print'] and i == r['id']))
        r['log'] = run['log'] if r['up'] else None
        r['by'], r['shellAt'] = (spawned.get(r['id']) or [None])[0], ((spawned.get(r['id']) or []) + [None] * 3)[2]
        out['agy'].append(r)
    cl = recent(files(H + '/.claude/projects/*/*.jsonl') + files(H + '/.claude/projects/*/*/subagents/agent-*.jsonl'))
    # A started chat whose process lives is listed however long its journal has been quiet, as a held one is, one at work
    # or waiting for its person, and the chat that started a listed run of agy.
    want = set(held) | set(links) | {d['sessionId'] for d in live if d.get('status') not in (None, 'idle')} | {r['by'] for r in out['agy']}
    cl.update(stats(q for sid in want - set(runs) - {None} - {os.path.basename(p)[:-6] for p in cl} for q in files(H + '/.claude/projects/*/' + sid + '.jsonl')))
    add = parents(cl, desk, spawned)
    while add:
        add = stats(add)
        cl.update(add)
        add = parents(add, desk, spawned)
    # The least left to read first, so a journal of gigabytes met for the first time holds no other up.
    rows = {p: parse(p, cl[p], claude) for p in sorted(cl, key=lambda p: cl[p].st_size - (cache.get(p) or {}).get('at', 0))}
    # A long journal gone quiet is carried along for a day as it was read, or its chat's next word would cost reading it
    # all again. So is one copied whole into a fork, which is no row.
    out['kept'] = [r for p, r in {**cache, **rows}.items() if '/.codex/sessions/' not in p and now - r.get('mtime', 0) / 1000 < 86400
                   and (r.get('copy') or p not in rows and r.get('size', 0) > 1 << 26)]
    for p in cl:
        r = withDesk(rows[p], desk)
        sid = os.path.basename(p)[:-6]
        r['live'] = sid in held
        if r['live']:
            r['entry'] = 'remote-control'
        # Set on every row, cached ones too: the chat whose shell started it, whether its process lives, and when the
        # shell that started it began.
        r['by'], r['up'], r['shellAt'] = (spawned.get(sid) or [None])[0], sid in living, ((spawned.get(sid) or []) + [None] * 3)[2]
        out['claude'].append(r)
    # What each living chat says it is doing in its record: busy, idle, or waiting for its person and for what, and since
    # when. Of two processes in one chat the last to say so. Read anew after the journals, which may take seconds: this
    # is to be the latest word.
    real = {(d['sessionId'], d['pid']) for d in live}
    out['states'] = {d['sessionId']: {'is': d['status'], 'at': d.get('statusUpdatedAt'), 'for': d.get('waitingFor'), 'pid': d['pid']}
                     for d in sorted(records(), key=lambda d: d.get('statusUpdatedAt') or 0) if d.get('status') and (d.get('sessionId'), d.get('pid')) in real}
elif me:
    desk = desktop()
    # The title Claude Desktop gives this session, so its row reads as it does among all sessions.
    out['title'] = (desk.get(me) or {}).get('title')
    for sid, d in desk.items():
        for p, st in stats(files(H + '/.claude/projects/*/' + sid + '.jsonl') if d['parent'] == me else []).items():
            out['claude'].append(withDesk(parse(p, st, claude), desk))
    # And the chats and the runs of agy its shell started, by the links the scan of all keeps, which come in with the
    # previous scan.
    book = None
    for sid, v in (last.get('spawned') or {}).items():
        for p, st in stats(files(H + '/.claude/projects/*/' + sid + '.jsonl') + agyfiles(sid) if isinstance(v, list) and v[:1] == [me] else []).items():
            if '/brain/' in p:
                book = agybook() if book is None else book
            r = talk(p, st, book) if '/brain/' in p else withDesk(parse(p, st, claude), desk)
            if r:
                r['by'], r['busy'], r['up'], r['shellAt'] = me, False, False, (v + [None] * 3)[2]
                out['agy' if '/brain/' in p else 'claude'].append(r)
out['claude'] = [r for r in out['claude'] if not r.get('copy')]
# A codex_exec rollout starts within two minutes of the Bash call that launched it, and so does a conversation of agy, in
# the chat its process descends from where that is known.
launches = [l for r in out['claude'] for l in r.get('launches') or []]
for r in out['codex'] + out['agy']:
    t = iso(r.get('t0'))
    kind = 'codex' if r.get('originator') == 'codex_exec' else 'agy' if '-cli/brain/' in r['path'] and not r.get('parent') else None
    near = [l for l in launches if t and iso(l['ts']) and 0 <= t - iso(l['ts']) <= 120 and l['kind'] == kind and (r.get('by') or '') in l['path']]
    if near:
        r['launch'] = max(near, key=lambda l: iso(l['ts']))
        # A run of agy over before any scan saw its process still sits under the chat that made the call.
        if kind == 'agy' and not r['by']:
            r['by'] = os.path.basename(r['launch']['path'].split('/subagents/')[0]).replace('.jsonl', '')
# Each worktree's repository, by the folders listed and this chat's own, so a worktree outside .claude/worktrees and
# .codex/worktrees groups under its project too; a missing folder is looked up no further.
dirs = {r.get('cwd') for k in ('codex', 'claude', 'agy') for r in out[k]} | {os.getcwd().replace(os.sep, '/')}
out['repos'] = {c: m for c in dirs if c and os.path.isdir(c) for m in [repo(c)] if m}
print(json.dumps(out))
`
