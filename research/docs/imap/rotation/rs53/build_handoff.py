#!/usr/bin/env python3
"""Build the unapproved RS-53 pool, policy and seed/state drafts from fixed inputs."""

import argparse
from datetime import date, timedelta
import json
from pathlib import Path
import subprocess

from build_evidence import BASE, HERE, ROOT, ROTATION, encode, load, path_ref, require, sha, write_exact

P4_COMMIT = 'bc52a60090878faab23e60632e8a429f38e628d4'
R1_COMMIT = 'b5c7005494933289973dd400322a1d121eb79e1e'
RS32_COMMIT = 'b8228857fb7b0141aade4526c46a60694b1dfc5b'
RS51_COMMIT = 'b75ae58b0806d3590d5751bb979178fe99fa8d8a'
P4_IMAP = 'lecture/新手投資講座/industry-map'
P4_SCHEMA = P4_IMAP + '-rotation/schema'
P4_SPECS = 'docs/specs/imap'
FIRST_INTAKE_COMMIT = '27cf798ffe2fd8719de8716bae73edfd97c417a9'
PILOT = (1, 3, 11)
HEADER = {'version': 1, 'provenance': 'RESEARCH_CANDIDATE'}
INTAKE = HERE / 'intake'
PENDING_AUTHORITY = {'status': 'pending', 'ref': None}


def fixed(repo, commit, path):
    data = subprocess.check_output(['git', '-C', str(repo), 'show', f'{commit}:{path}'])
    return data, dict(commit=commit, path=path, sha256=sha(data))


def draft(kind, **fields):
    return dict(schema=f'imap.rotation-{kind}/v1', **HEADER, **fields)


def shadow_params(qa):
    return dict(status='research-recommended', recommendationRef=qa, pilotDirectionIds=list(PILOT),
                recommendedPilotCodes=['3231', '2382', '3017', '3324', '3037', '8046'],
                candidateCount=6, warmupSessions=60, firstWindowClosePoints=61, plannedSessions=20,
                candidateDayDenominator=120, minQualifiedCandidateDays=114, minPerCandidateDays=18,
                directionDayDenominator=60, minActiveDirectionDays=57, maxConsecutivePending=1,
                maxTransitionsPerDay=2, maxTrialTransitions=3, maxTransitionsPerDirection=1,
                zeroTolerance=['unapproved', 'expired', 'future', 'earlyEffective', 'orphan', 'duplicate'],
                missingDaysReplaceable=False, warmupCountsAsStreak=False, sameInputRetryCountsOnce=True,
                pointInTimeRequired=True, isolatedRootRequired=True, noAutomaticActivation=True,
                manifestRef=None, plannedTradingDates=None, quotaRef=None, requestCap=None, costCap=None)


def parameters(qa):
    return dict(formula='weighted-clamped-own-market-excess-return/v1', windows={'short':20, 'long':60},
                weights={'short':'0.4', 'long':'0.6'}, momentumOffset='50', momentumMin='0', momentumMax='100',
                newWinner=dict(financialFactorMin='0.5', requireComparable=True, upsidePctMin='0', requireFreshEpsWindow=True),
                winningSessions=5, minLeadPoints='8', decisionCadence='last-trading-session-of-week',
                effectiveSession='next-trading-session', cooldownSessions=20, maxDirectionsPerEffectiveDate=2,
                replacementMinScore='60', pinMaxSessions=20, missingDataStrategy='isolate-stock-partial-directions',
                precision=dict(status='research-recommended', refs=[qa], inputSource='raw-endpoints',
                               arithmetic='reduced-rational', returnFormula='100*(end/start-1)',
                               windowRule='same-market-D-minus-w-to-D', clampBeforeWeighting=True,
                               weightsExact={'short':'2/5','long':'3/5'}, displayRounding='decimal-half-up',
                               displayDigits=2, normalizeNegativeZero=True, binaryFloatAllowed=False,
                               legacyReturnPurpose='compatibility-only'),
                activation=dict(decisionPhase='last-weekly-trading-session-successful-full',
                                effectivePhase='next-trading-session-successful-full-commit',
                                firstCanonicalFullOnly=True, freezeChallengerAndRoute=True, freezeTwoSlotsAtDecision=True,
                                revalidateAtEffectiveFull=True, cancelOnEffectiveDayFailure=True, rolloverAllowed=False,
                                thirdRankReplacementAllowed=False, retryMode='same-day-same-commit-intent',
                                timeZone='Asia/Taipei', refs=[qa]),
                streak=dict(dailyInputInKey=False, normalResearchScope='incumbent-challenger-and-required-peers',
                            replacementResearchScope='challenger-and-required-peers', cooldownAccumulates=True,
                            resetEvents=['route', 'incumbent', 'challenger', 'policy', 'pool', 'required-research-version',
                                         'global-full-gap', 'pin-enter', 'pin-release', 'pin-expiry'],
                            replacementIgnoresIncumbentAbsenceReason=True, pinAccumulates=False, effectiveHoldingDay=0,
                            normalMargin='challenger-minus-incumbent', replacementMargin='challenger-minus-60',
                            replacementGap=None, order=['priority-asc','streak-desc','margin-desc','directionId-numeric-asc'],
                            refs=[qa]),
                shadow=shadow_params(qa))


