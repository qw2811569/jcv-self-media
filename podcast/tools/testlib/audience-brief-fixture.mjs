import fs from 'node:fs'
import path from 'node:path'

// 假主筆用：只從 author job 真的送出的 prompt 取程式算值，組一份能過 canonical validator 的受眾 brief。
// 值不從 promote-audience-brief.mjs 另算——那等於拿被測值當 expected，prompt 漏印或印錯時照樣綠。
export const CANONICAL_METHOD_DOCS = Object.freeze({
  'audience-and-tone.md': '# 受眾與口吻\n\nCANONICAL · v3.1\n',
  'voice-profile-奎叔.md': '# 奎叔 voice fixture\n',
  'card-format-system.md': '# 卡面系統 fixture\n',
})

// 照 prompt 指示做：role＋SHA 從 prompt 抄，rel 去當集 method-snapshots manifest 找同 role 的 source_path。
export function audienceValuesFromPrompt(prompt, { root, episode }) {
  const version = /audience_version="([^"]+)"/u.exec(prompt)?.[1]
  const refLine = /canonical_refs 依序 \d+ 筆 \{rel, sha256\}：([^\n]+?)，rel 填/u.exec(prompt)?.[1]
  const scopes = /carousel_scopes 恰好宣告 (.+?) 各一筆/u.exec(prompt)?.[1]
  const label = /episode="(EP\d+)"/u.exec(prompt)?.[1]
  if (!version || !refLine || !scopes || !label) return null
  const manifest = JSON.parse(fs.readFileSync(path.join(root, episode, 'cowork/method-snapshots/manifest.json'), 'utf8'))
  const sourceOf = role => manifest.inputs.find(input => input.role === role)?.source_path ?? null
  return {
    episode_label: label,
    audience_version: version,
    canonical_refs: [...refLine.matchAll(/([a-z_]+) sha256=([0-9a-f]{64})/gu)].map(([, role, sha256]) => ({ rel: sourceOf(role), sha256 })),
    carousel_scopes: [...scopes.matchAll(/「([^」]+)」/gu)].map(match => match[1]),
  }
}

export function audienceBriefFromValues(values, { episode, checkpoint = '2026-10-07(Wed) 月營收公布後對帳' } = {}) {
  const researchPack = `${episode}/cowork/staged/research-pack.md`
  return {
    schema_version: 'audience-brief/v1',
    episode: values.episode_label,
    audience_version: values.audience_version,
    canonical_refs: values.canonical_refs,
    primary_entry_state: 'newcomer',
    secondary_entry_state: 'loyal',
    planned_outputs: ['podcast', 'carousel'],
    carousel_scopes: values.carousel_scopes.map(scope => scope === '本週族群榜'
      ? {
        scope, audience_binding: 'override',
        named_subject: '本週最強與最弱族群',
        current_conflict: '族群輪動快，單日強弱不等於趨勢',
        stock_or_financial_payoff: '族群強弱排序決定下週先看哪一群',
        next_public_checkpoint: checkpoint,
      }
      : { scope, audience_binding: 'episode' }),
    content_job_primary: '交付判讀',
    content_job_secondary: ['定位'],
    named_subject: 'AI 伺服器供應鏈的交期',
    current_conflict: '訂單能見度與股價位置互相拉扯',
    one_sentence_answer: '先看交期與毛利，再決定追蹤順序。',
    minimum_context_for_newcomer: '伺服器分成板卡、整機與機櫃三層，交期卡在哪一層決定誰先受惠。',
    evidence: [
      { claim: '研究包列出交期證據', source: `${researchPack}#主張` },
      { claim: '研究包列出最強反證', source: `${researchPack}#反證` },
    ],
    stock_or_financial_payoff: '毛利率變化決定能否維持目前定價',
    next_public_checkpoint: '2026-10-07(Wed) 月營收公布',
    conditional_topics: {
      performance: {
        applies: false, not_applicable_reason: '本集不談追蹤清單成績',
        denominator: null, basis: null, tracking_vs_holdings_boundary: null,
      },
      valuation: {
        applies: false, not_applicable_reason: '本集不談價格高低',
        as_of: null, method_by_subject: null, financial_quality_check: null, post_snapshot_evidence: null,
      },
    },
    audience_evidence: {
      observed_facts: ['上集留言多問交期'],
      inferences: ['INFERRED 新聽眾需要三層分工背景'],
      unknowns: ['UNKNOWN 圖卡轉換率'],
      forbidden_inferences: ['不推論聽眾個人持股'],
    },
    measurement: { hypothesis: '交期框架提高完聽', primary_metric: '完聽率' },
  }
}

export const briefBytes = brief => `${JSON.stringify(brief, null, 2)}\n`
