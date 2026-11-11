import {topWithTies} from './score-engine.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreDirections } from './score-engine.mjs';

const full = (id, overrides = {}) => ({ id, representativeStock: 'TEST', factors: Object.fromEntries(['轉','缺','漲','財'].map((key) => [key, { level: 1, reason: '具名已發生', sources: ['frozen'] }])), valuation: { baseUpsidePct: 40, comparable: true, multipleQuality: 'anchored', sources: ['frozen'] }, catalyst: { event: true, dated: true, profitLink: true, sources: ['frozen'] }, chips: { datedBuying: true, concentration: true }, ...overrides });

test('100 分封頂，支援 array 與 {directions}', () => {
  const [result] = scoreDirections({ directions: [full('1')] });
  assert.equal(result.total, 100);
  assert.equal(result.max, 100);
  assert.deepEqual(scoreDirections([full('1')]).map((x) => x.total), [100]);
});

test('unknown level 拒絕，level 0 只產生一筆 deduction', () => {
  assert.throws(() => scoreDirections([full('1', { factors: { ...full('1').factors, 轉: { level: 'unknown', reason: '待驗', sources: [] } } })]), /level must be/);
  const result = scoreDirections([full('1', { factors: { ...full('1').factors, 轉: { level: 0, reason: '待驗', sources: [] } } })])[0];
  assert.equal(result.breakdown['轉'], 0);
  assert.equal(result.deductions.filter((x) => x.key === '轉').length, 1);
});

test('因子缺口依明確狀態標示，不改分數或重大估值門檻', () => {
  const row = scoreDirections([full('1', { factors: { ...full('1').factors,
    缺: { level: 0, reason: '缺同規格供需數據', sources: [], gapStatus: 'pending' },
    漲: { level: 0, reason: '採購壓價', sources: [], gapStatus: 'opposing' },
    財: { level: 0.5, reason: '外部報導展望', sources: ['frozen'], gapStatus: 'outlook' },
  } })])[0];
  assert.deepEqual(row.factorGaps.map(item => item.label), ['待驗：缺', '反向：漲', '展望待驗：財']);
  assert.equal(row.breakdown['缺'], 0);
  assert.equal(row.breakdown['漲'], 0);
  assert.equal(row.breakdown['財'], 5);
  assert.equal(row.total, 65);
  assert.throws(() => scoreDirections([full('2', { factors: { ...full('2').factors, 漲: { level: 1, reason: '已發生', sources: ['frozen'], gapStatus: 'pending' } } })]), /gapStatus must be/);
});

test('估值採基準 upside，未比較或負值不採樂觀條件', () => {
  const results = scoreDirections([
    full('1', { valuation: { baseUpsidePct: 9, comparable: true, multipleQuality: 'anchored', sources: ['frozen'] } }),
    full('2', { valuation: { baseUpsidePct: 99, comparable: true, multipleQuality: 'research', sources: ['frozen'] } }),
    full('4', { valuation: { baseUpsidePct: 99, comparable: true, multipleQuality: 'anchored', sources: ['frozen'] } }),
  ]);
  const negative = results.find((x) => x.id === '1');
  const optimistic = results.find((x) => x.id === '2');
  const anchored = results.find((x) => x.id === '4');
  assert.equal(negative.breakdown.valuation, 0);
  assert.equal(optimistic.breakdown.valuation, 16);
  assert.equal(anchored.breakdown.valuation, 20);
  assert.equal(anchored.breakdown.valuation - optimistic.breakdown.valuation, 4, '同空間下研究倍數必須比外部錨定倍數多扣4分');
  assert.deepEqual(negative.majorGaps, ['估值空間不足10%']);
  const below = scoreDirections([full('3', { valuation: { baseUpsidePct: -27.39, comparable: true, multipleQuality: 'research', sources: ['frozen'] } })])[0];
  assert.equal(below.breakdown.valuation, 0);
  assert.deepEqual(below.majorGaps, ['基準估值低於現價']);
  assert.equal(below.deductions.find(x=>x.key==='valuation').reason, '基準估值已低於現價');
});

test('同分以 id 排序且可重現', () => {
  const input = [full('10'), full('2')];
  assert.deepEqual(scoreDirections(input).map((x) => x.id), ['2', '10']);
  assert.deepEqual(scoreDirections(input).map((x) => x.rank), [1, 1]);
  assert.deepEqual(scoreDirections(input), scoreDirections(input));
});

test('level>0 或 true 缺 source 必拒絕', () => {
  assert.throws(() => scoreDirections([full('1', { factors: { ...full('1').factors, 缺: { level: 0.5, reason: '外部報導', sources: [] } } })]), /requires sources/);
  assert.throws(() => scoreDirections([full('1', { factors: { ...full('1').factors, 缺: { level: 0.25, reason: '錯誤 level', sources: ['frozen'] } } })]), /level must be/);
  assert.throws(() => scoreDirections([full('1', { catalyst: { event: false, dated: true, profitLink: false, sources: ['frozen'] } })]), /event=false/);
  assert.throws(() => scoreDirections([full('1', { valuation: { baseUpsidePct: 40, comparable: true, multipleQuality: 'anchored', sources: [] } })]), /valuation positive score requires sources/);
  assert.throws(() => scoreDirections([full('1'), full('1')]), /duplicate/);
});

test('缺Q4事件與缺同窗估值各自標 major gap，且不重複扣分', () => {
  const [result] = scoreDirections([full('1', { valuation: { baseUpsidePct: 35, comparable: false, multipleQuality: 'anchored', sources: ['frozen'] }, catalyst: { event: false, dated: false, profitLink: false, sources: [] } })]);
  assert.deepEqual(result.majorGaps, ['缺同窗估值', '缺Q4事件']);
  assert.equal(result.deductions.filter((x) => x.key === 'catalyst.event').length, 1);
  assert.equal(result.deductions.filter((x) => x.key === 'valuation').length, 1);
});

test('各組合總分與扣分合計固定為100', () => {
  for (const row of [
    full('1', { factors: { 轉: { level: 0, reason: '待驗', sources: [] }, 缺: { level: 0.5, reason: '展望', sources: ['frozen'] }, 漲: { level: 0, reason: '待驗', sources: [] }, 財: { level: 1, reason: '已發生', sources: ['frozen'] } }, valuation: { baseUpsidePct: 15, comparable: true, multipleQuality: 'research', sources: ['frozen'] }, catalyst: { event: true, dated: false, profitLink: false, sources: ['frozen'] } }),
    full('2', { valuation: { baseUpsidePct: 5, comparable: true, multipleQuality: 'anchored', sources: ['frozen'] }, catalyst: { event: false, dated: false, profitLink: false, sources: [] } }),
  ]) {
    const result = scoreDirections([row])[0];
    assert.equal(result.total + result.deductions.reduce((sum, item) => sum + item.points, 0), 100);
  }
});

test('priority display retains all companies tied at the third seat', () => {
  const rows = [{id:5,total:66},{id:2,total:56},{id:1,total:54},{id:6,total:54},{id:3,total:42}];
  assert.deepEqual(topWithTies(rows).map(x=>x.id),[5,2,1,6]);
  assert.deepEqual(topWithTies([...rows].reverse()).map(x=>x.id),[5,2,6,1]);
  assert.equal(rows.length,5);
  assert.deepEqual(topWithTies([]),[]);
  assert.throws(()=>topWithTies(rows,0),/positive integer/);
});
