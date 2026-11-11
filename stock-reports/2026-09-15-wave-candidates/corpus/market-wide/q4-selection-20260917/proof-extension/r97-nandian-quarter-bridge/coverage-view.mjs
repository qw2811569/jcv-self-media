import fs from 'node:fs';
import crypto from 'node:crypto';

const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const n = (v, digits = 2) => Number(v).toLocaleString('zh-TW', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = v => `${v >= 0 ? '+' : ''}${n(v, 1)}%`;

export function renderNandianBridge() {
  const approval = read('./coverage-approval.json');
  if (approval.status !== 'APPROVED_RESEARCH_DISPLAY_ONLY') throw Error('R97 display not approved');
  for (const [name, expected] of Object.entries(approval.files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex');
    if (actual !== expected) throw Error(`R97 reviewed content changed: ${name}`);
  }
  const m = read('./model.json');
  if (m.code !== '8046' || m.price_basis.close !== 1100) throw Error('R97 company or price changed');
  const choices = [
    ['mid/plateau', '營收溫和增加', 'Q4營收季增10%、毛利率31%；2027上半年維持Q4水準。'],
    ['high/continued_ramp', '產品升級持續', 'Q4營收季增20%、毛利率33%；之後每季營收增8%、毛利率增1個百分點。'],
    ['stress_q4_plus30/continued_ramp', '更強成長壓力測試', 'Q4營收季增30%、毛利率33%；之後同樣每季增8%、毛利率增1個百分點。'],
  ];
  const cards = choices.map(([key, title, assumptions]) => {
    const row = m.price_table_vs_1100.named[key];
    if (!row) throw Error(`Missing R97 scenario: ${key}`);
    const q3 = m.named_scenarios[key.split('/')[0]]['2026Q3'];
    const p30 = row.prices['30x_research'];
    const p38 = row.prices['38x_advisory_on_2027FY_12m_not_same_window'];
    return `<article class="score-card"><p class="score-eyebrow">研究情境</p><h3>${title}</h3><p>Q3營收${n(q3.revenue / 100000)}億元、毛利率${n(q3.gross_margin * 100, 1)}%。${assumptions}</p><p><b>四季EPS ${n(row.window_parent_eps)}元</b></p><p>選30倍：${n(p30.model_price, 0)}元（${pct(p30.upside_pct_vs_1100)}）<br>試38倍：${n(p38.model_price, 0)}元（${pct(p38.upside_pct_vs_1100)}）<br><small>38倍原轉述：2027全年／12個月目標，與本次四季不同。</small></p></article>`;
  }).join('');
  const q1 = m.official_history['2026Q1'];
  const q2 = m.official_history['2026Q2'];
  return `<section id="nandian-quarter-bridge" class="score-overview">
    <style>#nandian-quarter-bridge .r97-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}#nandian-quarter-bridge .r97-table{width:100%;border-collapse:collapse}#nandian-quarter-bridge .r97-table th,#nandian-quarter-bridge .r97-table td{padding:10px;text-align:left;border-bottom:1px solid #d5dbd0}#nandian-quarter-bridge p{line-height:1.8}</style><h2>南電：產品升級已到獲利，價格還要算</h2>
    <p>載板像晶片下面的精密轉接座。晶片越大、訊號越密，載板也要更多層、更細線路。南電已量產1.6T交換器載板，公司把第二季獲利改善連到產品組合升級。</p>
    <div class="score-table-wrap"><table class="r97-table"><thead><tr><th>已公布實績</th><th>2026第一季</th><th>2026第二季</th></tr></thead><tbody>
      <tr><td>營業利益</td><td>${n(q1.operating_profit / 100000)}億元</td><td>${n(q2.operating_profit / 100000)}億元</td></tr>
      <tr><td>營業利益率</td><td>${n(q1.operating_profit / q1.revenue * 100, 1)}%</td><td>${n(q2.operating_profit / q2.revenue * 100, 1)}%</td></tr>
    </tbody></table></div>
    <p><b>轉、財：</b>新產品量產與營業利益改善已有公司資料。<b>缺、漲：</b>交期、稼動率與售價線索另看轉述來源；產品升級不等於同規格漲價。</p>
    <h3>把不同成長假設，換成看得懂的價格</h3>
    <p>同一比較期間：2026Q3～2027Q2；對照2026-09-18(Fri)收盤1,100元。以下三組都是研究者設定的情境，沒有給它們發生機率。</p>
    <div class="r97-cards">${cards}</div>
    <p>30倍是研究選擇；38倍原本來自外部對2027全年、12個月目標的轉述，在這裡只用來試算，並未證明適用於這四季。費用、業外、稅率與股數也沿用明列假設。</p>
    <p><b>目前結論：</b>產品轉型有實績支撐；這批假設尚未建立現股40%空間的入選依據。若新訂單、利潤或股數改變，就重算對應輸入。</p>
    <h3>下一次更新，看三件事</h3>
    <p>① 九月營收落在哪個情境。② 第三季毛利率能否延續產品升級的效益。③ 第四季營收與各產品比重，能否支持更高的整體成長。十二月營收須等後續公告，第四季完整損益也要再等財報。</p>
    <details><summary>計算假設與公司原件</summary><p>各季：營收×毛利率－費用＋業外－稅＝淨利；假設非控制權益為零，再除股數。費用率沿用2026H1；業外用零或扣匯兌的歷史平均；稅率用H1或Q2實際比率。未來股數不變是情境；已另檢查H1稀釋股數差異。</p><p>來源：<a href="https://www.nanyapcb.com.tw/nypcb/images/InvestorRelations/FinancialReport/NYPCBCH20260506.pdf">2026-08-27(Thu)公司法說簡報</a>、<a href="https://www.nanyapcb.com.tw/nypcb/images/InvestorRelations/FinancialReport/115Q2.pdf">2026第二季公司財報</a>。38倍來自<a href="https://www.ftnn.com.tw/news/579580">2026-09-16(Wed)未具名投顧轉述</a>，原文採2027全年EPS；12個月期限另見<a href="https://tw.stock.yahoo.com/news/南電千元攻防看什麼-毛利率q4拚33-法人揭abf-bt載板雙缺口-明年eps估翻倍-222530040.html">同日旺得富轉載</a>。四季成長與倍數假設不等同公司預測。</p></details>
  </section>`;
}
