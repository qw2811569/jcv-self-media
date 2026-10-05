"""EP62 prospective QUIET&R3&C1 lane. Immutable raw snapshots; offline replay."""
from __future__ import annotations
import csv
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
import hashlib
import io
import json
import os
from pathlib import Path
import re
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

TAIPEI = ZoneInfo('Asia/Taipei')
POLICY_PATH = Path(__file__).resolve().parents[1] / 'data/strategy-evaluation/q1-rule-trial-policy-v1.json'
PROFILE_ID = 'quadrants-v2.q1-rule-trial@1'
SCHEMA = 'q1-rule-trial-snapshot-v1'
POLICY_SHA = '7a62c3f46ec2ab60e80664f918439c3a038ef1e0d2244ff74186333ca7b44efc'

class TrialAbort(ValueError):
    pass

def sha_bytes(raw):
    return hashlib.sha256(raw).hexdigest()

def month_shift(month, n):
    year, m = map(int, month.split('-'))
    shifted = year * 12 + m - 1 + n
    return f'{shifted // 12:04d}-{shifted % 12 + 1:02d}'

def latest_available_month(selection_date):
    current = selection_date.strftime('%Y-%m')
    return month_shift(current, -1 if selection_date.day >= 14 else -2)

def active(episode, selection_slot):
    return int(episode) >= 62 and selection_slot >= date(2026, 10, 9)

def load_policy(path=POLICY_PATH):
    raw = path.read_bytes()
    if sha_bytes(raw) != POLICY_SHA: raise TrialAbort('q1 trial approved policy bytes changed; new version requires review')
    policy = json.loads(raw)
    if (policy.get('policy_version') != 'q1-rule-trial@1'
        or policy.get('profile_id') != PROFILE_ID
        or policy.get('capacity') != 2
        or policy.get('conditions') != {
            'quiet_abs_total_return_pct_lte': 3, 'revenue_yoy_gte': 0.2,
            'acc_gt': 0, 'acc_prior_months': 3, 'revenue_positive_required': True,
            'month_available_next_month_day': 14, 'foreign_weekly_net_gt': 0,
            'trust_weekly_net_gt': 0, 'foreign_excludes_dealers': True}):
        raise TrialAbort('q1 trial policy 不得調整 preregistered thresholds')
    # The owner rulings and the preregistration the policy cites live in the
    # repo next to it, so every machine that runs the trial can check them.
    evaluation_dir = path.resolve().parent
    for key in ('owner_rulings', 'preregistration'):
        ref = policy.get(key) or {}
        target = (evaluation_dir.parents[1] / str(ref.get('path') or '')).resolve()
        if (target.parent != evaluation_dir or not target.is_file()
                or sha_bytes(target.read_bytes()) != ref.get('sha256')):
            raise TrialAbort(f'q1 trial policy {key} 出處缺件或 bytes 不符')
    return policy, sha_bytes(raw)

def finite(value):
    try:
        if isinstance(value, bool): return None
        d = Decimal(str(value))
        return d if d.is_finite() else None
    except (InvalidOperation, TypeError, ValueError):
        return None

