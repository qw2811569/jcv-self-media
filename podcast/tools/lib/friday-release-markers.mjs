// EP60+ 週五發行的共用常數。prepare-friday-release（唯一 writer）與
// check-card-process 的 --release-rebind（升格後改綁製程收據）必須對同一組
// marker 與收據路徑下判斷；放在這支零依賴 lib，避免 gate 為了讀常數而載入整個 producer。
export const FIRST_GENERIC_RELEASE_EPISODE = 60
export const RELEASE_RECEIPT = 'friday-release.jsonl'
export const DRAFT_MARKER = 'data-draft="true" data-release-ready="false"'
export const releaseMarker = (issueDate) => `data-draft="false" data-release-ready="true" data-issued-at="${issueDate}"`
