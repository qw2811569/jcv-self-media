/**
 * 條件席的 headline 空間（例如 +41.13%）在任何一個出貨面被印出來時，旁邊必須帶著
 * canonical 自己宣告的限定條件。這支模組是那條規則唯一的定義處，候選板 gate 與
 * 條件附錄 gate 共用它，免得兩邊各長一套、各自有洞。
 *
 * R43 修掉的兩個 fail-open（兩個都有雙向收據）：
 *
 * ① `qualifier_terms` 是**作者宣告**，而印裸數字的是同一個作者。R42 的版本是從
 *    canonical 機械推導限定詞並排除 headline 自己那個百分比；A 項改成宣告制時把
 *    排除一起拿掉了。於是宣告 ["41.13"]／["%"]／["1"] 都能通過「term 必須出現在
 *    space_label」（它們確實是子字串），再在每個出現點的視窗裡永遠命中——因為
 *    headline 自己就長那樣。實測：出貨板改成裸的 <b>+41.13%</b>、canonical 只改這
 *    一個欄位，board 與 appendix 兩支 gate 都 PASS。
 *
 * ② 就算擋掉 headline 自己，宣告一個**在那個版面上到處都有的詞**照樣讓規則失效。
 *    實測：把 3661 的 space_label 改成「條件+43.02%」、terms 改成 ["條件"]，
 *    canonical 失去 25 倍這個真正的限定條件，board gate 仍然全綠——因為候選板上
 *    每一個 43.02% 附近都有「條件」兩個字。
 *
 * 所以分成兩件事，各自有牙：
 *   - canonical 誠實度：`validateQualifierTerms`（宣告存在、確實在 space_label、
 *     而且不能被「代碼＋headline」的裸 sentinel 滿足）。
 *   - 出貨面誠實度：`deriveSurfaceAnchors` 從 space_label **推導**出數字與倍數
 *     anchor（不含 headline 自己），出貨面每一次印 headline 都必須帶其中之一。
 *     自由文字不再能單獨滿足出貨面，因為文字是作者當場挑的，數字與倍數不是。
 */
export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
export const renderPct = (value) => `${Number(value) >= 0 ? '+' : ''}${round2(value).toFixed(2)}%`;
export const normalizeText = (value) => String(value).replace(/\s+/g, '');

const PCT_TOKEN = /(\d+(?:\.\d+)?)(?:\s*[–—~～-]\s*(\d+(?:\.\d+)?))?\s*%/g;
const MULTIPLE_TOKEN = /(\d+(?:\.\d+)?)\s*倍/g;
export const pctValues = (text) => [...String(text).matchAll(PCT_TOKEN)]
  .flatMap((match) => [match[1], match[2]])
  .filter(Boolean)
  .map((value) => round2(parseFloat(value)));
export const multipleTokens = (text) => [...new Set([...String(text).matchAll(MULTIPLE_TOKEN)].map((m) => m[1]))];

/** canonical 自己寫出來的完整數字 token（space_label ＋ condition）。 */
const NUMERIC_TOKEN = /\d+(?:\.\d+)?/g;
export const numericTokens = (...texts) => String(texts.filter(Boolean).join(' ')).match(NUMERIC_TOKEN) || [];

/** 這一列的最裸的一行：只有代碼和 headline。任何 term 被它滿足就等於零鑑別力。 */
export const bareSentinel = (code, spacePct) => `${code} ${renderPct(spacePct)}`;

/**
 * canonical 誠實度。宣告不存在、憑空造、或被裸 sentinel 滿足，三種都 throw。
 */
export const validateQualifierTerms = ({label, code, spacePct, spaceLabel, terms}) => {
  if (!terms.length) {
    throw new Error(`${label}: ${code} has no canonical qualifier_terms; declare the baseline, range or multiple assumption in the source row`);
  }
  const missing = terms.filter((term) => !String(spaceLabel).includes(term));
  if (missing.length) {
    throw new Error(`${label}: ${code} qualifier_terms are not present in space_label: ${missing.join(', ')}`);
  }
  const sentinel = normalizeText(bareSentinel(code, spacePct));
  const toothless = terms.filter((term) => sentinel.includes(normalizeText(term)));
  if (toothless.length) {
    throw new Error(`${label}: ${code} qualifier_terms ${toothless.join(', ')} are already satisfied by a bare "${bareSentinel(code, spacePct)}" row, so they cannot tell a qualified print from a naked one; declare a term the headline itself does not contain`);
  }
  return terms;
};