def calendar_scenario(calendars):
    holidays = {row['date'] for value in calendars for row in value['holidays']}
    start = date(2026, 11, 20)
    sessions = [(start + timedelta(days=i)).isoformat() for i in range((date(2027, 5, 30) - start).days)
                if (start + timedelta(days=i)).weekday() < 5 and (start + timedelta(days=i)).isoformat() not in holidays]
    index = sessions.index('2026-12-01')
    rubric = load(BASE / 'rubric.json')
    starts_on, ends_on = rubric['effectiveFrom'], rubric['effectiveTo']
    deadline = sessions.index(ends_on)
    return dict(status='conditional-calendar-example-only', assumption='2026-12-01 hypothetical first eligible warmup full',
                earlierClose=sessions[index-1], warmup=sessions[index:index+60], shadow=sessions[index+60:index+80],
                lastStartToFinishInQ1=sessions[deadline-79], q1RubricCandidateStartsOn=starts_on,
                q1RubricCandidateEndsOn=ends_on,
                q1RubricCandidateSessions=sum(starts_on <= session <= ends_on for session in sessions),
                versionApproved=False)


def null_paths(value, prefix=''):
    if value is None:
        yield prefix
    if isinstance(value, dict):
        for key, item in value.items():
            yield from null_paths(item, prefix + '/' + key.replace('~','~0').replace('/','~1'))
    if isinstance(value, list):
        for index, item in enumerate(value):
            yield from null_paths(item, prefix + '/' + str(index))


def pending_fields(policy, pool, state, seed, baseline):
    by_file = {
        'rotation-policy.json': {p for p in ('/validFrom', '/validUntil') if policy[p[1:]] is None},
        'rotation-baseline.json': {'/date'} if baseline['date'] is None else set(),
        'candidate-library.json': {
            p for p in null_paths(pool)
            if p.endswith(('/seed/effectiveFrom', '/validity', '/reviewRefs', '/research/reviewAvailableAt', '/research/availableAt'))
        },
        'rotation-state.json': {
            p for p in null_paths(state) if p.endswith(('/selectedAt', '/lastEvaluatedDate', '/eligibleHoldingSessions'))
        },
        'rotation-seed.json': {p for p in null_paths(seed) if p.endswith('/effectiveFrom')},
    }
    for file, pointers in by_file.items():
        for pointer in sorted(pointers):
            if pointer.endswith(('/validity', '/reviewRefs', '/research/reviewAvailableAt', '/research/availableAt')):
                owner, expected, reason = '研究', '逐股證據與獨立回原件核對後', '尚無可用的研究版、效期或獨立覆核。'
            elif file == 'rotation-state.json':
                owner, expected, reason = 'P4', '種子及基準日期獲批准後', '待依已批准的 seed 與同版日曆重建。'
            else:
                owner, expected, reason = '本人', '開跑附件或 R9 確定 bytes 核准時', '尚無批准的基準日期、生效日或授權效期。'
            yield dict(file=file, jsonPointer=pointer, reason=reason, owner=owner, expectedBy=expected)


