"""Self-check of scan.py on fictional journals in a temporary home: quiet parents are read for their active children
(a session for its subagent, an agent for a nested one, a Codex thread for its child), a chat Remote Control holds
open stays listed while alive, the cache on stdin spares unchanged journals, one that grew is read on from where the last scan stopped and one its time was not enough for over several, a user line quoting an assistant line is still a turn, 'only' reads the rollouts it is given and the threads above them and nothing else, every live session's Desktop title comes with the scan of all, a session's own scan finds what it started, a Desktop record unchanged is not read again, a thread's name is its last, a git worktree anywhere names its repository, a session's thinking tokens are summed where its replies count them, a load's look back returns each journal read whole, and a chat another chat's shell started hangs under that chat by their processes, a day past its end too. Run: python3 -I tests/scan_test.py"""
import json, os, subprocess, sys, tempfile, time, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
now = time.time()
OLD, FRESH = now - 40 * 60, now - 30


def text(lines):
    return ''.join(json.dumps(l, separators=(',', ':')) + '\n' for l in lines)


def write(path, lines, mtime, mode='w'):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, mode) as f:
        f.write(lines if isinstance(lines, str) else text(lines))
    os.utime(path, (mtime, mtime))


def scan(home, *args, stdin='{}', cwd=None, script=os.path.join(ROOT, 'scan.py')):
    r = subprocess.run([sys.executable, '-I', script, *args], input=stdin, capture_output=True, text=True, encoding='utf-8', env={**os.environ, 'HOME': home, 'USERPROFILE': home, 'APPDATA': home + '/AppData/Roaming'}, cwd=cwd)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def started(pid):
    # When a process began, as the records name it: ps's words, or on Windows its creation time as Windows counts it.
    if sys.platform != 'win32':
        return subprocess.run(['ps', '-p', str(pid), '-o', 'lstart='], capture_output=True, text=True, env=dict(os.environ, TZ='UTC', LC_ALL='C')).stdout.strip()
    import ctypes as c
    k = c.WinDLL('kernel32')
    k.OpenProcess.restype, k.CloseHandle.argtypes = c.c_void_p, (c.c_void_p,)
    k.GetProcessTimes.argtypes = (c.c_void_p,) + (c.POINTER(c.c_ulonglong),) * 4
    h, t = k.OpenProcess(0x1000, False, pid), [c.c_ulonglong() for _ in range(4)]
    k.GetProcessTimes(h, *map(c.byref, t))
    k.CloseHandle(h)
    return str(t[0].value)


def iso(t):
    return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat().replace('+00:00', 'Z')