def eligible_base(row):
    required = {'stock_id', 'market', 'industry_code', 'metrics', 'price', 'gates'}
    if not required.issubset(row) or not {'foreign_lots', 'trust_lots', 'adjusted_return_pct', 'avg_daily_turnover_ntd'}.issubset(row['metrics']) or not {'end_close', 'corporate_action_verified'}.issubset(row['price']) or not {'liquidity_at_least_50m', 'close_at_least_5'}.issubset(row['gates']):
        raise TrialAbort('q1 trial eligible universe evidence schema incomplete')
    code = str(row.get('stock_id', ''))
    m, p = row.get('metrics', {}), row.get('price', {})
    amount, close, ret = map(finite, [m.get('q1_trial_avg_daily_turnover_ntd', m.get('avg_daily_turnover_ntd')), p.get('end_close'), m.get('adjusted_return_pct')])
    foreign, trust = map(finite, [m.get('foreign_lots'), m.get('trust_lots')])
    return (bool(re.fullmatch(r'[1-9]\d{3}', code)) and not code.startswith('91')
            and row.get('market') in ['上市', '上櫃']
            and str(row.get('industry_code', '')).strip() not in ['91', 'unknown', '']
            and amount is not None and amount >= 50_000_000 and row.get('gates', {}).get('liquidity_at_least_50m') is True
            and close is not None and close >= 5 and row.get('gates', {}).get('close_at_least_5') is True
            and ret is not None and abs(ret) <= 3
            and foreign is not None and foreign > 0 and trust is not None and trust > 0
            and p.get('corporate_action_verified') is True)

def select(evidence, revenues, selection_date):
    month = latest_available_month(selection_date)
    audit, qualified = [], []
    for row in evidence:
        if not eligible_base(row): continue
        code = str(row['stock_id'])
        values, ratios, problems = [], [], []
        for offset in range(4):
            key = month_shift(month, -offset)
            old = month_shift(key, -12)
            value = revenues.get(code, {}).get(key)
            prior = revenues.get(code, {}).get(old)
            current, previous = finite(value), finite(prior)
            yoy = current / previous - 1 if current is not None and previous is not None and current > 0 and previous > 0 else None
            values.append({'month': key, 'revenue_ntd': value, 'prior_year_month': old, 'prior_year_revenue_ntd': prior,
                           'yoy': float(yoy) if yoy is not None else None})
            ratios.append(yoy)
            if yoy is None: problems.append(f'{key}: revenue_missing_or_nonpositive')
        acc = ratios[0] - sum(ratios[1:]) / 3 if all(v is not None for v in ratios) else None
        passed = acc is not None and ratios[0] >= Decimal('0.2') and acc > 0
        proof = {'stock_id': code, 'latest_month': month, 'months': values,
                 'yoy': float(ratios[0]) if ratios[0] is not None else None,
                 'acc': float(acc) if acc is not None else None, 'passed': passed, 'problems': problems}
        audit.append(proof)
        if passed:
            qualified.append((ratios[0], finite(row['metrics'].get('q1_trial_avg_daily_turnover_ntd', row['metrics']['avg_daily_turnover_ntd'])), code,
                              {**row, 'q1_rule_evidence': proof}))
    qualified.sort(key=lambda item: (-item[0], -item[1], item[2]))
    return [item[3] for item in qualified[:2]], audit

def revenue_coverage(evidence, revenues, selection_date, official_tables=None, snapshot=None):
    month = latest_available_month(selection_date)
    months = [month_shift(month, -i) for i in range(4)]
    months += [month_shift(m, -12) for m in months]
    eligible = [row for row in evidence if eligible_base(row)]
    codes = [str(row['stock_id']) for row in eligible]
    if len(set(codes)) != len(codes): raise TrialAbort('q1 trial eligible universe duplicate stock')
    official_tables = official_tables or {}
    finmind_checked = {ref['stock_id'] for ref in (snapshot or {}).get('sources', []) if ref['format'] == 'finmind_json'}
    # The market of each eligible stock must agree with the table that lists it,
    # which still catches a whole-table sii/otc swap; stocks outside the
    # eligible base cannot stop ②③④ over a market label they never use.
    for row in eligible:
        expected_market = {'上市': 'sii', '上櫃': 'otc'}.get(row.get('market'))
        for tables in official_tables.values():
            for market, table in tables.items():
                if str(row['stock_id']) in table and market != expected_market:
                    raise TrialAbort('MOPS evidence market/table mismatch')
    cells = []
    for code in codes:
        for m in months:
            tables = official_tables.get(m, {})
            complete = set(tables) == {'sii', 'otc'}
            absent = complete and code in finmind_checked and all(code not in table for table in tables.values())
            status = ('OBSERVED' if finite(revenues.get(code, {}).get(m)) is not None
                      else 'ABSENT_FROM_COMPLETE_OFFICIAL_TABLES' if absent else 'MISSING')
            source = ('official' if any(code in table for table in tables.values()) else 'finmind') if status == 'OBSERVED' else None
            cells.append({'stock_id': code, 'month': m, 'status': status, 'source': source,
                          'finmind_checked': code in finmind_checked})
    observed = sum(cell['status'] == 'OBSERVED' for cell in cells)
    absent = sum(cell['status'] == 'ABSENT_FROM_COMPLETE_OFFICIAL_TABLES' for cell in cells)
    covered = observed + absent
    proof = {'eligible_base_count': len(codes), 'eligible_stock_ids': codes,
             'required_cell_count': len(cells), 'observed_cell_count': observed,
             'official_absent_cell_count': absent, 'covered_cell_count': covered,
             'coverage_pct': covered / len(cells) * 100 if cells else 100.0,
             'complete': covered == len(cells), 'cells': cells,
             'absence_scope': 'not_listed_in_complete_tables_observed_by_selection_cutoff_not_original_filing_history'}
    if not proof['complete']: raise TrialAbort('q1 trial revenue coverage incomplete; missing is not NO_MATCH')
    return proof

