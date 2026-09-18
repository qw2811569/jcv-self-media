from pathlib import Path
root=Path('docs/self-media');c=root/'lecture/新手投資講座';m=root/'stock-reports/2026-09-15-wave-candidates/corpus/market-wide'
private=c/'奎叔完整備課-2026-09-15.html'
Path('.tmp/course-finish-20260916/private-v16-baseline.html').write_bytes(private.read_bytes())
replacements={
'它們不是全市場前五名，也沒有五檔全部通過40%報酬預期；前三家仍受共同AI設備支出影響。':'它們不是全市場前五名；本輪尚無一檔充分證成兩三個月現股預期報酬40–50%。下表是外部目標對2026-09-15收盤的價差，不含到價機率與期限。前三家仍受共同AI設備支出影響。',
'外部目標8,600元，對現價約+42.50%；同份預估2027 EPS214.5，但倍數及目標期限未完整揭露。':'統一轉述目標8,600元（+42.50%，預估2027 EPS214.5）；另有瑞銀2026-09-15目標6,700元（+11.02%）。兩份來源分開比較，不能拼接EPS與目標；倍數模型及到價期限未完整取得。',
'創意外部8,600目標對6,035有42.50%價差，但尚不能重現完整倍數模型；':'創意外部8,600目標對6,035有42.50%價差；另有瑞銀6,700目標、價差11.02%，兩份來源分開讀。目前尚不能重現完整倍數模型；',
'8.13 × 28＝227.64</td>':'8.13 × 28＝227.64（報導取整230）</td>',
}
for p in [m/'pipeline/build-lesson.mjs',private]:
 s=p.read_text()
 for a,b in replacements.items():
  assert a in s,(p,a);s=s.replace(a,b)
 if p==private:
  a='這是用報告當時的收盤 2,695 元去比，空間 33.95%';assert a in s;s=s.replace(a,'用報告取整目標3,610元對當時收盤2,695元，空間33.95%（精算3,608元則為33.88%）')
 p.write_text(s)
p=m/'course-narrative.md';s=p.read_text();s=s.replace('不是五檔通過40%的名單','本輪尚無一檔充分證成兩三個月現股預期報酬40–50%');p.write_text(s)
p=c/'9月20日-奎叔備課新版入口.md';s=p.read_text();s=s.replace('桌機與手機的搜尋、估值、分頁及遊戲操作均通過','桌機與375px小螢幕視窗的搜尋、估值、分頁及遊戲操作均於Chrome通過；尚未做iPhone Safari真機測試');s=s.replace('這不是五檔通過兩三個月現股上漲40–50%的名單。','本輪尚無一檔充分證成兩三個月現股預期報酬40–50%；這五檔是比較案例。');p.write_text(s)
print('patched generator, private, narrative, entry')
