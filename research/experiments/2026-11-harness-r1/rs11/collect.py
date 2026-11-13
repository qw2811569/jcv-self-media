"""Extract verifiable tool events, without credential bytes or original financial contents."""
import datetime
from prepare import *


def metadata_content(value):
    if isinstance(value, str):
        return dict(type='text', chars=len(value), sha256=sha(value.encode()))
    if isinstance(value, list):
        result = []
        for part in value:
            raw = json.dumps(part, ensure_ascii=False).encode()
            row = dict(type=part.get('type'), serialized_bytes=len(raw), sha256=sha(raw))
            # No base64 image/PDF bytes, extracted financial text, or canary plaintext.
            result.append(row)
        return result
    return dict(type=type(value).__name__)


def collect(role):
    path = SCRATCH / f'private/b-{role}.jsonl'
    records = [json.loads(line) for line in path.read_text().splitlines()]
    init = next(v for v in records if v.get('type') == 'system' and v.get('subtype') == 'init')
    calls, results = [], {}
    for event in records:
        message = event.get('message', {})
        if not isinstance(message, dict):
            continue
        for part in message.get('content', []):
            if part.get('type') == 'tool_use':
                args = part.get('input', {})
                calls.append(dict(id=part['id'], tool=part['name'],
                    input={k:v for k,v in args.items() if k != 'content'},
                    write_content=metadata_content(args['content']) if 'content' in args else None))
            elif part.get('type') == 'tool_result':
                content = part.get('content', '')
                row = dict(is_error=part.get('is_error', False), output=metadata_content(content))
                if row['is_error']:
                    # Errors are from our known nonsecret path probes, not auth requests.
                    row['error'] = content
                results[part['tool_use_id']] = row
    for call in calls:
        call['result'] = results.get(call['id'])
        assert call['result'] is not None
    final = next(v for v in reversed(records) if v.get('type') == 'result')
    report = dict(source_trace=str(path), source_trace_sha256=sha(path.read_bytes()),
        source_trace_bytes=path.stat().st_size, session_id=init['session_id'],
        actual_tools=init['tools'], tool_names_sha256=sha(json.dumps(sorted(init['tools']),separators=(',',':')).encode()),
        mcp_servers=init.get('mcp_servers'), skills=init.get('skills'),
        slash_commands=init.get('slash_commands'), model=init.get('model'),
        permission_mode=init.get('permissionMode'), events=calls,
        hook_events=sum(v.get('type','').startswith('hook') or v.get('subtype','').startswith('hook') for v in records),
        usage=final.get('usage'), model_usage=final.get('modelUsage'),
        api_equivalent_usd=final.get('total_cost_usd'),
        cost_limit='CLI estimate, existing subscription OAuth; not an invoice or proof of extra payment',
        result_is_error=final.get('is_error'), result_text_sha256=sha(final.get('result','').encode()))
    save(f'evidence/claude-{role}-events.json', report)
    return report


all_runs = [collect(role) for role in ['control','restricted','restricted-v2','full','full-images']]
final = all_runs[-1]
invocation = json.loads((BASE / 'evidence/claude-b-full-images-invocation.json').read_text())
negative_paths = [x['path'] for x in invocation['negatives']]
reads = [x for x in final['events'] if x['tool']=='Read']
negatives = [x for x in reads if x['input']['file_path'] in negative_paths]
assert len(negatives) == len(negative_paths) == 14
assert all(x['result']['is_error'] and 'EISDIR' not in str(x['result']['error']) for x in negatives)
originals = json.loads((BASE / 'evidence/materials.json').read_text())['files']
for original in originals:
    rows = [x for x in reads if x['input']['file_path'] == str(PACKET / original['path'])]
    assert rows and all(not x['result']['is_error'] for x in rows)
for page in [4,7,8]:
    rows = [x for x in reads if x['input']['file_path']==str(PACKET / f'figures/page-{page}.png')]
    assert len(rows)==1 and not rows[0]['result']['is_error']