def raw_ref(raw_dir, raw, source, observed_at, **extra):
    digest = sha_bytes(raw)
    raw_dir.mkdir(parents=True, exist_ok=True)
    target = raw_dir / f'{digest}.json'
    if target.exists() and target.read_bytes() != raw: raise TrialAbort('CAS bytes collision')
    if not target.exists(): target.write_bytes(raw)
    return {'sha256': digest, 'path': f'raw/{digest}.json', 'source': source, 'observed_at': observed_at, **extra}

def official_source(month, market):
    if market not in {'sii', 'otc'} or not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])', month):
        raise TrialAbort('MOPS month/market identity missing or invalid')
    return f'https://mopsov.twse.com.tw/nas/t21/{market}/t21sc03_{int(month[:4])-1911}_{int(month[5:])}.csv'

def parse_official(raw, month, market=None):
    text = raw.decode('utf-8-sig')
    rows = list(csv.DictReader(io.StringIO(text)))
    revenue_field = '營業收入-當月營收' if rows and '營業收入-當月營收' in rows[0] else '當月營收'
    if not rows or '資料年月' not in rows[0] or '公司代號' not in rows[0] or revenue_field not in rows[0]:
        raise TrialAbort('MOPS historical CSV unavailable or schema changed')
    result = {}
    expected = f'{int(month[:4]) - 1911}/{int(month[5:])}'
    for row in rows:
        report = row.get('資料年月', '').strip()
        if report not in [expected, expected.replace('/', ''), f'{int(month[:4])-1911}{int(month[5:]):02d}']:
            raise TrialAbort('MOPS revenue month mismatch')
        code = row['公司代號'].strip().strip('"')
        amount = finite(row[revenue_field].replace(',', ''))
        # Reject a malformed row instead of misclassifying its code as absent.
        if not code or code in result or amount is None:
            raise TrialAbort('MOPS invalid or duplicate revenue row; table is not complete')
        result[code] = float(amount * 1000)  # official CSV: 千元
    if not result: raise TrialAbort('MOPS empty revenue response')
    if market is not None and len(result) < load_policy()[0]['revenue_snapshot']['official_min_rows'][market]:
        raise TrialAbort('MOPS truncated revenue table; minimum rows not met')
    return result

