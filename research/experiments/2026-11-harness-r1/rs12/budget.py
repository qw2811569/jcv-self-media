"""Print an auditable conservative stage-time snapshot, without reading secrets."""
import datetime as dt
import importlib.util
import json
from pathlib import Path
import time

BASE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('rs12_runner', BASE / 'runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
now = time.time()
external = runner.SCRATCH / 'private/external-costs.json'
active = runner.SCRATCH / 'private/external-active.json'
records = json.loads(external.read_text()) if external.exists() else []
pending = json.loads(active.read_text()) if active.exists() else []
invocations = [json.loads(p.read_text()) for p in sorted((BASE / 'invocations').glob('*.json'))]
snapshot = dict(
    snapshot_utc=dt.datetime.fromtimestamp(now, dt.timezone.utc).isoformat(),
    stage_start_utc=dt.datetime.fromtimestamp(runner.START, dt.timezone.utc).isoformat(),
    cap_agent_minutes=300,
    parent_full_elapsed_minutes=(now-runner.START)/60,
    completed_external_roles=records,
    active_roles=[dict(**row, elapsed_seconds=now-row['start_epoch']) for row in pending],
    invocations=[{k: row.get(k, 'unknown') for k in
                 ['name', 'status', 'elapsed_seconds', 'usage', 'model_usage',
                  'api_equivalent_usd', 'actual_bill_usd', 'trace_path', 'trace_sha256']}
                 for row in invocations],
    conservative_charged_agent_minutes=runner.charged_minutes(),
    precise_active_inference_minutes='unknown',
    actual_bill_usd='unknown',
    accounting='Parent full wall time plus each child full wall time; overlap/wait/failure not deducted. Upper bound on active agent time, not exact inference time.',
    prior_exam_construction='Excluded only by explicit owner RS-12 ruling; previous receipts unchanged.',
)
print(json.dumps(snapshot, ensure_ascii=False, indent=2))
