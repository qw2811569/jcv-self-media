"""Print the still-aging cumulative ledger, including failed and overlapping agents."""
import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
SCRATCH = Path(json.loads((BASE / 'config.json').read_text())['scratch'])
spec = importlib.util.spec_from_file_location('rs14_runner', BASE / 'runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


def snapshot():
    used = runner.charged_minutes()
    invocations = [json.loads(p.read_text()) for p in sorted((BASE / 'invocations').glob('*.json'))]
    authors = []
    for role in ['propose-h1', 'propose-h2']:
        for path in (SCRATCH / 'homes' / role / 'sessions').rglob('*.jsonl'):
            rows = [json.loads(x) for x in path.read_text().splitlines()]
            usages = [x['payload']['thread_token_usage'] for x in rows if x['type'] == 'token_usage_record']
            authors.append(dict(role=role, trace_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                                reported_cumulative_usage=usages[-1] if usages else 'unknown',
                                actual_bill_usd='unknown', api_equivalent_usd='unknown'))
    pi = []
    for path in (SCRATCH / 'helpers/pi-sessions').glob('*.jsonl'):
        rows = [json.loads(x) for x in path.read_text().splitlines()]
        messages = [x['message'] for x in rows if x.get('message', {}).get('role') == 'assistant']
        keys = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'totalTokens']
        pi.append(dict(trace_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                       models=sorted({x.get('model', 'unknown') for x in messages}),
                       usage_sum={key: sum(x.get('usage', {}).get(key, 0) for x in messages) for key in keys},
                       local_list_price_estimate_usd=sum(x.get('usage', {}).get('cost', {}).get('total', 0) for x in messages),
                       actual_bill_usd='unknown'))
    return dict(task='RS-14', snapshot_utc=dt.datetime.now(dt.timezone.utc).isoformat(),
                snapshot_scope='Aging snapshot; final review and closeout continue in proof; not a final bill',
                cap_agent_minutes=600, conservative_charged_agent_minutes=used, remaining_agent_minutes=600-used,
                accounting='RS-13 runner carries 204.33 minutes at 09:48:55 UTC plus continuous parent wall clock, all RS-13 helper/review/invocation time; add all RS-14 Claude invocations and helper/review full elapsed. Overlap, idle, failures, inter-task gap and waits charged; no second parent clock added.',
                prior_proof_snapshot=dict(utc='2026-11-13T12:26:10.502066+00:00',used_minutes=412.42758045276),
                external_roles=json.loads((SCRATCH / 'private/externals.json').read_text()),
                claude_invocations=[{k: x[k] for k in ['name', 'elapsed_seconds', 'status', 'usage', 'model_usage', 'api_equivalent_usd', 'actual_bill_usd']} for x in invocations],
                new_claude_known_list_price_equivalent_usd=sum(x['api_equivalent_usd'] for x in invocations),
                codex_authors=authors, pi=pi, controller_tokens='unknown', controller_bill_usd='unknown',
                exact_active_inference_minutes='unknown', actual_total_bill_usd='unknown', human_minutes='unknown',
                human_intervention='Only supplied brief/authorization; no extra answer or repair approval requested',
                token_note='Provider cumulative input/cache counts repeat across turns; not unique context. Local list prices are not actual subscription bills.',
                stopping_reason='Author launcher failure, not budget exhaustion', remaining_budget_authorizes_retry=False)


if __name__ == '__main__':
    print(json.dumps(snapshot(), ensure_ascii=False, indent=2))