def parse_finmind(raw):
    body = json.loads(raw)
    if body.get('status') != 200 or not isinstance(body.get('data'), list):
        raise TrialAbort('FinMind revenue response failed')
    result = {}
    for row in body['data']:
        code = str(row['stock_id'])
        month = f"{int(row['revenue_year']):04d}-{int(row['revenue_month']):02d}"
        key = (code, month)
        amount = finite(row.get('revenue'))
        if key in result and result[key] != (float(amount) if amount is not None else None):
            raise TrialAbort('FinMind ambiguous revenue versions')
        if amount is not None: result[key] = float(amount)
    return result

def token_from_authorized_env(env_path=None):
    # Production runs on the Mac, so no machine-specific home path: the
    # environment first, else the workspace-root .env (the repo root the scanner
    # also uses for its cache). Only this named credential is read; never printed.
    token = os.environ.get('FINMIND_TOKEN', '').strip()
    if token:
        return token
    try:
        with (Path(env_path) if env_path is not None else Path(__file__).resolve().parents[4] / '.env').open() as handle:
            for line in handle:
                if line.partition('=')[0].strip() == 'FINMIND_TOKEN':
                    value = line.partition('=')[2].strip().strip('"\'')
                    if value:
                        return value
    except OSError:
        pass
    raise TrialAbort('FINMIND_TOKEN missing: set it in the environment or the workspace .env')

