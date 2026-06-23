import urllib.request, urllib.parse, json, re
tok=None
with open('.env.local') as f:
    for line in f:
        m=re.match(r"\s*(?:export\s+)?FINMIND_TOKEN\s*=\s*['\"]?([^'\"\n]+)", line)
        if m: tok=m.group(1).strip().strip("'\"")
def q(sid):
    p={'dataset':'TaiwanStockPriceAdj','data_id':sid,'start_date':'2026-05-22','token':tok}
    url='https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode(p)
    with urllib.request.urlopen(url, timeout=45) as r:
        return sorted(json.load(r).get('data',[]), key=lambda x:x['date'])
# (代碼,名稱,貼文日=最早點名,組,持倉,tags)
U=[("3231","緯創","2026-05-25","A級",True,"真重疊|A級"),
   ("2376","技嘉","2026-05-28","A級",True,""),
   ("8086","宏捷科","2026-05-28","A級",True,""),
   ("2356","英業達","2026-05-25","真重疊",True,""),
   ("6669","緯穎","2026-05-25","真重疊",False,""),
   ("3693","營邦","2026-05-25","真重疊",False,""),
   ("3189","景碩","2026-05-23","創意",False,""),
   ("8046","南電","2026-05-23","創意",False,""),
   ("3711","日月光","2026-05-23","創意",False,""),
   ("3037","欣興","2026-05-23","創意",False,"")]
# 用戶 6/16 卡的數字(對照用)
CARD16={"3231":5.69,"2376":-0.71,"8086":-5.04,"2356":-3.48,"6669":-12.86,"3693":-19.90,"3189":-3.31,"8046":-4.04,"3711":-1.00,"3037":-3.82}
print(f"{'名稱':<6}{'貼文':<11}{'隔日起算':<11}{'起開':>9}{'6/16收':>9}{'我算6/16':>9}{'卡6/16':>8}{'差':>6}  | {'6/23收':>8}{'報酬6/23':>9}")
for sid,nm,post,grp,hold,tag in U:
    rows=q(sid)
    start=[r for r in rows if r['date']>post][0]  # 隔日:嚴格大於貼文日的首個交易日
    le16=[r for r in rows if r['date']<='2026-06-16'][-1]
    e23=rows[-1]
    r16=(le16['close']/start['open']-1)*100
    r23=(e23['close']/start['open']-1)*100
    d=r16-CARD16[sid]
    print(f"{nm:<6}{post:<11}{start['date']:<11}{start['open']:>9.1f}{le16['close']:>9.1f}{r16:>+9.2f}{CARD16[sid]:>+8.2f}{d:>+6.2f}  | {e23['close']:>8.1f}{r23:>+9.2f}")
