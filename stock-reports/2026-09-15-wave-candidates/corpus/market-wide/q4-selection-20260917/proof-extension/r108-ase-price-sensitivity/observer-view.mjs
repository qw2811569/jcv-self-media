import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
export function renderAsePriceComparison() {
  const data = read('./comparison.json');
  const approval = read('./observer-approval.json');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(new URL('./comparison.json', import.meta.url))).digest('hex');
  if (approval.status !== 'APPROVED_RESEARCH_COMPARISON_ONLY' || approval.input_sha256 !== hash) throw Error('ASE comparison needs review');
  if (data.code !== '3711' || data.price !== 638 || data.price_date !== '2026-09-18(Fri)' || data.selected_pe !== null) throw Error('ASE comparison basis changed');
  const labels = {'guide-low':'保守','guide-mid':'基準','guide-high':'樂觀'};
  const rows = Object.entries(labels).map(([key,label]) => {
    const cells = [20,25,30].map(pe => {
      const cell = data.grid.find(x => x.scenario === key && x.assumed_pe === pe);
      if (!cell) throw Error('Missing ASE scenario');
      return `<td data-label="假設${pe}倍">${Math.round(cell.price).toLocaleString('en-US')}元</td>`;
    });
    return `<tr><td data-label="營運情境">${label}</td>${cells.join('')}</tr>`;
  }).join('');
  return `<section id="ase-price-comparison" aria-labelledby="ase-price-heading">
<p class="eyebrow">日月光投控 3711 · 先進封裝的價格比較</p>
<h2 id="ase-price-heading">生意更好，638元還留下多少空間？</h2>
<p class="lead">把既有四季營運模型換成價格來看：基準獲利配30倍約628元，接近9月18日的638元收盤；樂觀獲利配30倍約833元，價差30.52%。成長故事要接到獲利，再看今天付的價格，才能判斷還有多少空間。</p>
<div class="score-table-wrap"><table class="score-table"><thead><tr><th>營運情境</th><th>假設20倍</th><th>假設25倍</th><th>假設30倍</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>表內是2026Q3至2027Q2的研究情境，價格取整數。20、25、30倍用來看價格對倍數的敏感程度；30倍並非估值上限。</p>
<div class="score-card-grid"><article class="score-card"><h3>外部參照：2027全年，672元</h3><p>9月11日媒體引述本土投顧法人，以2027年EPS26.91元、25倍給672元目標。對638元價差5.33%；報導未列到價期限。</p></article><article class="score-card"><h3>我方模型：較早四季，523元</h3><p>我方基準四季EPS20.93元，配同樣25倍約523元。獲利期間與營運假設不同，兩個價格分開看；不是同一份預估從672元下修到523元。</p></article></div>
<p><b>地圖判斷：</b>本頁已核對的外部672元目標，對638元價差5.33%，尚未支持40%的入選門檻，暫不新增日月光為達標股。下一步比較合理倍數與獲利假設；先進封裝方向的原評分維持不變。</p>
<details><summary>看模型假設與來源</summary><p><a href="https://mopsov.twse.com.tw/nas/STR/371120260730M001.pdf">公司2026第二季法說簡報</a>；<a href="https://www.sec.gov/Archives/edgar/data/1122411/000095010326011351/dp250868_6k.htm">公司第二季財務公告</a>。</p><p>Q3以公司指引為錨，Q4至2027Q2為研究假設。保守、基準、樂觀四季稀釋EPS為16.4357、20.9316、27.7568元；分母沿用Q2稀釋加權股數。基準封測毛利率28.5%、費用率11.66%，後三季組裝營業利益率3%。若合併調整改採零值，基準EPS為20.1542元，顯示假設會影響結果。</p><p><a href="https://www.mirrormedia.mg/external/setn_1904796">三立／鏡週刊：2027年度EPS、25倍與672元目標</a>。法人未具名，未取得券商原報。26.91乘25精算為672.75元，保留報導目標672元。25倍有年度外部參照，套入我方四季模型屬研究比較；20、30倍為敏感度刻度。</p></details>
</section>`;
}
