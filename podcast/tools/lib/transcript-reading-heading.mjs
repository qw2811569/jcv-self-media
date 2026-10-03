// 保留歷史 heading；閱讀投影不捏造轉錄日期或錄音母帶身分。
export function isCanonicalTranscriptHeading(heading) {
  return /^逐字稿（真集錄音 · \d{4}-\d{2}-\d{2} 轉錄 · 含 \d+ 支短影音標記.*）$/u.test(heading) ||
    /^逐字稿（(?:正式上架音檔，非錄音母帶|來源音檔身分未確認) · 含 \d+ 支短影音標記 · ASR 初稿未聽校）$/u.test(heading)
}