/**
 * R44：`surface_anchor_terms` 是 R43 之後新開的欄位，它讓作者可以直接宣告一段
 * 自由文字當出貨面 anchor——而那正好是 R43 §2 反駁①② 關掉的那個 class 第二次
 * 從新的門走回來。實測（R44 收據）：2344 只要把這個欄位改成 ["39.30"]（headline
 * 自己）或 ["%"]，check-conditional-surface.mjs 就 exit 0 全綠。
 *
 * 鐵律 16：同一 semantic class 第二次穿過修法＝重審模型，不是再加一條窄 gate。
 * 所以這個欄位改成 fail-closed 的三條，全部可反證：
 *   (a) 必須帶數字——純文字（"%"、"條件"、"元"）沒有鑑別力；
 *   (b) 數字必須是 canonical 自己（space_label／condition）已經寫出來的**完整
 *       token**——出處不能只存在於它要稽核的那個出貨面，否則是循環論證；
 *   (c) 不得被「代碼＋headline」的裸 sentinel 滿足——那等於 anchor 就是 headline。
 *
 * ⚠ (b) 只放寬**宣告**的允許來源，不放寬 anchor 的判定。R43 記過一條相反的教訓：
 *   一旦允許從較寬的 condition 直接取限定詞去比對出貨面，bare-summary-sentence 那
 *   支 mutant 就會復活。這兩件事長得很像，差別是——這裡 anchor 仍然必須是那個
 *   literal 本身出現在出貨區塊裡；condition 只決定「這個宣告可不可以存在」。把它
 *   讀成「condition 裡的每個數字都算 anchor」會把鑑別力歸零。
 */
export const validateSurfaceAnchorTerms = ({label, code, spacePct, spaceLabel, condition, terms}) => {
  if (!terms.length) return [];
  const sentinel = normalizeText(bareSentinel(code, spacePct));
  const sourced = new Set(numericTokens(spaceLabel, condition));
  for (const term of terms) {
    const digits = numericTokens(term);
    if (!digits.length) {
      throw new Error(`${label}: ${code} surface_anchor_terms "${term}" carries no number; free text is chosen by the same author who prints the bare headline, so it cannot anchor a shipped surface`);
    }
    const unsourced = digits.filter((digit) => !sourced.has(digit));
    if (unsourced.length) {
      throw new Error(`${label}: ${code} surface_anchor_terms "${term}" states ${unsourced.join(', ')}, which canonical never records in space_label or condition; an anchor whose only source is the surface it audits proves nothing — record the assumption in the source row first`);
    }
    if (digits.every((digit) => sentinel.includes(digit))) {
      throw new Error(`${label}: ${code} surface_anchor_terms "${term}" is already satisfied by a bare "${bareSentinel(code, spacePct)}" row, so it cannot tell a qualified print from a naked one`);
    }
  }
  return terms;
};

/**
 * 出貨面 anchor：從 space_label 推導的「不是 headline 自己」的百分比，加上
 * space_pct_high，加上 space_label 裡宣告的倍數假設。推不出任何一個就 fail closed
 * ——那代表 canonical 根本沒有把這個數字的成立條件寫成可比對的東西。
 */
export const deriveSurfaceAnchors = ({label, code, spacePct, spacePctHigh, spaceLabel, surfaceAnchorTerms = []}) => {
  const head = round2(spacePct);
  const numbers = [...new Set([
    ...pctValues(spaceLabel).filter((value) => Math.abs(value - head) > 0.005),
    ...(spacePctHigh === null || spacePctHigh === undefined ? [] : [round2(spacePctHigh)]),
  ])].filter((value) => Math.abs(value - head) > 0.005);
  const multiples = multipleTokens(spaceLabel);
  const literals = [...new Set(surfaceAnchorTerms.map(String).map((value) => value.trim()).filter(Boolean))];
  if (numbers.length + multiples.length + literals.length === 0) {
    throw new Error(`${label}: ${code} space_label "${spaceLabel}" yields no numeric or multiple anchor besides ${renderPct(spacePct)}; a free-text qualifier alone cannot bind a shipped surface, so declare the baseline, the range end or the multiple assumption`);
  }
  return {numbers, multiples, literals};
};

/** 一段出貨文字是否帶著上面推導出來的其中一個 anchor。 */
export const anchorPresent = (text, {numbers, multiples, literals = []}) => {
  const seen = pctValues(text);
  if (numbers.some((value) => seen.some((found) => Math.abs(found - value) <= 0.005))) return true;
  if (multiples.some((token) => new RegExp(`${token.replace('.', '\\.')}\\s*倍`).test(String(text)))) return true;
  return literals.some((literal) => normalizeText(text).includes(normalizeText(literal)));
};

/**
 * 固定情境列的完整 anchor。這和 range anchor 不同：固定情境不能只帶其中
 * 一個數字，必須同時留下條件文字、轉換假設、EPS、倍數、條件價與基準價，
 * 才能證明出貨面沒有把另一列的 39.30% 借來當限定條件。
 */
export const fixedScenarioPresent = (text, {phrases = [], numbers = [], multiples = []}) => {
  const valueTokens = numericTokens(text).map((value) => Number(value));
  const normalized = normalizeText(text);
  if (!phrases.every((phrase) => normalized.includes(normalizeText(phrase)))) return false;
  if (!numbers.every((value) => valueTokens.some((found) => Math.abs(found - Number(value)) <= 0.005))) return false;
  return multiples.every((token) => {
    const escaped = String(token).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');
    return new RegExp(`(?:×|x)\\s*${escaped}(?:\\s*倍)?|${escaped}\\s*倍`, 'i').test(String(text));
  });
};

export const describeAnchors = ({numbers, multiples, literals = []}) => [
  ...numbers.map((value) => `${value.toFixed(2)}%`),
  ...multiples.map((token) => `${token}倍`),
  ...literals,
].join(' / ');
