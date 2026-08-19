function tableCells(line) {
  return line
    .trim()
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split('|')
    .map((cell) => cell.trim())
}

function canonicalId(value) {
  return value.replaceAll('`', '').trim()
}

export function parseCardFamilyCoverContracts(markdown) {
  const lines = String(markdown).split(/\r?\n/u)
  const headerIndex = lines.findIndex((line) => {
    if (!line.trim().startsWith('|')) return false
    const cells = tableCells(line)
    return cells.includes('canonical') && cells.includes('產出')
  })
  if (headerIndex === -1) throw new Error('card-format-system 家族表缺 canonical／產出欄')

  const headers = tableCells(lines[headerIndex])
  const canonicalIndex = headers.indexOf('canonical')
  const chineseIndex = headers.indexOf('中文')
  const outputIndex = headers.indexOf('產出')
  if (chineseIndex === -1) throw new Error('card-format-system 家族表缺中文欄')
  const divider = lines[headerIndex + 1] ?? ''
  if (!tableCells(divider).every((cell) => /^:?-{3,}:?$/u.test(cell))) {
    throw new Error('card-format-system 家族表分隔列格式錯誤')
  }

  const contracts = new Map()
  for (const line of lines.slice(headerIndex + 2)) {
    if (!line.trim().startsWith('|')) break
    const cells = tableCells(line)
    if (cells.length !== headers.length) throw new Error(`card-format-system 家族表欄位數錯誤：${line.trim()}`)
    const id = canonicalId(cells[canonicalIndex])
    if (!id) throw new Error('card-format-system 家族表有空 canonical id')
    if (contracts.has(id)) throw new Error(`card-format-system 家族表 canonical 重複：${id}`)
    const output = cells[outputIndex]
    const coverMatch = output.match(/(\d+)\s*封面/u)
    if (output.includes('封面') && !coverMatch) {
      throw new Error(`card-format-system 家族表封面數無法解析：${id}｜${output}`)
    }
    contracts.set(id, {
      canonical: id,
      label: cells[chineseIndex],
      output,
      requiredCoverCount: coverMatch ? Number(coverMatch[1]) : 0,
    })
  }
  if (contracts.size === 0) throw new Error('card-format-system 家族表沒有資料列')
  return contracts
}

function normalizeRelativePath(value) {
  return String(value ?? '').replaceAll('\\', '/').replace(/^\.\//u, '')
}

export function manifestFamilyForHtml(markdown, manifest, htmlRelativePath) {
  const contracts = parseCardFamilyCoverContracts(markdown)
  const wanted = normalizeRelativePath(htmlRelativePath)
  const matches = []
  for (const [family, descriptor] of Object.entries(manifest?.artifacts ?? {})) {
    if (!contracts.has(family) || !descriptor || typeof descriptor !== 'object') continue
    if (normalizeRelativePath(descriptor.html) === wanted) matches.push(family)
  }
  if (matches.length > 1) throw new Error(`deliverables.json 有多個 family 指向同一 HTML：${matches.join('、')}`)
  return matches[0] ?? null
}

export function resolveCardFamily({ markdown, manifestFamily, hasDeclaration, declaredFamily }) {
  const errors = []
  if (manifestFamily) {
    coverRequirementForFamily(markdown, manifestFamily)
    if (!hasDeclaration) {
      errors.push(`deliverables.json 宣告 ${manifestFamily}，HTML 卻缺 data-card-family`)
    } else if (!String(declaredFamily ?? '').trim()) {
      errors.push('HTML data-card-family 不得空白')
    } else if (String(declaredFamily).trim() !== manifestFamily) {
      errors.push(`HTML data-card-family「${declaredFamily}」與 deliverables.json「${manifestFamily}」不一致`)
    }
    return { family: manifestFamily, errors }
  }
  return { family: hasDeclaration ? String(declaredFamily ?? '') : null, errors }
}

export function coverRequirementForFamily(markdown, family) {
  const id = String(family ?? '').trim()
  if (!id) throw new Error('HTML data-card-family 不得空白')
  const contract = parseCardFamilyCoverContracts(markdown).get(id)
  if (!contract) throw new Error(`data-card-family「${id}」不在 card-format-system 家族表`)
  return contract
}

export function cardFamilyCoverCountError(markdown, family, actualCoverCount) {
  const contract = coverRequirementForFamily(markdown, family)
  if (!Number.isInteger(actualCoverCount) || actualCoverCount < 0) {
    throw new Error(`cover count 不合法：${actualCoverCount}`)
  }
  if (actualCoverCount === contract.requiredCoverCount) return null
  return `${family} 依 card-format-system「${contract.output}」必須有 ${contract.requiredCoverCount} 張封面，實際 ${actualCoverCount} 張`
}
