// 每週對帳單的來源欄正規化。
// tracking-universe 一列可以同時屬於多個來源；group 只決定顯示位置，
// source_memberships 才保留完整來源，避免去重時把第二來源吃掉。

const SOURCE_KEYS = new Set(['overlap', 'a-grade', 'guc-chain'])

export function sourceMemberships(source) {
  const text = String(source ?? '').trim()
  const memberships = []
  if (text.includes('真重疊')) memberships.push('overlap')
  if (/A\s*級/.test(text)) memberships.push('a-grade')
  if (text.includes('創意圖卡')) memberships.push('guc-chain')
  if (!memberships.length) throw new Error(`未知對帳單來源：${JSON.stringify(text)}`)
  return memberships
}

export function validateSourceMemberships(memberships) {
  if (!Array.isArray(memberships) || !memberships.length) {
    throw new Error(`source_memberships 必須是非空 array：${JSON.stringify(memberships)}`)
  }
  if (new Set(memberships).size !== memberships.length) {
    throw new Error(`source_memberships 不得重複：${memberships.join(',')}`)
  }
  const unknown = memberships.filter((key) => !SOURCE_KEYS.has(key))
  if (unknown.length) throw new Error(`未知 source_memberships：${unknown.join(',')}`)
  return memberships
}

export function sourceTag(memberships) {
  validateSourceMemberships(memberships)
  if (memberships.length === 1) return ''
  const keys = new Set(memberships)
  if (keys.size === 2 && keys.has('overlap') && keys.has('a-grade')) {
    return '真重疊｜A級'
  }
  throw new Error(`多來源組合沒有公開 tag：${memberships.join(',')}`)
}