with tempfile.TemporaryDirectory() as home:
    home = home.replace(os.sep, '/')  # the scanner's paths use / on every system
    P = home + '/.claude/projects/-x-Proj/'
    user = {'type': 'user', 'cwd': '/x/Proj', 'timestamp': iso(OLD - 60), 'message': {'role': 'user', 'content': 'start'}}
    reply = {'type': 'assistant', 'cwd': '/x/Proj', 'timestamp': iso(OLD - 50), 'entrypoint': 'cli',
             'message': {'id': 'm1', 'model': 'claude-opus-5-5', 'usage': {'input_tokens': 10, 'output_tokens': 5}, 'content': []}}
    # A user line quoting an assistant line (a journal read back): a turn, not a reply.
    quote = {'type': 'user', 'timestamp': iso(OLD - 40), 'message': {'role': 'user', 'content': 'saw {"type":"assistant"} in the log'}}
    write(P + 'S1.jsonl', [user, reply, quote], OLD)
    write(P + 'S1/subagents/agent-a1.jsonl', [dict(user, timestamp=iso(OLD - 30))], OLD)
    json.dump({'description': 'Outer', 'agentType': 'Explore'}, open(P + 'S1/subagents/agent-a1.meta.json', 'w'))
    write(P + 'S1/subagents/agent-a2.jsonl', [dict(user, timestamp=iso(FRESH))], FRESH)
    json.dump({'description': 'Inner', 'parentAgentId': 'a1'}, open(P + 'S1/subagents/agent-a2.meta.json', 'w'))
    # A session nobody is waiting on: quiet, and no child of anything.
    write(P + 'S2.jsonl', [user, reply], OLD)
    day = datetime.date.today().strftime('%Y/%m/%d')
    C = home + '/.codex/sessions/' + day + '/'
    meta = lambda tid, parent=None, t=OLD: {'timestamp': iso(t), 'type': 'session_meta', 'payload': {'id': tid, 'cwd': '/x/Proj', 'originator': 'Codex Desktop', 'timestamp': iso(t), 'parent_thread_id': parent, 'thread_source': 'user'}}
    turn = {'timestamp': iso(FRESH), 'type': 'event_msg', 'payload': {'type': 'turn_context', 'model': 'gpt-6', 'effort': 'high'}}
    write(C + 'rollout-2026-10-16T10-00-00-T1.jsonl', [meta('T1'), turn], OLD)
    write(C + 'rollout-2026-10-16T10-05-00-T2.jsonl', [meta('T2', 'T1', FRESH), turn], FRESH)

    out = scan(home, 'all', '15')
    paths = {r['path'].split('/')[-1]: r for r in out['claude']}
    assert set(paths) == {'S1.jsonl', 'agent-a1.jsonl', 'agent-a2.jsonl'}, sorted(paths)
    assert paths['S1.jsonl']['turns'] == 2 and paths['S1.jsonl']['requests'] == 1, paths['S1.jsonl']
    assert paths['S1.jsonl']['cwd'] == '/x/Proj' and paths['S1.jsonl']['t0'] == iso(OLD - 60)
    assert paths['agent-a2.jsonl']['meta']['parentAgentId'] == 'a1'
    assert {r['id'] for r in out['codex']} == {'T1', 'T2'}, out['codex']
    assert 'reasoning' not in paths['S1.jsonl'], paths['S1.jsonl']

    # Thinking tokens: summed over the replies that count them, a reply with no count adding nothing.
    thought = lambda mid, out, th: dict(reply, timestamp=iso(FRESH), message=dict(reply['message'], id=mid, usage={'input_tokens': 10, 'output_tokens': out, 'output_tokens_details': {'thinking_tokens': th}}))
    write(P + 'S3.jsonl', [user, thought('m2', 40, 30), thought('m3', 20, 5), thought('m4', 9, None), dict(reply, message=dict(reply['message'], id='m5'))], FRESH)
    s3 = next(r for r in scan(home, 'all', '15')['claude'] if r['path'].endswith('/S3.jsonl'))
    assert s3['reasoning'] == 35 and s3['tokOut'] == 74, s3
    # A load's look back reads the session's journal whole, and its subagents', for what the hooks have not seen.
    back = scan(home, 'ended', '0', P + 'S3.jsonl')['recs']
    assert [(r['tokIn'], r['tokOut'], r['reasoning']) for r in back] == [(40, 74, 35)], back
    assert {r['path'].split('/')[-1] for r in scan(home, 'ended', '0', P + 'S1.jsonl')['recs']} == {'S1.jsonl', 'agent-a1.jsonl', 'agent-a2.jsonl'}

    # A chat Remote Control holds open: listed while quiet, titled from beside its journal, and only while alive.
    # A Desktop chat with Remote Control on, and a record whose process is gone, stay out.
    write(P + 'R1.jsonl', [user], OLD)
    os.makedirs(P + 'R1')
    json.dump({'customTitle': 'Held'}, open(P + 'R1/custom-title.json', 'w'))
    write(P + 'R2.jsonl', [user], OLD)
    write(P + 'R3.jsonl', [user], OLD)
    # One that has ended keeps its marker beside the journal, and so its label.
    write(P + 'R4.jsonl', [user], FRESH)
    os.makedirs(P + 'R4')
    json.dump({'eventId': 'e'}, open(P + 'R4/ccr-tip.json', 'w'))
    gone = subprocess.Popen([sys.executable, '-c', ''])
    gone.wait()
    os.makedirs(home + '/.claude/sessions')
    for name, rec in (('1', {'sessionId': 'R1', 'bridgeSessionId': 'b', 'pid': os.getpid()}),
                      ('2', {'sessionId': 'R2', 'bridgeSessionId': 'b', 'pid': os.getpid(), 'hostSessionId': 'local_x'}),
                      ('3', {'sessionId': 'R3', 'bridgeSessionId': 'b', 'pid': gone.pid})):
        json.dump(rec, open(home + '/.claude/sessions/' + name + '.json', 'w'))
    held = {r['path'].split('/')[-1]: r for r in scan(home, 'all', '15')['claude']}
    assert 'R2.jsonl' not in held and 'R3.jsonl' not in held, sorted(held)
    assert held['R1.jsonl']['live'] and held['R1.jsonl']['entry'] == 'remote-control' and held['R1.jsonl']['title'] == 'Held', held['R1.jsonl']
    assert not held['S1.jsonl']['live']
    assert not held['R4.jsonl']['live'] and held['R4.jsonl']['entry'] == 'remote-control', held['R4.jsonl']
    for f in os.listdir(home + '/.claude/sessions'):
        os.remove(home + '/.claude/sessions/' + f)
    assert 'R1.jsonl' not in {r['path'].split('/')[-1] for r in scan(home, 'all', '15', stdin=json.dumps({'claude': list(held.values())}))['claude']}

    # The cache: an unchanged journal's row comes back as given; a changed one is read anew.
    paths['S1.jsonl']['title'] = 'CACHED'
    write(P + 'S1/subagents/agent-a2.jsonl', [dict(user, timestamp=iso(FRESH)), reply], FRESH + 1)
    again = {r['path'].split('/')[-1]: r for r in scan(home, 'all', '15', stdin=json.dumps(out))['claude']}
    assert again['S1.jsonl']['title'] == 'CACHED', again['S1.jsonl']
    assert again['agent-a2.jsonl']['requests'] == 1 and 'title' not in again['agent-a2.jsonl'], again['agent-a2.jsonl']

    # A journal that grew is read on from where the last scan stopped, not anew: what that scan made of it stays. A reply
    # written in two parts, a scan between them, counts once with its last counts; a line still being written waits.
    row = lambda o, name: next((r for k in ('claude', 'codex') for r in o[k] if r['path'].endswith(name)), None)
    part = lambda out: thought('g1', out, out // 2)
    write(P + 'G1.jsonl', [user, part(4)], FRESH)
    first = scan(home, 'all', '15')
    row(first, '/G1.jsonl')['title'] = 'READ BEFORE'
    tail = text([thought('g2', 5, 1)])
    write(P + 'G1.jsonl', text([part(10), user]) + tail[:50], FRESH + 1, 'a')
    then = scan(home, 'all', '15', stdin=json.dumps(first))
    g = row(then, '/G1.jsonl')
    assert (g['title'], g['tokIn'], g['tokOut'], g['reasoning'], g['requests'], g['turns']) == ('READ BEFORE', 10, 10, 5, 1, 2), g
    write(P + 'G1.jsonl', tail[50:], FRESH + 2, 'a')
    g = row(scan(home, 'all', '15', stdin=json.dumps(then)), '/G1.jsonl')
    assert (g['title'], g['tokIn'], g['tokOut'], g['requests'], sum(g['series'])) == ('READ BEFORE', 20, 15, 2, 15), g
    # One cut short or replaced is another journal: read anew.
    write(P + 'G1.jsonl', [user], FRESH + 3)
    g = row(scan(home, 'all', '15', stdin=json.dumps(then)), '/G1.jsonl')
    assert 'title' not in g and (g['requests'], g['turns']) == (0, 1), g
    os.remove(P + 'G1.jsonl')

    # A scan whose time is up leaves each journal where it got to, a megabyte in at least, and the next goes on: in the
    # end as if read whole. A long one gone quiet is no row, but is kept as read, and goes on when its chat does.
    code = open(os.path.join(ROOT, 'scan.py'), encoding='utf-8').read()
    assert 'now + 12' in code and '1 << 26' in code
    open(home + '/hurried.py', 'w', encoding='utf-8').write(code.replace('now + 12', 'now').replace('1 << 26', '1 << 20'))
    hurried = lambda o: scan(home, 'all', '15', stdin=json.dumps(o), script=home + '/hurried.py')
    count = {'timestamp': iso(FRESH), 'type': 'event_msg', 'payload': {'type': 'token_count', 'info': {'total_token_usage': {'input_tokens': 90, 'output_tokens': 30}}}}
    write(P + 'B1.jsonl', [user] + [thought('b%d' % i, 3, 1) for i in range(12000)], FRESH)
    write(C + 'rollout-2026-10-16T10-09-00-B2.jsonl', [meta('B2', t=FRESH), turn] + [count] * 9000, FRESH)
    whole, cut, parts = scan(home, 'all', '15'), {}, []
    while not parts or parts[-1]:
        cut = hurried(cut)
        parts.append([r['path'][-8:-6] for k in ('codex', 'claude') for r in cut[k] if r.get('more')])
    assert parts[0] == ['B2', 'B1'] and len(parts) > 2, parts
    assert row(cut, '/B1.jsonl') == row(whole, '/B1.jsonl') and row(cut, '-B2.jsonl') == row(whole, '-B2.jsonl'), (row(cut, '/B1.jsonl'), row(whole, '/B1.jsonl'))
    assert row(whole, '/B1.jsonl')['tokOut'] == 36000 and row(whole, '-B2.jsonl')['requests'] == 9000
    os.utime(P + 'B1.jsonl', (OLD, OLD))
    quiet = hurried(cut)
    assert not row(quiet, '/B1.jsonl') and [r['path'][-8:] for r in quiet['kept'] if not r['copy']] == ['B1.jsonl'], quiet['kept']
    quiet['kept'][0]['title'] = 'READ BEFORE'
    write(P + 'B1.jsonl', [user], FRESH + 1, 'a')
    b = row(hurried(quiet), '/B1.jsonl')
    assert (b['title'], b['tokOut'], b['turns']) == ('READ BEFORE', 36000, 2), b
    os.remove(P + 'B1.jsonl')
    os.remove(C + 'rollout-2026-10-16T10-09-00-B2.jsonl')

    # 'only': the rollouts named, the threads above them, no journals and no Desktop records.
    one = scan(home, 'only', '5', C + 'rollout-2026-10-16T10-05-00-T2.jsonl')
    assert {r['id'] for r in one['codex']} == {'T1', 'T2'} and one['claude'] == [], one
    assert one['dirs'] == [home + '/.codex/sessions/' + d for d in sorted({day, (datetime.date.today() - datetime.timedelta(days=1)).strftime('%Y/%m/%d')})], one['dirs']

    # A live session's Desktop title and the folder its record lies in, whether or not its journal is listed.
    A = home + {'darwin': '/Library/Application Support', 'win32': '/AppData/Roaming'}.get(sys.platform, '/.config') + '/Claude/claude-code-sessions/a/b/'
    os.makedirs(A)
    json.dump({'sessionId': 'local_1', 'cliSessionId': 'S2', 'title': 'Quiet chat', 'cwd': '/x/Proj'}, open(A + 'local_1.json', 'w'))
    json.dump({'sessionId': 'local_2', 'cliSessionId': 'S9', 'title': 'Not running', 'cwd': '/x/Proj'}, open(A + 'local_2.json', 'w'))
    json.dump({'sessionId': 'S2', 'pid': os.getpid()}, open(home + '/.claude/sessions/4.json', 'w'))
    both = scan(home, 'all', '15')
    assert both['titles'] == {'S2': 'Quiet chat'}, both['titles']
    # The folders the mod looks at between scans: Desktop's records, and the process records, which a new chat moves.
    assert both['watch'] == [A[:-1], home + '/.claude/sessions'], both['watch']
    assert 'S2.jsonl' not in {r['path'].split('/')[-1] for r in both['claude']}

    # A session's own scan: its Desktop title and the sessions it started, an archived one left out.
    json.dump({'sessionId': 'local_3', 'cliSessionId': 'S1', 'title': 'Child', 'cwd': '/x/Proj', 'spawnedFrom': {'sessionId': 'local_1'}}, open(A + 'local_3.json', 'w'))
    json.dump({'sessionId': 'local_4', 'cliSessionId': 'R1', 'title': 'Shelved', 'isArchived': True, 'spawnedFrom': {'sessionId': 'local_1'}}, open(A + 'local_4.json', 'w'))
    mine = scan(home, 'codex:S2', '5')
    assert mine['title'] == 'Quiet chat', mine['title']
    assert [(r['path'].split('/')[-1], r['desktop']['parent']) for r in mine['claude']] == [('S1.jsonl', 'S2')], mine['claude']

    # What a record said comes back in 'records': unchanged it is not read again; changed it is, and gone it is gone.
    kept = json.loads(json.dumps(mine['records']))
    assert set(kept) == {A + 'local_%d.json' % i for i in (1, 2, 3, 4)}, sorted(kept)
    kept[A + 'local_1.json']['title'] = 'CACHED'
    assert scan(home, 'all', '15', stdin=json.dumps({'records': kept}))['titles'] == {'S2': 'CACHED'}
    json.dump({'sessionId': 'local_1', 'cliSessionId': 'S2', 'title': 'Renamed', 'cwd': '/x/Proj'}, open(A + 'local_1.json', 'w'))
    os.remove(A + 'local_2.json')
    fresh = scan(home, 'all', '15', stdin=json.dumps({'records': kept}))
    assert fresh['titles'] == {'S2': 'Renamed'} and A + 'local_2.json' not in fresh['records'], fresh['titles']

    # A thread's name: the last line that gives its id; a line that is no JSON is passed over.
    with open(home + '/.codex/session_index.jsonl', 'w') as f:
        f.write('{"id":"T1","thread_name":"Old"}\nnot json\n{"id":"T2","thread_name":"Other"}\n{"id":"T1","thread_name":"New"}')
    assert {r['id']: r['title'] for r in scan(home, 'all', '15')['codex']} == {'T1': 'New', 'T2': 'Other'}

    # A worktree outside .claude/worktrees belongs to its repository, found from a folder inside it; a plain repository
    # and a folder in no repository are their own projects.
    W = os.path.realpath(home).replace(os.sep, '/') + '/work'  # the folder Python finds itself in, /private/var on macOS
    os.makedirs(home + '/work/Repo/.git/worktrees/feat')
    os.makedirs(home + '/work/wt/feat/src')
    open(home + '/work/wt/feat/.git', 'w').write('gitdir: ../../Repo/.git/worktrees/feat\n')
    assert scan(home, 'only', '15', cwd=home + '/work/wt/feat/src')['repos'] == {W + '/wt/feat/src': W + '/Repo'}
    assert scan(home, 'only', '15', cwd=home + '/work/Repo')['repos'] == {}
    assert scan(home, 'only', '15', cwd=home + '/work')['repos'] == {}

    # A chat another chat's shell started: its process descends from that chat's, through what ran in the shell. Listed
    # while its process lives however quiet, its starter with it, at work as its record says; kept under the starter
    # once it ends, by the links the next scan is given, for a day; and found by the starter's own scan.
    born = time.time()
    tree = subprocess.Popen([sys.executable, '-c', 'import subprocess, sys, time; c = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"]); print(c.pid, flush=True); time.sleep(600)'],
                            stdout=subprocess.PIPE, text=True)
    kid = int(tree.stdout.readline())
    try:
        write(P + 'L0.jsonl', [user, reply], OLD)
        write(P + 'L1.jsonl', [user, reply], OLD)
        json.dump({'sessionId': 'L0', 'pid': tree.pid, 'hostSessionId': 'local_l0'}, open(home + '/.claude/sessions/5.json', 'w'))
        json.dump({'sessionId': 'L1', 'pid': kid, 'status': 'busy'}, open(home + '/.claude/sessions/6.json', 'w'))
        run = scan(home, 'all', '15')
        rows = {r['path'].split('/')[-1]: r for r in run['claude']}
        assert (rows['L1.jsonl']['by'], rows['L1.jsonl']['busy']) == ('L0', True), rows.get('L1.jsonl')
        assert rows['L0.jsonl']['by'] is None and not rows['L0.jsonl']['busy'], sorted(rows)
        assert list(run['spawned']) == ['L1'] and run['spawned']['L1'][0] == 'L0', run['spawned']
        # Its process lives, and the link tells when the process right under the starter began: the Bash call's shell.
        assert rows['L1.jsonl']['up'] and rows['L0.jsonl']['up'] and abs(rows['L1.jsonl']['shellAt'] - born) < 30, rows['L1.jsonl']
        assert run['spawned']['L1'][2] == rows['L1.jsonl']['shellAt']
        # A record left by a killed chat whose process id went to another process: it began at another time, so
        # it is no chat's; one that names its true start is.
        began = started(kid)
        wrong = '126227808000000000' if sys.platform == 'win32' else 'Mon Jan  1 00:00:00 2001'
        json.dump({'sessionId': 'L1', 'pid': kid, 'status': 'busy', 'procStart': wrong}, open(home + '/.claude/sessions/6.json', 'w'))
        assert scan(home, 'all', '15')['spawned'] == {}
        json.dump({'sessionId': 'L1', 'pid': kid, 'status': 'busy', 'procStart': began}, open(home + '/.claude/sessions/6.json', 'w'))
        assert list(scan(home, 'all', '15')['spawned']) == ['L1'], began
    finally:
        tree.kill()
        tree.wait()
        os.kill(kid, 9)
    for f in ('5', '6'):
        os.remove(home + '/.claude/sessions/' + f + '.json')
    write(P + 'L1.jsonl', [user, reply], FRESH)
    after = {r['path'].split('/')[-1]: r for r in scan(home, 'all', '15', stdin=json.dumps({'spawned': run['spawned']}))['claude']}
    assert (after['L1.jsonl']['by'], after['L1.jsonl']['busy'], after['L1.jsonl']['up']) == ('L0', False, False) and 'L0.jsonl' in after, after.get('L1.jsonl')
    assert after['L1.jsonl']['shellAt'] == run['spawned']['L1'][2]
    stale = {'L1': ['L0', now - 2 * 86400]}
    assert next(r for r in scan(home, 'all', '15', stdin=json.dumps({'spawned': stale}))['claude'] if r['path'].endswith('/L1.jsonl'))['by'] is None
    own = scan(home, 'codex:L0', '5', stdin=json.dumps({'spawned': run['spawned']}))['claude']
    assert [(r['path'].split('/')[-1], r['by'], r['up'], r['shellAt']) for r in own] == [('L1.jsonl', 'L0', False, run['spawned']['L1'][2])], own
    # A chat forked from another starts as a copy of that chat's journal and of its subagents' journals, their lines
    # still naming the chat they were written in. The fork begins at its own first line and counts its own tokens;
    # a copied subagent is no agent of it, one it ran itself is.
    theirs = lambda d, **k: dict(d, sessionId='F0', **k)
    ours = lambda d, **k: dict(d, sessionId='F1', **k)
    write(P + 'F1.jsonl', [theirs(user), theirs(reply), ours(user, timestamp=iso(FRESH - 20)),
                           ours(reply, timestamp=iso(FRESH - 10), message=dict(reply['message'], id='m9', usage={'input_tokens': 3, 'output_tokens': 2}))], FRESH)
    write(P + 'F1/subagents/agent-c1.jsonl', [theirs(user), theirs(reply)], FRESH)
    write(P + 'F1/subagents/agent-c2.jsonl', [ours(user, timestamp=iso(FRESH - 5))], FRESH)
    fork = {r['path'].split('-x-Proj/')[1]: r for r in scan(home, 'all', '15')['claude'] if '/F1' in r['path']}
    assert sorted(fork) == ['F1.jsonl', 'F1/subagents/agent-c2.jsonl'], sorted(fork)
    # The copy is remembered as one, so the next scan need not read it to know.
    assert [r['path'].split('/')[-1] for r in scan(home, 'all', '15')['kept']] == ['agent-c1.jsonl']
    f = fork['F1.jsonl']
    assert (f['t0'], f['tokIn'], f['tokOut'], f['requests'], f['turns'], f['cwd']) == (iso(FRESH - 20), 3, 2, 1, 1, '/x/Proj'), f
    assert [r['path'].split('/')[-1] for r in scan(home, 'ended', '0', P + 'F1.jsonl')['recs']] == ['F1.jsonl', 'agent-c2.jsonl']
    # What a journal says of its background commands. A notice ends one; so does a TaskStop of its task, which sends
    # no notice; and one from before this session's process began is over with the process that ran it, at the
    # journal's last word before then. One started since still runs. A fork's copied lines are the other chat's.
    def call(i, at, **k):
        return {'type': 'assistant', 'timestamp': iso(at), 'sessionId': k.pop('sid', 'E1'), 'message': {'id': 'c' + i, 'content': [
            {'type': 'tool_use', 'id': i, 'name': k.pop('name', 'Bash'), 'input': k or {'command': 'run ' + i, 'run_in_background': True}}]}}
    began = now - 3600
    write(P + 'E1.jsonl', [
        call('copied', began - 900, sid='E0'),
        call('lost', began - 600),
        dict(user, sessionId='E1', timestamp=iso(began - 300)),
        call('stopped', began + 60),
        {'type': 'user', 'timestamp': iso(began + 61), 'sessionId': 'E1', 'toolUseResult': {'backgroundTaskId': 'tk1'},
         'message': {'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': 'stopped', 'content': 'started'}]}},
        call('s1', began + 120, name='TaskStop', task_id='tk1'),
        call('running', began + 180),
        # Asked for in the foreground, moved to the background by the engine at its timeout: its result names a task.
        call('plain', began + 190, command='make'),
        call('moved', began + 200, command='make test', description='Tests'),
        {'type': 'user', 'timestamp': iso(began + 320), 'sessionId': 'E1', 'toolUseResult': {'backgroundTaskId': 'tk2', 'timedOutAfterMs': 120000},
         'message': {'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': 'moved', 'content': 'moved'}]}},
    ], FRESH)
    json.dump({'sessionId': 'E1', 'pid': os.getpid(), 'startedAt': began * 1000}, open(home + '/.claude/sessions/7.json', 'w'))
    past = scan(home, 'ended', '0', P + 'E1.jsonl')
    assert [b['id'] for b in past['bg']] == ['lost', 'stopped', 'running', 'moved'], past['bg']
    assert past['bg'][-1] == {'id': 'moved', 'cmd': 'make test', 'title': 'Tests', 'ts': iso(began + 200)}, past['bg'][-1]
    assert past['done'] == {'stopped': 'killed', 'lost': 'killed'}, past['done']
    assert past['at'] == {'stopped': iso(began + 120), 'lost': iso(began - 300)}, past['at']
    os.remove(home + '/.claude/sessions/7.json')
    # With no process of its own to tell by, only what the journal says ended has.
    assert scan(home, 'ended', '0', P + 'E1.jsonl')['done'] == {'stopped': 'killed'}
    print('scan.py: ok')
