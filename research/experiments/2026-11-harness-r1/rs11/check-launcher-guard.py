"""Before/after regression on synthetic files; /usr/bin/false replaces the model CLI."""
import json
from pathlib import Path
import subprocess
import sys
from prepare import BASE, ROOT, SCRATCH, save

old = SCRATCH / 'private/launcher-before-review.py'
old.write_bytes(subprocess.check_output(['git','show',
    '28a07fa:research/experiments/2026-11-harness-r1/rs11/run-claude.py'], cwd=ROOT))
wrapper = r'''
import json, runpy, sys
from pathlib import Path
import prepare as p
source, fixture, case = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
p.SCRATCH=fixture; p.BASE=fixture/'receipts'; p.PACKET=fixture/'packet'; p.OUTPUT=fixture/'output'
p.CLAUDE=Path('/usr/bin/false')
for path in [fixture/'private',p.PACKET,p.OUTPUT]:path.mkdir(parents=True,exist_ok=True)
home=fixture/'homes/b-control'; trace=fixture/'private/b-control.jsonl'
if case!='orphan-trace':
 home.mkdir(parents=True); (home/'synthetic-history.txt').write_text('SYNTHETIC_PRIOR_RUN')
if case!='home-only':trace.write_text('SYNTHETIC_EVIDENCE_MUST_SURVIVE')
before=trace.read_bytes() if trace.exists() else None
sys.argv=[str(source),'control']
try:
 runpy.run_path(str(source),run_name='__main__'); refused=False
except FileExistsError:
 refused=True
after=trace.read_bytes() if trace.exists() else None
print(json.dumps(dict(case=case,refused_before_model=refused,evidence_preserved=before==after,
 model_cli='/usr/bin/false',real_model_started=False,credentials_read=False)))
'''
rows=[]
for version,source in [('before',old),('after',BASE/'run-claude.py')]:
    for case in ['existing-home-and-trace','home-only','orphan-trace']:
        fixture=SCRATCH/'guard-regression'/version/case
        assert not fixture.exists(), 'refuse to overwrite a prior regression receipt'
        run=subprocess.run([sys.executable,'-B','-c',wrapper,str(source),str(fixture),case],
            cwd=BASE,capture_output=True,text=True,timeout=20)
        assert run.returncode==0,run.stderr
        row=json.loads(run.stdout.splitlines()[-1]);row['version']=version
        rows.append(row)
        assert row['refused_before_model']==(version=='after')
        if version=='after':assert row['evidence_preserved']
save('evidence/launcher-guard-regression.json',dict(tests=rows,
    result='old 0/3 refusals, fixed 3/3 refusals with evidence preserved',
    scope='Launcher control flow and synthetic file persistence only; not a model/isolation/vision rerun.'))
print('Launcher guard: BEFORE 0/3 refused (bug reproduced); AFTER 3/3 refused, evidence preserved; no real model.')
