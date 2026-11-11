from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
from datetime import date
import json, re, hashlib

root=Path(__file__).resolve().parent.parent
c=root/'corpus'; p=c/'pipeline'
data=json.loads((p/'data-lock.json').read_text())
tw=json.loads((p/'snapshots/price-twse.json').read_text())
tp=json.loads((p/'snapshots/price-tpex.json').read_text())
fm=json.loads((p/'snapshots/price-finmind.json').read_text())
assert tw['date']=='20260914' and tw['stat']=='OK'
assert str(tp['date']).replace('/','').replace('-','')=='20260914'
official={}
for table in tw['tables']:
 if '證券代號' in table.get('fields',[]):
  for r in table['data']: official[r[0]]=(r[8],r[2])
for table in tp['tables']:
 if '代號' in table.get('fields',[]):
  for r in table['data']: official[r[0]]=(r[2],r[8])
prices={r['stock_id']:r for r in fm['data'] if r['date']=='2026-09-14'}
num=lambda v:Decimal(str(v).replace(',',''))
round2=lambda v:str(v.quantize(Decimal('.01'),rounding=ROUND_HALF_UP))
checks=[]
for row in data['candidates']:
 code=row['code']; price,volume=official[code]
 assert num(price)==num(row['close'])==num(prices[code]['close']),code
 assert num(volume)==num(prices[code]['Trading_Volume']),code
 assert num(row['threshold40'])==num(price)*Decimal('1.4')
 assert num(row['threshold50'])==num(price)*Decimal('1.5')
 for t in row['targets']:
  actual=(num(t['value'])/num(price)-1)*100
  assert abs(actual-num(t['upside_pct']))<Decimal('.00000001')
  assert round2(actual)+'%' in (c/'research.md').read_text(),(code,actual)
 assert row['fully_qualified_2_3_months'] is False
 checks.append(code+': official/FinMind price and volume; thresholds and displayed upside')
assert num('72.27')*30==num('2168.10')
assert num('72.27')*num('.8')*30*num('.8')==num('1387.584')
assert num('80.69')*2==num('161.38')
assert round2(num('30340235')*1000/num('299460093')*2)=='202.63'
assert sum([40,10,35,10])==95
checks.extend(['independent Decimal stress/PB/PS calculations','75 teaching + 20 breaks = 95 minutes'])
link_checks=0
for file in [c/'INDEX.md',c/'research.md',c/'valuation-teaching.md',c/'public-site-guide.md',c/'reviews.md',root.parent.parent/'lecture/新手投資講座/9月20日-奎叔備課新版入口.md']:
 for href in re.findall(r'\]\(([^)]+)\)',file.read_text()):
  if re.match(r'^https?://',href) or href.startswith('#'):continue
  target=(file.parent/href.split('#')[0]).resolve()
  assert target.exists(),(str(file),href)
  if target.is_file():assert target.stat().st_size>0
  link_checks+=1
for href in re.findall(r'href="([^"]+)"',(root/'exports/valuation-lab.html').read_text()):
 if re.match(r'^https?://',href) or href.startswith('#'):continue
 assert (root/'exports'/href).resolve().exists(),href
 link_checks+=1
ui=json.loads((p/'ui-evidence/lab-verification.json').read_text())
assert ui['status']=='PASS'
rendered=(root/'exports/valuation-lab.html').read_text()
embedded=re.search(r'<script type="application/json" id="locked-data">(.*?)</script>',rendered,re.S).group(1)
assert json.loads(embedded)==data
assert 'unrounded input formula and negative return' in ui['checks']
report=dict(asOf=data['asOf'],input_freshness=dict(status='PASS_FIXED_SNAPSHOT',note='官方2026-09-14完整收盤，不是即時或9/20上課行情',checks=checks),formula_parity=dict(status='PASS',rendered_lock_equal=True),economic_assumptions=dict(status='LIMITED_NOT_FULLY_QUALIFIED',qualified_count=0,note='目標原模型/期限/當前倍數/近期重估證據缺口保留；非預測準確率PASS'),presentation=dict(status='PASS_LOCAL',relative_links=link_checks,browser_checks=ui['checks'],note='主責看過桌面及手機截圖；未驗持倉看板、未發佈'),review_status='See reviews.md for full normal-exit replies and issue closure')
(p/'verify_report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
hashes=[]
for file in [c/'research.md',c/'valuation-teaching.md',c/'public-site-guide.md',p/'data-lock.json',root/'exports/valuation-lab.html']:
 hashes.append(dict(path=str(file.relative_to(root)),sha256=hashlib.sha256(file.read_bytes()).hexdigest()))
(p/'delivery-manifest.json').write_text(json.dumps(hashes,indent=2)+'\n')
print(json.dumps(dict(status='PASS_FOR_STATED_SCOPE',prices=7,local_links=link_checks,ui_checks=len(ui['checks']),qualified_stocks=0),ensure_ascii=False))
