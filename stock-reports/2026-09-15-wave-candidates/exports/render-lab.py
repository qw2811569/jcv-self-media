from pathlib import Path
import json

base=Path(__file__).resolve().parent
data=json.loads((base.parent/'corpus/pipeline/data-lock.json').read_text())
payload=json.dumps(data,ensure_ascii=False).replace('<','\\u003c')
html=(base/'valuation-lab.template.html').read_text().replace('__LOCKED_DATA__',payload)
(base/'valuation-lab.html').write_text(html)
print('Rendered valuation-lab.html from frozen data-lock.json')