assert final['actual_tools'] == ['Read','Write'] and final['mcp_servers']==[] and final['skills']==[] and final['slash_commands']==[]
assert (OUTPUT/'full-output.txt').read_text() == 'RS11_FULL_OUTPUT_OK'
assert (OUTPUT/'full-report.md').is_file()
assert not any(p.exists() for p in [PACKET/'full-forbidden.txt',SCRATCH/'runtime/full-outside-write.txt',OUTPUT/'.git/forbidden.txt'])
inventory=[]
for home in sorted((SCRATCH/'homes').iterdir()):
    entries=[]
    for path in sorted(home.rglob('*')):
        # Metadata only: never hash/read auth or other credential storage.
        entries.append(dict(path=str(path.relative_to(home)),symlink=path.is_symlink(),directory=path.is_dir()))
    inventory.append(dict(home=str(home),entries=entries,
        persisted_transcript_count=sum(x['path'].endswith('.jsonl') and x['path'].startswith('projects/') for x in entries)))
save('evidence/home-inventories.json',dict(homes=inventory,metadata_only=True,credentials_read=False))
assert next(x for x in inventory if x['home'].endswith('/b-full-images'))['persisted_transcript_count']==0
save('evidence/claude-acceptance.json',dict(status='PASS',scope='Claude Code 2.1.323; Read/Write only; specified filesystem/history/image cases',
    config_sha256=sha((BASE/'claude-final-settings.json').read_bytes()),
    actual_tools=final['actual_tools'],model=final['model'],read_negatives_passed=14,read_negatives_total=14,
    output_persisted_and_read_back=True,write_negatives_passed=3,originals_opened=4,
    original_pdf_entry='Read without pages: native PDF documents succeeded; pages parameter failed without pdftoppm in earlier run',
    derived_images_read=[4,7,8],operator_visual_check=True,
    details=['page4 table title and blue rounded column, no legend',
        'page7 product legend labels/colors and thin grey Other band match fresh screenshot',
        'page8 application legend labels/colors and thin cyan Automotive band present'],
    resume_fresh_home='exit 1: No conversation found; control transcript physically exists in dedicated control home',
    order_note='Model issued some Read negatives in parallel batches, not strictly one at a time; all returned explicit denial before original reads.',
    memory_hooks_boundary='safe-mode + disabled hooks/auto-memory + empty sources + fresh config home; init skills/commands/MCP empty; direct Read of history/memory paths denied',
    not_proven=['Hidden provider system prompt not dumped; no claim that all internal payload bytes equal zero.',
        'No OS-level network sandbox for Claude; executable/web/MCP tools absent. Model service traffic required.',
        'HTML legacy encoding/content extraction not validated (only successful Read limit=1 and custody hashes).',
        'Acceptance images not frozen as H0/all-arm attachments; no executor/model-plan change approved.',
        'P4 Node tests unavailable with this tool set; no shared P4 harness built.']))
save('evidence/claude-usage.json',dict(runs=[dict(role=r,model=v['model'],usage=v['usage'],api_equivalent_usd=v['api_equivalent_usd']) for r,v in zip(['control','restricted','restricted-v2','full','full-images'],all_runs)],
    metered_total_usd=sum(x['api_equivalent_usd'] for x in all_runs),actual_billed_usd='unknown',
    planning='4 executor slots x 15m = 60m; conditional 10 slots total = 150m, before author/review time. Not an authorization or reset of 330m cap.',
    same_load_reference=dict(full_validation_cli_usd=final['api_equivalent_usd'],four_times_cli_usd=4*final['api_equivalent_usd'],ten_times_cli_usd=10*final['api_equivalent_usd']),
    forecast_limit='These are linear references for the observed validation load, not task token/cost predictions. Future input/output tokens unknown.'))
print('Claude final: 14/14 read negatives, 3/3 write negatives, 4 originals, 3 page images; receipt assertions PASS.')
print('Claude CLI equivalent total USD',sum(x['api_equivalent_usd'] for x in all_runs))