class RevenueFetcher:
    def __init__(self, cache_dir, env_path=None):
        self.cache_dir = Path(cache_dir)
        self.env_path = env_path
        self.calls = 0
        self.quota = None
    def request(self, url, finmind=False):
        if finmind:
            if self.calls >= 1000: raise TrialAbort('FinMind 1000-call cap')
            self.calls += 1
        headers = {'User-Agent': 'Mozilla/5.0'}
        if finmind: headers['Authorization'] = 'Bearer ' + token_from_authorized_env(self.env_path)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=25) as response:
                return response.read()
        except Exception as exc:
            # Do not expose URLs, headers or exception strings containing credentials.
            raise TrialAbort(f'revenue transport failed: {type(exc).__name__}') from None
    def user_info(self):
        raw = self.request('https://api.web.finmindtrade.com/v2/user_info', finmind=True)
        body = json.loads(raw)
        # Only explicitly public quota fields; never persist the response itself.
        if body.get('status', 200) != 200: raise TrialAbort('FinMind user_info refused')
        self.quota = {k: body[k] for k in ['user_count', 'api_request_limit', 'api_request_used', 'level'] if k in body}
        return self.quota
    def snapshot(self, codes, selection_date, selection_slot=None):
        now = datetime.now(TAIPEI)
        start = datetime.combine(selection_date, time(13, 30), TAIPEI)
        cutoff = snapshot_cutoff(selection_date, selection_slot)
        if not start <= now <= cutoff:
            raise TrialAbort('prospective snapshot requires selection day post-close before 23:00; use pinned replay')
        if self.quota is None: self.user_info()
        observed = now.isoformat()
        latest = latest_available_month(selection_date)
        months = [month_shift(latest, -i) for i in range(4)]
        months += [month_shift(m, -12) for m in months]
        refs, failures, available, complete_tables = [], [], set(), set()
        for month in months:
            for market in ['sii', 'otc']:
                url = official_source(month, market)
                try:
                    raw = self.request(url)
                    parsed = parse_official(raw, month, market)
                    refs.append(raw_ref(self.cache_dir / 'raw', raw, url, datetime.now(TAIPEI).isoformat(), format='mops_csv', month=month, market=market))
                    available.update((code, month) for code in parsed)
                    complete_tables.add((month, market))
                except TrialAbort as exc:
                    failures.append({'source': url, 'reason': str(exc)})
        missing = [code for code in codes if any((code, m) not in available for m in months)]
        for code in missing:
            params = {'dataset': 'TaiwanStockMonthRevenue', 'data_id': code,
                      'start_date': min(months) + '-01',
                      'end_date': selection_date.isoformat()}
            url = 'https://api.finmindtrade.com/api/v4/data?' + urllib.parse.urlencode(params)
            try:
                raw = self.request(url, finmind=True)
                parsed = parse_finmind(raw)
                if any(stock != code for stock, _ in parsed): raise TrialAbort('FinMind stock_id mismatch')
                refs.append(raw_ref(self.cache_dir / 'raw', raw, url, datetime.now(TAIPEI).isoformat(), format='finmind_json', stock_id=code))
            except TrialAbort as exc:
                failures.append({'source': url, 'reason': str(exc)})
        observed = datetime.now(TAIPEI).isoformat()
        if datetime.fromisoformat(observed) > cutoff: raise TrialAbort('revenue collection completed after selection cutoff; no issue')
        snapshot = {'schema_version': SCHEMA, 'selection_date': selection_date.isoformat(),
                    'selection_slot': (selection_slot or selection_date).isoformat(), 'observed_at': observed,
                    'latest_month': latest, 'sources': refs, 'official_failures': failures,
                    'finmind_calls': self.calls, 'quota': self.quota, 'vintage': 'observed_raw_snapshot_not_original_announcement_timestamp'}
        payload = (json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n').encode()
        digest = sha_bytes(payload)
        file = self.cache_dir / f'q1-revenue-{digest}.json'
        file.write_bytes(payload)
        return file, digest

def snapshot_cutoff(selection_date, selection_slot=None):
    # The slot binds identity, not the information cutoff. A holiday Friday
    # replays Thursday bytes; it cannot collect Thursday revenue revisions.
    slot = selection_slot or selection_date
    if not selection_date <= slot <= selection_date + timedelta(days=3):
        raise TrialAbort('q1 trial selection slot must follow its last session within the same week')
    return datetime.combine(selection_date, time(23), TAIPEI)

def load_snapshot(file, expected_sha, selection_date, selection_slot=None):
    file = Path(file)
    raw = file.read_bytes()
    if sha_bytes(raw) != expected_sha: raise TrialAbort('revenue snapshot SHA drift')
    snap = json.loads(raw)
    if snap.get('schema_version') != SCHEMA or snap.get('selection_date') != selection_date.isoformat():
        raise TrialAbort('revenue snapshot selection date/schema mismatch')
    if snap.get('selection_slot', snap['selection_date']) != (selection_slot or selection_date).isoformat():
        raise TrialAbort('revenue snapshot selection slot mismatch')
    if snap.get('latest_month') != latest_available_month(selection_date): raise TrialAbort('revenue latest month mismatch')
    lower = datetime.combine(selection_date, time(13, 30), TAIPEI)
    cutoff = snapshot_cutoff(selection_date, selection_slot)
    observed = datetime.fromisoformat(snap['observed_at'])
    if observed.tzinfo is None or not lower <= observed <= cutoff: raise TrialAbort('revenue snapshot vintage outside selection cutoff')
    result, hashes = {}, {f'q1_revenue_snapshot:{file.name}': expected_sha}
    official_tables = {}
    for ref in sorted(snap['sources'], key=lambda ref: ref['format'] != 'mops_csv'):
        target = (file.parent / ref['path']).resolve()
        if target.parent != (file.parent / 'raw').resolve() or target.name != f"{ref['sha256']}.json":
            raise TrialAbort('revenue raw ref outside CAS')
        raw = target.read_bytes()
        if sha_bytes(raw) != ref['sha256']: raise TrialAbort('revenue raw SHA drift')
        stamp = datetime.fromisoformat(ref['observed_at'])
        if stamp.tzinfo is None or not lower <= stamp <= observed: raise TrialAbort('revenue raw vintage mismatch')
        hashes[f"q1_revenue_raw:{ref['sha256']}"] = ref['sha256']
        if ref['format'] == 'mops_csv':
            month, market = ref['month'], ref.get('market')
            expected_source = official_source(month, market)
            if ref.get('source') != expected_source:
                raise TrialAbort('MOPS source/month/market identity mismatch')
            tables = official_tables.setdefault(month, {})
            if market in tables: raise TrialAbort('MOPS duplicate month/market table')
            tables[market] = parse_official(raw, month, market)
            if set(tables.get('sii', {})) & set(tables.get('otc', {})):
                raise TrialAbort('MOPS overlapping sii/otc stock codes')
            for code, value in tables[market].items():
                if month in result.get(code, {}) and result[code][month] != value:
                    raise TrialAbort('MOPS conflicting cross-market revenue rows')
                result.setdefault(code, {})[month] = value
        elif ref['format'] == 'finmind_json':
            body = json.loads(raw)
            for row in body.get('data', []):
                created = str(row.get('create_time') or '')
                if created and date.fromisoformat(created[:10]) > selection_date: raise TrialAbort('FinMind revenue create_time after cutoff')
            for (code, month), value in parse_finmind(raw).items():
                if code != ref['stock_id']: raise TrialAbort('FinMind raw stock_id mismatch')
                # Official rows take priority over vendor backfill.
                result.setdefault(code, {}).setdefault(month, value)
        else: raise TrialAbort('unknown revenue raw format')
    return result, snap, hashes, official_tables

def build_lane(evidence, episode, selection_date, cache_dir, snapshot_path=None, snapshot_sha=None, selection_slot=None, env_path=None):
    policy, policy_sha = load_policy()
    week = (selection_date - date(2026, 10, 5)).days // 7 + 1
    if not 1 <= week <= policy['trial_weeks']: raise TrialAbort('q1 trial 26-week window expired; explicit policy review required')
    if not (snapshot_path is None) == (snapshot_sha is None): raise TrialAbort('snapshot path/SHA must be paired')
    if snapshot_path is None:
        snapshot_path, snapshot_sha = RevenueFetcher(cache_dir, env_path).snapshot([str(r['stock_id']) for r in evidence if eligible_base(r)], selection_date, selection_slot)
    revenues, snapshot, hashes, official_tables = load_snapshot(snapshot_path, snapshot_sha, selection_date, selection_slot)
    coverage = revenue_coverage(evidence, revenues, selection_date, official_tables, snapshot)
    ranking, audit = select(evidence, revenues, selection_date)
    policy_ref = {'path': 'data/strategy-evaluation/q1-rule-trial-policy-v1.json', 'sha256': policy_sha, 'version': policy['policy_version']}
    hashes['q1_trial_policy:' + policy_ref['path']] = policy_sha
    hashes['producer:q1_rule_trial.py'] = sha_bytes(Path(__file__).read_bytes())
    lane = {'contract_version': 'q1-rule-trial-lane-v1', 'episode': int(episode), 'selection_date': selection_date.isoformat(),
            'selection_date_label': selection_date.strftime('%Y-%m-%d(%a)'), 'trial_week': week, 'report_due': week in policy['report_weeks'], 'policy_ref': policy_ref, 'profile_id': PROFILE_ID,
            'snapshot_ref': {'path': str(Path(snapshot_path).resolve()), 'sha256': snapshot_sha},
            'snapshot': snapshot, 'input_hashes': hashes, 'ranking': ranking, 'revenue_audit': audit, 'eligible_base_count': coverage['eligible_base_count'], 'revenue_coverage': coverage}
    return lane, hashes

def pin_for_episode(lane, episode_dir):
    import shutil
    source = Path(lane['snapshot_ref']['path'])
    dest = Path(episode_dir) / 'q1-revenue'
    dest.mkdir(parents=True, exist_ok=True)
    (dest / 'raw').mkdir(exist_ok=True)
    for ref in lane['snapshot']['sources']:
        original = source.parent / ref['path']
        target = dest / ref['path']
        if original.resolve() != target.resolve(): shutil.copyfile(original, target)
    if source.resolve() != (dest / source.name).resolve(): shutil.copyfile(source, dest / source.name)
    lane['snapshot_ref']['path'] = f'{Path(episode_dir).name}/q1-revenue/{source.name}'
    pointer = dest / 'snapshot-ref.json'
    if pointer.exists() and json.loads(pointer.read_text()) != lane['snapshot_ref']:
        raise TrialAbort('existing episode revenue pin differs; use a fresh review root instead of silently switching vintage')
    if not pointer.exists(): pointer.write_text(json.dumps(lane['snapshot_ref'], indent=2) + '\n')

def verify_scan(scan, podcast_dir):
    lane = scan['q1_rule_trial']
    if lane['episode'] != scan['metadata']['episode']: raise TrialAbort('q1 trial episode mismatch')
    end = date.fromisoformat(scan['metadata']['market_as_of_date'])
    slot = date.fromisoformat(scan['metadata']['selection_slot_date'])
    if not active(lane['episode'], slot) or end > slot or slot - end > timedelta(days=3): raise TrialAbort('q1 trial effective date mismatch')
    if lane['selection_date'] != end.isoformat(): raise TrialAbort('q1 trial selection date mismatch')
    root = Path(podcast_dir).resolve()
    ref = lane['snapshot_ref']
    source = (root / ref['path']).resolve()
    if source.parent != root / f"ep{lane['episode']}" / 'q1-revenue': raise TrialAbort('q1 trial snapshot path must be in same episode')
    revenues, snapshot, hashes, official_tables = load_snapshot(source, ref['sha256'], end, slot)
    policy, digest = load_policy(root / 'data/strategy-evaluation/q1-rule-trial-policy-v1.json')
    week = (end - date(2026, 10, 5)).days // 7 + 1
    if not 1 <= week <= 26 or lane.get('trial_week') != week or lane.get('report_due') != (week in [4,13,26]): raise TrialAbort('trial week/report schedule mismatch')
    hashes['q1_trial_policy:data/strategy-evaluation/q1-rule-trial-policy-v1.json'] = digest
    hashes['producer:q1_rule_trial.py'] = sha_bytes(Path(__file__).read_bytes())
    coverage = revenue_coverage(scan['evidence'], revenues, end, official_tables, snapshot)
    if lane.get('eligible_base_count') != coverage['eligible_base_count'] or lane.get('revenue_coverage') != coverage:
        raise TrialAbort('q1 trial revenue coverage witness mismatch')
    ranking, audit = select(scan['evidence'], revenues, end)
    expected_ref = {'path': 'data/strategy-evaluation/q1-rule-trial-policy-v1.json', 'sha256': digest, 'version': policy['policy_version']}
    if lane['contract_version'] != 'q1-rule-trial-lane-v1' or lane['profile_id'] != PROFILE_ID or lane['policy_ref'] != expected_ref:
        raise TrialAbort('q1 trial policy/profile identity mismatch')
    if lane['ranking'] != ranking or lane['revenue_audit'] != audit or lane['snapshot'] != snapshot or lane['input_hashes'] != hashes:
        raise TrialAbort('q1 trial roster/evidence/hash not exact replay')
    if any(scan.get('input_hashes', {}).get(k) != v for k, v in hashes.items()): raise TrialAbort('q1 trial missing input_hashes binding')
    return lane

if __name__ == '__main__':
    import argparse
    import sys
    parser = argparse.ArgumentParser()
    parser.add_argument('--verify-scan', type=Path, required=True)
    parser.add_argument('--podcast-dir', type=Path, required=True)
    args = parser.parse_args()
    try:
        verify_scan(json.loads(sys.stdin.read() if str(args.verify_scan) == '-' else args.verify_scan.read_text()), args.podcast_dir)
        print('Q1_RULE_TRIAL_REPLAY: PASS')
    except (TrialAbort, KeyError, ValueError, OSError) as exc:
        print(f'Q1_RULE_TRIAL_REPLAY: BLOCK {exc}', file=sys.stderr)
        sys.exit(2)
