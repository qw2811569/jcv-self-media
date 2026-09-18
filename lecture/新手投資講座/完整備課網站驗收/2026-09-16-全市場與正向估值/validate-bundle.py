#!/usr/bin/env python3
"""Read-only independent archive/stage validator. No hash creation, publishing or networking."""
import hashlib, html, json, re, sys, tarfile
from pathlib import Path
FILES = ('index.html','course/index.html','host/index.html','signup/index.html','dashboard/index.html','materials/after-class.html','materials/classroom.html','materials/pen-market-game.html','materials/market-observer.html')
TOKENS = ('145917dc-6c65','archive-raw-html','pen-game-ops','初始持有量','localStorage','促成交','訂閱績效','file:///Users/','PRIVATE-SPEAKER-NOTES','DO-NOT-DEPLOY')
def need(ok, msg):
    if not ok: raise ValueError(msg)
def sha(b): return hashlib.sha256(b).hexdigest()
def manifest(path, exact=False):
    lines=Path(path).read_text().splitlines(); result={}
    for line in lines:
        need(re.fullmatch(r'[0-9a-f]{64}  (?:\./)?[A-Za-z0-9./-]+',line), 'Malformed manifest')
        k=line[66:].removeprefix('./')
        need(k not in result and not k.startswith('/') and '..' not in k.split('/'), 'Duplicate/unsafe path')
        result[k]=line[:64]
    if exact: need(set(result)==set(FILES) and len(lines)==len(FILES),'Manifest must contain exact nine files')
    return result
def private_scan(data, name):
    text=data.decode('utf-8',errors='strict')
    # Include HTML entities and JS escaped characters, including embedded archive strings.
    for _ in range(3):
        text=html.unescape(text)
        text=re.sub(r'\\u([0-9A-Fa-f]{4})',lambda m:chr(int(m[1],16)),text)
        text=re.sub(r'\\x([0-9A-Fa-f]{2})',lambda m:chr(int(m[1],16)),text)
        text=text.replace('\\/','/')
    # Five existing public pages use this exact previously published theme initializer.
    # Never exempt arbitrary localStorage or any materials page.
    if name in FILES[:5]:
        text=re.sub(r'<script\b[^>]*>.*?</script\s*>',lambda m:'' if sha(m[0].encode())=='0179f7932e85aa00ec93fa54c4224059a032d5922df65a71c2237f6a4aae896a' else m[0],text,flags=re.S|re.I)
    hits=[t for t in TOKENS if t.casefold() in text.casefold()]
    need(not hits,'Private marker in '+name+': '+', '.join(hits))
def check_archive(path, hashes):
    with tarfile.open(path,'r:*') as tar:
        members=tar.getmembers()
        need(len(members)==len(FILES) and set(m.name for m in members)==set(FILES),'Archive exact allowlist mismatch')
        for m in members:
            need(m.isfile() and not m.issym() and not m.islnk(),'Nonregular member '+m.name)
            b=tar.extractfile(m).read();private_scan(b,m.name)
            need(sha(b)==hashes[m.name],'Archive content hash '+m.name)
def check_stage(path, hashes, baseline):
    root=Path(path); need(root.is_dir(),'Not directory')
    expected=baseline|hashes
    entries=list(root.rglob('*'))
    need(all(not f.is_symlink() and (f.is_dir() or f.is_file()) for f in entries),'Stage link/device')
    expected_dirs={str(parent) for k in expected for parent in Path(k).parents if str(parent)!='.'}
    actual_dirs={str(f.relative_to(root)) for f in entries if f.is_dir()}
    need(actual_dirs==expected_dirs,'Stage unexpected/missing directory')
    actual={str(f.relative_to(root)) for f in entries if f.is_file()}
    need(actual==set(expected),'Stage unexpected/missing file')
    for k in FILES:private_scan((root/k).read_bytes(),k)
    for k,v in expected.items(): need(sha((root/k).read_bytes())==v,'Stage content hash '+k)
def main():
    mode,path,manifest_path,*rest=sys.argv[1:]
    hashes=manifest(manifest_path,exact=True)
    if mode=='archive':check_archive(path,hashes)
    elif mode=='stage':check_stage(path,hashes,manifest(rest[0]))
    else:raise ValueError('Use archive ARCHIVE MANIFEST or stage DIR MANIFEST BASELINE')
    print(json.dumps({'status':'PASS','mode':mode,'allowlisted_files':len(FILES),'private_marker_tokens':len(TOKENS)}))
if __name__=='__main__':
    try:main()
    except (ValueError, OSError, tarfile.TarError, UnicodeError) as e:sys.exit(str(e))