def build(p4, research_commit, delivery_commit):
    basis_path = ROTATION / 'pools/candidates.json'
    owner_path = ROTATION / 'OWNER-RULINGS.md'
    r1 = load(basis_path)
    r1_ref = path_ref(basis_path)
    owner_ref = path_ref(owner_path)
    qa = path_ref(ROTATION / 'qa/README.md')
    rules = path_ref(ROTATION / 'P4-HANDOFF.md')
    stamp = subprocess.check_output(
        ['git', 'show', '-s', '--format=%cI', research_commit], cwd=ROOT, text=True
    ).strip()
    for name in ('field-evidence.json', 'research-slices.json', 'missing-evidence.json'):
        path = HERE / name
        _, pinned = fixed(ROOT, research_commit, path.relative_to(ROOT).as_posix())
        require(pinned['sha256'] == path_ref(path)['sha256'], 'research bytes differ from ' + research_commit)
    fields = load(HERE / 'field-evidence.json')['entries']
    slices_file = HERE / 'research-slices.json'
    slices = {(r['directionId'],r['candidateCode']):r for r in load(slices_file)['rows']}
    qualifications = {(r['directionId'],r['candidateCode']):r for r in fields if r['field'] == '/qualification'}
    slice_ref = path_ref(slices_file)
    omissions_ref = path_ref(HERE / 'missing-evidence.json')

    old_judgment = f'{P4_IMAP}/research/judgment/2026-10-09-c.json'
    calendar_paths = [f'{P4_IMAP}/research/calendar/2026.json', f'{P4_SPECS}/proposals/2027-calendar/2027.json']
    p4_paths = [
        f'{P4_SCHEMA}/rotation-{n}-v1.schema.json' for n in ('pool','policy','state')
    ] + [f'{P4_IMAP}-rotation/rotation/{n}.mjs' for n in ('admission','contracts','select','state','shadow')] + [
        f'{P4_SPECS}/2026-11-18-{n}' for n in ('rotation-u8-closure.json','rotation-u8-shadow.md','rotation-u8-handoff.md',
                                              'q7b-r9-signing-draft.md','q7b-r9-signing-draft.json')
    ] + calendar_paths + [old_judgment, f'{P4_IMAP}/research/approvals/2026-10-09-c.json']
    objects = {path: fixed(p4, P4_COMMIT, path) for path in p4_paths}
    p4_pins = dict(repo='qw2811569/jcv-courses', files=[objects[path][1] for path in p4_paths])
    q7b_dir = ROOT / 'research/improvement/portable/q7b'
    source_refs = []
    for commit, path in [(R1_COMMIT, basis_path), (R1_COMMIT, owner_path), (RS32_COMMIT, BASE / 'rubric.json'),
                         (RS51_COMMIT, q7b_dir / 'proposal.json'), (RS51_COMMIT, q7b_dir / 'legal-window-candidate.json')]:
        _, item = fixed(ROOT, commit, path.relative_to(ROOT).as_posix())
        require(item['sha256'] == path_ref(path)['sha256'], 'fixed research original drift')
        source_refs.append(item)
    calendar = calendar_scenario([json.loads(objects[path][0]) for path in calendar_paths])
    baseline = dict(status='pending', strategy='last-approved-complete-legacy-full-before-S1',
                    historicalJudgmentRef=objects[old_judgment][1], exactBaselineRef=None,
                    rubricRef=path_ref(BASE / 'rubric.json'), effectiveFrom=None,
                    reason='沿原二十代表建立隔離基準。實跑前重開最後獲採用完整包、rubric、calendar、行情原件與批准。')
    q7b = dict(status='pending-separate-attachment', enabledForShadow=False, sources=source_refs[-2:],
               codes=['3231','3017','3037'], exception=None, statutoryDeadlineDate=None,
               reason='沿 RS-51 六個候選欄位與六個法律空欄，年底後取直接年度財報依據、期末股本或例外許可。')
    additions = {'p4-pins.json':p4_pins, 'baseline-proposal.json':baseline,
                 'shadow-calendar-example.json':calendar, 'q7b-proposal-ref.json':q7b}

    def save(name, data, root=HERE):
        path = root / name
        write_exact(path, encode(data), sticky=True)
        return path_ref(path) if root == HERE else {'path': name, 'sha256': sha(path.read_bytes())}

    refs = {name:save(name,value) for name,value in additions.items()}
    per_company = []
    calendar_ref = {k:objects[calendar_paths[1]][1][k] for k in ('path','sha256')}
    historical_ref = {k:objects[old_judgment][1][k] for k in ('path','sha256')}
    base_rows = []
    baseline_ref = {'path': 'rotation-baseline.json'}
    dirs, seeds = [], []
    for d in r1['directions']:
        direction_id = d['id']
        seed_code = d['originalRepresentativeCode']
        seed_company = next(c for c in d['candidates'] if c['code'] == seed_code)
        seed = dict(status='pending', code=seed_code, market=seed_company['market'],
                    effectiveFrom=None, baselineRef=baseline_ref, ownerRef=None)
        seeds.append(dict(directionId=direction_id, code=seed_code, market=seed_company['market'], effectiveFrom=None))
        base_rows.append(dict(directionId=direction_id, code=seed_code, market=seed_company['market'], sourceRef=historical_ref))
        candidates = []
        for c in d['candidates']:
            code = c['code']
            row = slices[direction_id,code]
            qualification = qualifications[direction_id,code]
            carriers = [source['rawRef'] for source in qualification['sources']]
            comparison = d['comparisonLimit']
            peer_reason = '同窗估值分支及依賴待核。'
            if code == '2883':
                peer_reason = 'RS-32 歷史骨架為 2882 同日 PB，仍缺新季 BVPS、同窗價與可比審查。'
            peers = dict(status='pending', reason=peer_reason, contractRef=qa, peers=[])
            research = dict(status='pending', contractRef=rules, missingFields=row['missingFields'], locator=None,
                            factorsRef=None, valuationInputsRef=None, catalystRef=None, headlineTemplateRef=None,
                            fieldEvidence=[], producedAt=None, reviewAvailableAt=None, availableAt=None,
                            approvedAt=None, effectiveFrom=None, researchVersionSha=None, invalidatedAt=None,
                            revalidationEvents=['新季財報','財報補正或重編','估值窗口不符','重大公司業務變動'])
            for field, reason, detail in [
                ('factors', 'missing-source', '已有部分財務報值。四因子仍缺逐欄原件與效期，詳研究逐股表。'),
                ('valuation', 'missing-value', peer_reason),
                ('catalyst', 'missing-source', '缺 2027Q1 具名事件及日期與獲利連結。'),
                ('headlineTemplate', 'other', '隨四因子、估值、催化和獨立覆核完成後定稿。'),
            ]:
                per_company.append(dict(directionId=direction_id, code=code, field=field, reason=reason, detail=detail))
            group_exposure = code in ('6781','6121')
            candidates.append(dict(code=code, name=c['name'], market=c['market'], qualification=qualification['value'],
                                   evidenceRefs=carriers, researchSliceRef=slice_ref, reviewRefs=None, validity=None,
                                   ownerPoolRuling=PENDING_AUTHORITY, dependencyRefs=[omissions_ref], peerDependencies=peers,
                                   duplicateDirectionIds=c['duplicateDirectionIds'], research=research,
                                   exposureStatus='declared' if group_exposure else 'pending',
                                   exposureRefs=[r1_ref] if group_exposure else []))
        dirs.append(dict(directionId=direction_id, name=d['direction'], businessDefinition=d['definition'],
                         definitionVersion=R1_COMMIT, competition='disabled', competitionReason='逐股研究與採用仍缺。' + comparison,
                         initialSeed=seed_code, candidates=candidates, comparisonLimit=comparison, seed=seed,
                         comparisonStatus='pending'))

    seed = draft('seed-proposal', status='pending', ownerRuling=None, directions=seeds)
    seeds_ref = save('rotation-seed.json', seed, INTAKE)
    baseline = draft('baseline-proposal', status='pending', ownerRuling=None, date=None,
                     calendarRef=calendar_ref, directions=base_rows)
    baseline_ref.update(save('rotation-baseline.json', baseline, INTAKE))
    for d in dirs:
        d['seedRef'] = seeds_ref
    pool = draft('pool', poolVersion='RS-53-R1-research-pending', ownerPoolRuling=PENDING_AUTHORITY, directions=dirs)
    pool_ref = save('candidate-library.json', pool, INTAKE)
    policy = draft('policy', timeZone='Asia/Taipei', status='pending', validFrom=None, validUntil=None,
                   ownerRuling=None, approvedAt=None, poolRef=pool_ref, implementationRef=refs['p4-pins.json'],
                   baselineRef=baseline_ref, specAmendmentRef=rules, parameters=parameters(qa),
                   authorizations={f'R{i}':PENDING_AUTHORITY for i in range(1,10)},
                   questions={f'Q{i}':{'status':'pending' if i in (2,7) else 'research-recommended','refs':[qa,owner_ref]}
                              for i in range(1,12)})
    policy_ref = save('rotation-policy.json', policy, INTAKE)
    state = draft('state', policySha=policy_ref['sha256'], poolSha=pool_ref['sha256'], priorStateSha=None,
                  priorStateRef=None, seedRef=seeds_ref, calendarRef=calendar_ref,
                  inputRefs=[policy_ref, pool_ref, calendar_ref], selectionRef=None, canonicalInputRef=pool_ref,
                  directions=[
                      dict(directionId=s['directionId'], incumbent=s['code'], selectedAt=None, eligibleHoldingSessions=None,
                           challenger=None, streak=0, lastEvaluatedDate=None, pinRef=None, pendingDecisionRef=None,
                           route='none', streakKey=None, streakKeySha=None, pendingDecision=None) for s in seeds])
    state_ref = save('rotation-state.json', state, INTAKE)
    pending = list(pending_fields(policy, pool, state, seed, baseline))
    refs = [
        policy_ref, pool_ref, seeds_ref, baseline_ref, state_ref,
        save('field-evidence.json', draft('field-evidence', rows=[]), INTAKE),
        save('missing-evidence.json', draft('missing-evidence', rows=per_company), INTAKE),
        save('pending-fields.json', draft('pending-fields', rows=pending), INTAKE),
    ]
    intake_manifest = save('manifest.json', draft(
        'research-intake', status='pending', ownerRuling=None, researchCommit=research_commit,
        asOf=stamp, files={ref['path']:ref['sha256'] for ref in refs}), INTAKE)
    intake_binding = dict(
        manifest=path_ref(INTAKE / 'manifest.json'),
        researchCommit=research_commit,
        researchCommitMeaning='固定逐股研究來源的 Git commit。交件 commit 另固定收件檔案本身。',
        firstDeliveryCommit=delivery_commit,
    )
    _, original_intake = fixed(ROOT, FIRST_INTAKE_COMMIT, (INTAKE / 'manifest.json').relative_to(ROOT).as_posix())
    intake_binding['priorIntakeManifest'] = original_intake
    if delivery_commit:
        for ref in [*refs, intake_manifest]:
            relative = (INTAKE / ref['path']).relative_to(ROOT).as_posix()
            _, pinned = fixed(ROOT, delivery_commit, relative)
            require(pinned['sha256'] == ref['sha256'], 'first delivery bytes drift: ' + relative)
    for name in ['research-slices.json','field-evidence.json','missing-evidence.json','financial-captures.json','frame-batch.json']:
        require((HERE / name).is_file(), 'missing data file ' + name)
    data_paths = sorted(path for path in HERE.rglob('*') if path.is_file() and
                        (path.suffix in ('.json','.gz','.py') or path.name == 'README.md') and path != HERE / 'manifest.json')
    save('manifest.json', dict(schema='rs.rotation-handoff-candidate/v1', status='pending', candidateCount=40,
                              directionCount=20, readyCandidateCount=0, sources={'repo':'qw2811569/jcv-self-media','files':source_refs},
                              intakeBinding=intake_binding, files=[path_ref(path) for path in data_paths]))
    print(f'RS-53 draft: {len(dirs)} directions, {len(slices)} candidates, {len(pending)} disclosed null fields')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, default=Path('/home/chenkuichen/app/jcv-courses'))
    parser.add_argument('--research-commit', required=True, help='full SHA of the preserved research inputs')
    parser.add_argument('--delivery-commit', help='full SHA of the commit that first delivered these intake bytes')
    args = parser.parse_args()
    for commit in filter(None, (args.research_commit, args.delivery_commit)):
        resolved = subprocess.check_output(
            ['git', 'rev-parse', '--verify', commit + '^{commit}'], cwd=ROOT, text=True).strip()
        require(resolved == commit, 'use full commit SHA')
    build(args.p4_repo, args.research_commit, args.delivery_commit)
