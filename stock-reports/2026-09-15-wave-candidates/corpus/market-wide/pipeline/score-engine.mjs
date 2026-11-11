const FACTOR_WEIGHTS = Object.freeze({ 轉: 20, 缺: 16, 漲: 14, 財: 10 });
const FACTORS = Object.keys(FACTOR_WEIGHTS);

const hasSources = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item.trim());
const FACTOR_GAP_LABELS = Object.freeze({ pending: '待驗', outlook: '展望待驗', opposing: '反向', not_applicable: '不適用' });

const sourceGuard = (label, item) => {
  const level = item?.level;
  const active = level === 1 || level === 0.5 || level === true;
  if (active && !hasSources(item.sources)) throw new Error(`${label} level>0 requires sources`);
};

const levelScore = (label, item) => {
  sourceGuard(label, item);
  if (![0, 0.5, 1].includes(item?.level)) throw new Error(`${label} level must be 0, 0.5, or 1`);
  if (item.level === 1) return 1;
  if (item?.level === 0.5) return 0.5;
  return 0;
};

const numberOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const valuationScore = (valuation) => {
  const upside = numberOrNull(valuation?.baseUpsidePct);
  if (upside === null || valuation?.comparable !== true || !['anchored', 'research'].includes(valuation?.multipleQuality) || upside < 10) return 0;
  let score = upside < 20 ? 8 : upside < 30 ? 12 : upside < 40 ? 16 : 20;
  if (valuation?.multipleQuality === 'research') score = Math.max(0, score - 4);
  return score;
};

export function scoreDirections(input) {
  const directions = Array.isArray(input) ? input : input?.directions;
  if (!Array.isArray(directions)) throw new TypeError('scoreDirections expects directions array or {directions}');
  const ids = new Set();
  const results = directions.map((direction) => {
    if (!direction || !/^\d+$/.test(String(direction.id ?? ''))) throw new TypeError('each direction requires a numeric id');
    if (ids.has(String(direction.id))) throw new Error(`duplicate direction id ${direction.id}`);
    ids.add(String(direction.id));
    const breakdown = {};
    const deductions = [];
    let total = 0;
    for (const factor of FACTORS) {
      const item = direction.factors?.[factor];
      const earned = levelScore(`${direction.id}.${factor}`, item);
      if (item?.gapStatus && (!FACTOR_GAP_LABELS[item.gapStatus] || item.level >= 1)) {
        throw new Error(`${direction.id}.${factor} gapStatus must be a known label on a partial or zero-score factor`);
      }
      const points = earned * FACTOR_WEIGHTS[factor];
      breakdown[factor] = points;
      total += points;
      if (points < FACTOR_WEIGHTS[factor]) deductions.push({ key: factor, points: FACTOR_WEIGHTS[factor] - points, reason: direction.factors?.[factor]?.reason || '缺少可核驗的代表股證據' });
    }
    const valuation = valuationScore(direction.valuation);
    if (valuation > 0 && !hasSources(direction.valuation?.sources)) throw new Error(`${direction.id}.valuation positive score requires sources`);
    breakdown.valuation = valuation;
    total += valuation;
    if (valuation < 20) deductions.push({ key: 'valuation', points: 20 - valuation, reason: direction.valuation?.comparable !== true || numberOrNull(direction.valuation?.baseUpsidePct) === null ? '缺同窗估值' : direction.valuation.baseUpsidePct < 0 ? '基準估值已低於現價' : direction.valuation.baseUpsidePct < 10 ? '基準空間不足10%' : '基準空間級距／研究倍數扣分' });

    const catalyst = direction.catalyst || {};
    if (catalyst.event !== true && (catalyst.dated === true || catalyst.profitLink === true)) throw new Error(`${direction.id}.catalyst event=false cannot award dated/profitLink`);
    if ((catalyst.event === true || catalyst.dated === true || catalyst.profitLink === true) && !hasSources(catalyst.sources)) throw new Error(`${direction.id}.catalyst positive score requires sources`);
    const catalystPoints = (catalyst.event === true ? 8 : 0) + (catalyst.dated === true ? 6 : 0) + (catalyst.profitLink === true ? 6 : 0);
    breakdown.catalyst = catalystPoints;
    total += catalystPoints;
    if (catalystPoints < 20) {
      for (const [key, points] of [['event', 8], ['dated', 6], ['profitLink', 6]]) if (catalyst[key] !== true) deductions.push({ key: `catalyst.${key}`, points, reason: key === 'event' ? '缺Q4事件' : key === 'dated' ? '缺具名日期窗口' : '缺獲利傳導' });
    }

    const majorGaps = [];
    if (valuation === 0 && (direction.valuation?.comparable !== true || numberOrNull(direction.valuation?.baseUpsidePct) === null || !['anchored', 'research'].includes(direction.valuation?.multipleQuality))) majorGaps.push('缺同窗估值');
    if (catalyst.event !== true) majorGaps.push('缺Q4事件');
    if (direction.valuation?.comparable === true && numberOrNull(direction.valuation?.baseUpsidePct) !== null && valuation === 0) majorGaps.push(direction.valuation.baseUpsidePct < 0 ? '基準估值低於現價' : '估值空間不足10%');
    const factorGaps = FACTORS.flatMap((factor) => {
      const item = direction.factors?.[factor];
      const status = item?.gapStatus;
      return status ? [{ factor, status, label: `${FACTOR_GAP_LABELS[status]}：${factor}`, reason: item.reason || '' }] : [];
    });
    return { ...direction, score: total, total, max: 100, breakdown, deductions, majorGaps, factorGaps };
  });
  const sorted = results.sort((a, b) => b.total - a.total || Number(a.id) - Number(b.id));
  let rank = 0;
  return sorted.map((result, index) => { if (index === 0 || result.total !== sorted[index - 1].total) rank = index + 1; return { ...result, rank }; });
}

export { FACTOR_WEIGHTS };

// A display limit must not break a tie at the last available seat.
// Callers filter eligibility first; the numeric total, never the company id,
// determines whether another eligible company shares that seat.
export function topWithTies(eligibleRows, limit = 3) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('positive integer limit required');
  if (eligibleRows.some(row => !Number.isFinite(row.total))) throw new TypeError('finite total required');
  const sorted = [...eligibleRows].sort((a, b) => b.total - a.total);
  if (sorted.length <= limit) return sorted;
  const cutoff = sorted[limit - 1].total;
  return sorted.filter(row => row.total >= cutoff);
}
