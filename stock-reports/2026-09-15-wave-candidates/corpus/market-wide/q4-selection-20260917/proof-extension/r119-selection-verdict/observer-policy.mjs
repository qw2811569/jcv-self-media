const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const pct = value => Number.isFinite(Number(value)) ? `${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)}%` : '缺估值';

function representative(row) {
  const item = row?.representative;
  if (!item) return '代表股待補';
  return [item.code, item.name].filter(Boolean).join(' ');
}

function valuation(row) {
  const value = row?.valuation?.baseUpsidePct;
  if (!Number.isFinite(Number(value))) return '缺估值';
  return pct(value);
}

function gapText(row) {
  return Array.isArray(row?.majorGaps) && row.majorGaps.length ? row.majorGaps.join('、') : '重大缺口：無';
}

function seat(row) {
  const score = Number(row?.total);
  const value = Number(row?.valuation?.baseUpsidePct);
  const noMajorGap = !Array.isArray(row?.majorGaps) || row.majorGaps.length === 0;
  if (score >= 50 && Number.isFinite(value) && value >= 10 && noMajorGap) return '優先研究席';
  if (score >= 40) return '條件追蹤席';
  return '暫不列入';
}

export function renderSelectionVerdict(scoredDirections = []) {
  const rows = [...scoredDirections]
    .filter(row => row?.representative)
    .sort((a, b) => Number(a.rank ?? 999) - Number(b.rank ?? 999) || Number(b.total ?? -1) - Number(a.total ?? -1));
  const priority = rows.filter(row => seat(row) === '優先研究席');
  const watch = rows.filter(row => seat(row) === '條件追蹤席');
  const primary = rows.slice(0, 5);
  const byDirection = name => rows.find(row => row.direction === name);
  const line = name => {
    const row = byDirection(name);
    if (!row) return `${name}：代表股待補`;
    const quality = row.valuation?.multipleQuality === 'research' ? '研究倍數' : row.valuation?.multipleQuality === 'anchored' ? '同窗錨定' : '估值待補';
    return `${name}（${representative(row)}）${row.total}分、估值 ${valuation(row)}（${quality}）`;
  };
  const priorityMarkup = priority.map(row => `<li><b>${esc(row.direction)}</b>｜${esc(representative(row))}・${esc(row.total)}分・估值 ${esc(valuation(row))}</li>`).join('');
  const watchMarkup = watch.map(row => `<li><b>${esc(row.direction)}</b>｜${esc(representative(row))}・${esc(row.total)}分・估值 ${esc(valuation(row))}・${esc(gapText(row))}</li>`).join('');
  const tableMarkup = primary.map(row => `<tr><td data-label="方向"><b>#${esc(row.rank)}</b> ${esc(row.direction)}</td><td data-label="代表股">${esc(representative(row))}</td><td data-label="總分">${esc(row.total)}/100</td><td data-label="估值空間">${esc(valuation(row))}</td><td data-label="重大缺口">${esc(gapText(row))}</td></tr>`).join('');
  return `<section class="selection-verdict" id="selection-verdict"><p class="eyebrow">全市場掃描後的選擇裁決</p><h2>先把「熱門」和「值得現在研究」分開</h2><p class="verdict-lead">同一套 100 分規則先看轉、缺、漲、財，再看估值與 Q4 催化。只有「總分至少 50、估值可比、基準空間至少 10%，而且沒有重大缺口」才進優先研究席；其餘保留為條件追蹤或暫不列入。這是研究順序，不是報酬保證。</p><div class="verdict-columns"><div><h3>目前進優先研究席</h3><ul>${priorityMarkup || '<li>目前沒有符合條件的方向</li>'}</ul></div><div><h3>條件追蹤席</h3><ul>${watchMarkup || '<li>目前沒有符合條件的方向</li>'}</ul></div></div><div class="verdict-callout"><b>這也回答舊三主線的取捨：</b>${line('CCL')}；${line('NOR／一般DRAM')}；${line('散熱')}。散熱目前保留為產業科普與追蹤席，因為估值屬研究條件，不能把它和同窗錨定的方向放在同一個確定性層級。${line('ODM／伺服器')}；${line('高速交換器')}；${line('光通訊／矽光子')}則各自回到卡片檢查倍數、Q4事件與缺口，不能把研究空間當成已實現漲幅。</div><div class="scroller verdict-scroll"><table class="verdict-table"><thead><tr><th>方向</th><th>代表股</th><th>總分</th><th>估值空間</th><th>重大缺口</th></tr></thead><tbody>${tableMarkup}</tbody></table></div><p class="verdict-note">讀法：先看席位，再回到卡片檢查四因子與來源；看到「研究情境」「缺 Q4 事件」或「缺同窗估值」，就不能把數字當成已實現的漲幅。</p></section>`;
}

export const SELECTION_VERDICT_CSS = String.raw` .selection-verdict{background:#fffefa;border:1px solid #d5dbd0;border-left:5px solid #804f43;border-radius:12px;padding:22px;margin:20px 0}.selection-verdict h2{margin:4px 0 8px}.verdict-lead{font-size:18px;max-width:960px}.verdict-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:18px 0}.verdict-columns>div{background:#f8f3e7;border-radius:9px;padding:14px 16px}.verdict-columns h3{margin:0 0 6px;font-size:18px}.verdict-columns ul{margin:0;padding-left:20px}.verdict-callout{border-top:1px solid #d5dbd0;border-bottom:1px solid #d5dbd0;padding:14px 0;margin:18px 0}.verdict-scroll{max-width:100%;overflow:auto;border:1px solid #d5dbd0;border-radius:8px}.verdict-table{border-collapse:collapse;width:100%;min-width:720px;font-size:14px}.verdict-table th,.verdict-table td{padding:9px;border-bottom:1px solid #d5dbd0;text-align:left;vertical-align:top}.verdict-table th{background:#edf1e8;white-space:nowrap}.verdict-note{font-size:14px;color:#63716a;margin-bottom:0}@media(max-width:760px){.selection-verdict{padding:16px}.verdict-columns{grid-template-columns:1fr}.verdict-lead{font-size:17px}.verdict-table{min-width:0}.verdict-table thead{display:none}.verdict-table,.verdict-table tbody,.verdict-table tr,.verdict-table td{display:block}.verdict-table tr{padding:9px;border-bottom:2px solid #d5dbd0}.verdict-table td{border:0;display:grid;grid-template-columns:38% minmax(0,1fr);gap:8px;padding:4px 0;text-align:right;overflow-wrap:anywhere}.verdict-table td:before{content:attr(data-label);text-align:left;color:#63716a}.verdict-table td:first-child{display:block;text-align:left;font-size:15px;border-bottom:1px solid #d5dbd0;padding-bottom:7px;margin-bottom:3px}.verdict-table td:first-child:before{display:none}}`;
