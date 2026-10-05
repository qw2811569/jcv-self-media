#!/usr/bin/env python3
"""EP62 live witness, scratch only. No fabricated future quotes or production write."""
import argparse
from datetime import date, datetime, time
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
from zoneinfo import ZoneInfo
import q1_rule_trial

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--scratch', type=Path, required=True)
    p.add_argument('--authorized-env', type=Path, help='explicit authorized workspace .env for an independent worktree; reads FINMIND_TOKEN only')
    p.add_argument('--replay-from', type=Path, help='Friday holiday replay of a verified Thursday witness; never collect new revenue')
    args = p.parse_args()
    target = date(2026, 10, 8)
    now = datetime.now(ZoneInfo('Asia/Taipei'))
    root = args.scratch.resolve()
    source = Path(__file__).resolve().parents[1]
    formal = source.parent  # the self-media checkout this tool lives in
    if root == formal or formal in root.parents or source == root or root in source.parents:
        raise ValueError('scratch must be an independent review directory outside production/source')
    if root.exists(): raise ValueError('scratch already exists; never overwrite an earlier witness')
    replay_day = date(2026, 10, 9)
    in_window = (now.date() == target or (now.date() == replay_day and args.replay_from is not None)) and time(15) <= now.time() < time(23)
    if not in_window:
        print(json.dumps({'status':'NOT_RUN_OUTSIDE_SELECTION_POSTCLOSE',
            'target':target.strftime('%Y-%m-%d(%a)'), 'selection_slot':replay_day.strftime('%Y-%m-%d(%a)'),
            'finmind_calls':0}, ensure_ascii=False))
        return 2
    replay = None
    if args.replay_from is not None:
        previous = args.replay_from.resolve()
        if previous == root: raise ValueError('replay source and scratch must differ')
        receipt = json.loads((previous / 'witness-receipt.json').read_text())
        scan_file = previous / 'ep62/biaotai-scan.json'
        if receipt.get('status') != 'LIVE_SCANNER_TRIAL_FIRST_PASS_NOT_FORMAL_RELEASE' or receipt.get('scan_sha256') != hashlib.sha256(scan_file.read_bytes()).hexdigest():
            raise ValueError('replay source is not the exact Thursday live witness')
        replay = q1_rule_trial.verify_scan(json.loads(scan_file.read_text()), previous)
        if replay['selection_date'] != target.isoformat(): raise ValueError('replay selection day mismatch')
    # Quota probe precedes live dataset requests; outside the window no token is read.
    if args.authorized_env is not None:
        if args.authorized_env.name != '.env': raise ValueError('authorized credential file must be the workspace .env')
        token_reader = q1_rule_trial.token_from_authorized_env
        q1_rule_trial.token_from_authorized_env = lambda: token_reader(args.authorized_env)
    fetcher = q1_rule_trial.RevenueFetcher(root / 'cache')
    quota = fetcher.user_info()
    # Use the existing independently verified dual-market closure authority.
    check = subprocess.run(['node','--input-type=module','-e',
        "import {confirmedDualMarketClosure as c} from './lib/market-closure.mjs';console.log(JSON.stringify(c('2026-10-09')))"] ,
        cwd=source / 'tools', capture_output=True, text=True, check=True)
    if json.loads(check.stdout).get('last_complete_session') != target.isoformat():
        raise ValueError('dual-market closure authority does not match target')
    root.mkdir(parents=True)
    shutil.copytree(source / 'tools', root / 'tools', ignore=shutil.ignore_patterns('__pycache__'))
    shutil.copytree(source / 'data', root / 'data')
    registry = json.loads((source / 'episode-registry.json').read_text())
    # Planned entry is scratch-only; this does not register a production episode.
    registry['episodes']['ep62'] = {**registry['episodes']['ep60'],
        'episode':62, 'air_date':'2026-10-09', 'status':'in_production'}
    registry['active_episode'] = 'ep62'
    (root / 'episode-registry.json').write_text(json.dumps(registry,ensure_ascii=False,indent=2)+'\n')
    for file in source.glob('ep*/*.json'):
        if file.name in ['published-calls.json','frozen-calls.json','forecast-contracts.json','verdicts.computed.json','published-biaotai.json']:
            dest=root/file.relative_to(source);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(file,dest)
    ep=root/'ep62';ep.mkdir(exist_ok=True)
    if replay is not None:
        shutil.copytree(args.replay_from / 'cache', root / 'cache')
        shutil.copytree(args.replay_from / 'ep62/q1-revenue', ep / 'q1-revenue')
    # Scanner performs official cache/revenue collection; its own pre-dataset
    # quota check is reused. Two quota probes were already made in this task;
    # reserve those plus this probe, leaving 997 dataset calls (task total 1000).
    sys.path.insert(0,str(root/'tools'))
    import importlib.util
    spec=importlib.util.spec_from_file_location('q1_witness_scanner',root/'tools/scan_biaotai.py')
    scanner=importlib.util.module_from_spec(spec);spec.loader.exec_module(scanner)
    scanner.q1_rule_trial.RevenueFetcher.user_info=lambda instance: setattr(instance,'quota',quota) or quota
    original=scanner.q1_rule_trial.RevenueFetcher.request
    def bounded(instance,url,finmind=False):
        if finmind and instance.calls>=997: raise q1_rule_trial.TrialAbort('combined FinMind 1000-call cap')
        return original(instance,url,finmind=finmind)
    scanner.q1_rule_trial.RevenueFetcher.request=bounded
    sys.argv=['scan_biaotai.py','--episode','ep62','--week-start','2026-10-05',
        '--week-end','2026-10-09','--price-start','2026-10-02',
        '--verified-closure-last-session','2026-10-08','--output-dir',str(ep),
        '--cache-dir',str(root/'cache'),'--no-history-write','--no-policy-ledger-write']
    if replay is not None:
        sys.argv += ['--q1-revenue-snapshot', str(root / replay['snapshot_ref']['path']),
                     '--q1-revenue-snapshot-sha256', replay['snapshot_ref']['sha256']]
    status=scanner.main()
    if status: return status
    scan=json.loads((ep/'biaotai-scan.json').read_text())
    scanner.q1_rule_trial.verify_scan(scan,root)
    lane=scan['q1_rule_trial']
    receipt={'status':'LIVE_SCANNER_TRIAL_FIRST_PASS_NOT_FORMAL_RELEASE',
        'selection_date':target.strftime('%Y-%m-%d(%a)'),
        'scan_sha256':hashlib.sha256((ep/'biaotai-scan.json').read_bytes()).hexdigest(),
        'codes':[r['stock_id'] for r in lane['ranking']],
        'revenue_mode':'PINNED_THURSDAY_REPLAY' if replay is not None else 'SELECTION_DAY_COLLECTION',
        'eligible_base_count':lane['eligible_base_count'], 'revenue_coverage_pct':lane['revenue_coverage']['coverage_pct'],
        'finmind_calls':1+lane['snapshot']['finmind_calls'], 'quota':quota,
        'requires':'official/second-source plus same-day news cross-check and Claude review before publication'}
    (root/'witness-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps(receipt,ensure_ascii=False))
    return 0

if __name__ == '__main__':
    try: sys.exit(main())
    except (ValueError,OSError,subprocess.SubprocessError,q1_rule_trial.TrialAbort) as exc:
        print(f'BLOCK: {type(exc).__name__}: {exc}',file=sys.stderr);sys.exit(2)
