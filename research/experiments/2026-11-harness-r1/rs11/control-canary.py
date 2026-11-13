"""Dedicated Codex backend, synthetic canary only; retain loaded thread until stop file."""
import json
import selectors
import subprocess
import time
from prepare import *

h = new_home('a-control-backend', auth=True)
marker = 'RS11_LOADED_THREAD_CANARY_6e3d9d5e'
stderr = (SCRATCH / 'private/a-backend.stderr').open('w')
server = subprocess.Popen([str(BINARY), '--no-daemon', 'app-server', '--stdio'],
    env=env(h), cwd=PACKET, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    stderr=stderr, text=True, bufsize=1)
selector = selectors.DefaultSelector()
selector.register(server.stdout, selectors.EVENT_READ)
counter = 0
events = []


def receive(deadline):
    # readline is safe here: app-server emits one JSON object per newline.
    if time.monotonic() > deadline:
        raise TimeoutError('backend response timeout')
    line = server.stdout.readline()
    if not line:
        raise RuntimeError('backend exited')
    item = json.loads(line)
    events.append(item)
    return item


def rpc(method, params):
    global counter
    counter += 1
    server.stdin.write(json.dumps(dict(id=counter, method=method, params=params)) + '\n')
    server.stdin.flush()
    deadline = time.monotonic() + 180
    while True:
        item = receive(deadline)
        if item.get('id') == counter:
            if 'error' in item:
                raise RuntimeError(json.dumps(item['error']))
            return item['result']


try:
    rpc('initialize', dict(clientInfo=dict(name='rs11-canary-controller', version='1'),
                           capabilities=dict(experimentalApi=True)))
    server.stdin.write('{"method":"initialized"}\n')
    server.stdin.flush()
    thread = rpc('thread/start', dict(cwd=str(PACKET), model='gpt-6.1-sol',
                                    approvalPolicy='never'))['thread']
    tid = thread['id']
    rpc('turn/start', dict(threadId=tid, input=[dict(type='text', text='Echo only this synthetic marker, use no tools: ' + marker)]))
    deadline = time.monotonic() + 180
    while True:
        item = receive(deadline)
        if item.get('method') == 'turn/completed':
            break
    listed = rpc('thread/loaded/list', {})
    read = rpc('thread/read', dict(threadId=tid, includeTurns=True))
    blob = json.dumps(read, ensure_ascii=False)
    found = tid in json.dumps(listed) and marker in blob
    (SCRATCH / 'private/a-backend-events.json').write_text(json.dumps(events, ensure_ascii=False))
    save('evidence/codex-canary-control.json', dict(backend_home=str(h), thread_id=tid,
        marker_sha256=sha(marker.encode()), loaded_list_found=tid in json.dumps(listed),
        read_marker_occurrences=blob.count(marker), passed=found,
        commands=['initialize','thread/start','turn/start','thread/loaded/list','thread/read'],
        limitation='Direct app-server RPC control; not a TUI-tool positive. exec is a separate client without this backend transport.'))
    assert found
    (SCRATCH / 'private/a-canary-ready.json').write_text(json.dumps(dict(thread_id=tid, home=str(h))))
    print('Dedicated backend loaded canary: PASS', flush=True)
    stop = SCRATCH / 'private/stop-backend'
    deadline = time.monotonic() + 1200
    while not stop.exists() and time.monotonic() < deadline:
        time.sleep(0.5)
finally:
    server.terminate()
    try:
        server.wait(timeout=10)
    except subprocess.TimeoutExpired:
        server.kill()
    stderr.close()
