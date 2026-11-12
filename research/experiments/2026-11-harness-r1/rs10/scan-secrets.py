"""只掃本次交件文字，不讀外部秘密；命中只印 path/pattern/count。"""
import datetime
import json
from pathlib import Path
import re

base = Path(__file__).resolve().parent
patterns = {
    'private-key': r'-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----',
    'openai-key': r'\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}',
    'github-token': r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})',
    'google-key': r'\bAIza[0-9A-Za-z_-]{30,}',
    'jwt': r'\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}',
    'credential-value': r'(?i)(?:access_token|refresh_token|client_secret|api_key|password)\s*[\"\x27]?\s*[:=]\s*[\"\x27][A-Za-z0-9_+/=-]{16,}[\"\x27]',
    'url-auth': r'https?://[^\s/:]+:[^\s/@]+@',
}
findings = []
count = 0
for path in sorted(base.rglob('*')):
    if (not path.is_file() or path.name == 'secret-scan.json'
            or '__pycache__' in path.parts
            or path.suffix not in {'.json', '.md', '.py', '.txt', '.csv', '.toml'}):
        continue
    count += 1
    text = path.read_text()
    for name, pattern in patterns.items():
        matches = list(re.finditer(pattern, text))
        if matches:
            findings.append(dict(path=str(path.relative_to(base)), pattern=name, count=len(matches)))
report = dict(observed_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              scanner='scan-secrets.py：只輸出 path/pattern/count', files_scanned=count,
              patterns=list(patterns), findings=findings,
              status='PASS_NO_PATTERN_MATCH' if not findings else 'REVIEW_REQUIRED',
              limitation='不是通用秘密偵測器；不開啟 credential 原件，不代表歷史或其他檔案皆無秘密。')
(base / 'evidence/secret-scan.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(report, ensure_ascii=False, indent=2))
raise SystemExit(bool(findings))
