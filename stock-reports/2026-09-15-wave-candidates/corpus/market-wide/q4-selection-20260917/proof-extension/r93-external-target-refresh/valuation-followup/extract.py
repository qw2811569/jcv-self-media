import sys,re,html
def text(p):
    s=open(p,encoding='utf-8',errors='replace').read()
    s=re.sub(r'<script.*?</script>','',s,flags=re.S); s=re.sub(r'<style.*?</style>','',s,flags=re.S)
    t=html.unescape(re.sub(r'<[^>]+>','\n',s))
    return '\n'.join(l.strip() for l in t.splitlines() if l.strip())
p=sys.argv[1]; kws=sys.argv[2:]
t=text(p)
for kw in kws:
    ms=list(re.finditer(re.escape(kw),t))
    print(f'## [{kw}] hits={len(ms)}')
    for m in ms[:3]:
        print('  ',t[max(0,m.start()-160):m.start()+220].replace('\n','⏎'))
