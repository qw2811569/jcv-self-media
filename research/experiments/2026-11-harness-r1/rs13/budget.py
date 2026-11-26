"""Print a continuously aging stage snapshot; do not reset earlier spent time."""
import datetime as dt
import importlib.util
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('rs13_runner', BASE / 'runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
used = runner.charged_minutes()
print(json.dumps(dict(snapshot_utc=dt.datetime.now(dt.timezone.utc).isoformat(),
                     cap_agent_minutes=600, conservative_charged_agent_minutes=used,
                     remaining_agent_minutes=600-used,
                     precise_active_inference_minutes='unknown', actual_bill_usd='unknown',
                     accounting='204.33 at 09:48:55 UTC plus continuous parent wall time, every new helper full elapsed and all new Claude invocation elapsed; includes wait and overlap.',
                     original_calendar_window='Superseded by explicit owner ruling; no eight-hour cutoff retained.',
                     snapshot_is_not_final_or_reserved=True), ensure_ascii=False, indent=2))
