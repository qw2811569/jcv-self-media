const EXPECTED_PALETTE = {
  '--cream': '#F4EEE1',
  '--ink': '#23201B',
  '--orange': '#F0501C',
  '--micro': '#A99A86',
  '--gloss': '#6F665B',
  '--line': '#D8CDBA',
}

const LOCKED_RULES = {
  '.card': {
    width: '1080px',
    height: '1080px',
    padding: '52px 64px 48px',
    background: 'var(--cream)',
    color: 'var(--ink)',
  },
  '.card.dark': {
    background: 'var(--ink)',
    color: 'var(--cream)',
  },
  '.cover-card h1': {
    'font-size': '168px',
    'letter-spacing': '8px',
    'font-weight': '900',
  },
  '.date': {
    'font-size': '52px',
  },
  '.event-card h1': {
    'font-size': '64px',
    'line-height': '1.18',
    'letter-spacing': '8px',
    'font-weight': '900',
  },
  '.latin-run': {
    'letter-spacing': '.5px',
    'white-space': 'nowrap',
  },
  '.fact': {
    'font-size': '27px',
    'line-height': '1.5',
  },
  '.watch': {
    'font-size': '37px',
    'line-height': '1.42',
    'font-weight': '900',
  },
  'html[data-series="weekly-event-review"] .event-card .detail-text': {
    'font-size': '28px',
    'line-height': '1.28',
  },
  'html[data-series="weekly-event-review"] .detail.stance': {
    'box-shadow': 'inset 8px 0 0 var(--orange)',
  },
  '.series-tag': {
    'font-size': '19px',
  },
  '.time': {
    'font-size': '21px',
  },
  '.top': {
    'font-size': '16px',
  },
  '.foot': {
    'font-size': '13px',
  },
  '.cover-watermark': {
    color: 'var(--ink)',
    opacity: '.045',
    'letter-spacing': '16px',
  },
}

function declarations(body) {
  return Object.fromEntries(body
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const index = entry.indexOf(':')
      return index === -1 ? [entry, ''] : [entry.slice(0, index).trim(), entry.slice(index + 1).trim()]
    }))
}

function cssRules(style) {
  const rules = []
  for (const match of style.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    const selector = match[1].trim()
    if (selector.startsWith('@')) continue
    rules.push({ selector, declarations: declarations(match[2]) })
  }
  return rules
}

export function weeklyTaiwanWatchVisualLockErrors(html) {
  const errors = []
  const styleMatch = String(html).match(/<style>([\s\S]*?)<\/style>/u)
  if (!styleMatch) return ['缺少唯一 inline style，無法驗 visual LOCK']
  const style = styleMatch[1]
  const rules = cssRules(style)

  const sections = [...String(html).matchAll(/<section class="([^"]*\bcard\b[^"]*)" data-role="([^"]+)"/gu)]
    .map((match) => ({ classes: match[1].split(/\s+/u), role: match[2] }))
  if (sections.length < 4 || sections.length > 9) {
    errors.push(`visual LOCK 卡數必須介於 4 至 9，現在 ${sections.length}`)
  } else {
    if (sections[0].role !== 'cover') errors.push(`visual LOCK 第 1 張 role 必須 cover，目前 ${sections[0].role}`)
    if (new Set(sections.map((section) => section.role)).size !== sections.length) {
      errors.push('visual LOCK role 不得重複')
    }
    for (const [index, actual] of sections.entries()) {
      const expectedDark = index === sections.length - 1
      const actualDark = actual.classes.includes('dark')
      if (actualDark !== expectedDark) {
        errors.push(`visual LOCK 第 ${index + 1} 張深淺錯誤，必須 ${expectedDark ? '深' : '淺'}`)
      }
    }
  }

  const roots = rules.filter((rule) => rule.selector === ':root')
  if (roots.length !== 1) {
    errors.push(`visual LOCK 必須恰好一個 :root 色票，目前 ${roots.length}`)
  } else {
    const palette = roots[0].declarations
    const actualKeys = Object.keys(palette).sort()
    const expectedKeys = Object.keys(EXPECTED_PALETTE).sort()
    if (actualKeys.join('|') !== expectedKeys.join('|')) {
      errors.push(`visual LOCK 色票變數必須 exact equality：${expectedKeys.join('、')}`)
    }
    for (const [name, value] of Object.entries(EXPECTED_PALETTE)) {
      if (palette[name]?.toUpperCase() !== value) {
        errors.push(`visual LOCK ${name} 必須 ${value}，目前 ${palette[name] ?? '缺少'}`)
      }
    }
  }

  const hexes = [...new Set([...style.matchAll(/#[0-9A-Fa-f]{3,8}\b/gu)].map((match) => match[0].toUpperCase()))]
  const expectedHexes = Object.values(EXPECTED_PALETTE).sort()
  if (hexes.sort().join('|') !== expectedHexes.join('|')) {
    errors.push(`visual LOCK 色碼集合漂移：${hexes.join('、')}`)
  }
  if (/(?:rgb|hsl|hwb|lab|lch|oklch|color|linear-gradient|radial-gradient)\s*\(/iu.test(style)) {
    errors.push('visual LOCK 禁止另用色彩函式或 gradient')
  }
  if (/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-[a-z-]+)?)\s*:\s*(?!var\(--)[a-z]+\b/imu.test(style)) {
    errors.push('visual LOCK 顏色只能引用受控 CSS 變數')
  }

  for (const [selector, expectedDeclarations] of Object.entries(LOCKED_RULES)) {
    const exact = rules.filter((rule) => rule.selector === selector)
    if (exact.length !== 1) {
      errors.push(`visual LOCK ${selector} 的受控樣式必須只宣告一次`)
      continue
    }
    for (const [property, expected] of Object.entries(expectedDeclarations)) {
      const actual = exact[0].declarations[property]
      if (actual !== expected) {
        errors.push(`visual LOCK ${selector} ${property} 必須 ${expected}，目前 ${actual ?? '缺少'}`)
      }
    }
  }
  return errors
}

export function assertWeeklyTaiwanWatchVisualLock(html) {
  const errors = weeklyTaiwanWatchVisualLockErrors(html)
  if (errors.length) throw new Error(errors.join('；'))
}
