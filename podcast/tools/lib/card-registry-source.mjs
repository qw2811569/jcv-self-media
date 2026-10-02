import fs from 'node:fs'
import crypto from 'node:crypto'

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const canonical = value => `${JSON.stringify(value, null, 2)}\n`
const numberOf = episode => Number(/^ep(\d+)$/u.exec(episode)?.[1])

function scopedRegistry(registry, episode, { normalizePrevious = true } = {}) {
  const number = numberOf(episode)
  if (!Number.isSafeInteger(number) || !registry.episodes?.[episode]) throw Error(`registry 缺當集 ${episode}`)
  const episodes = Object.fromEntries(Object.entries(registry.episodes)
    .filter(([key]) => Number.isSafeInteger(numberOf(key)) && numberOf(key) <= number))
  // Publishing this episode, or rolling over to a later episode, cannot
  // retroactively change the data a finished card used to choose its roster.
  if (episodes[episode].status === 'published') {
    episodes[episode] = { ...episodes[episode], status: 'in_production' }
  }
  // Friday's preceding Wednesday can be published while Friday cards are
  // being reviewed.  That status change does not alter Friday's own identity
  // or its fixed selection inputs; all other predecessor fields remain bound.
  const previous = `ep${number - 1}`
  if (normalizePrevious && number >= 60 && episodes[episode].slot_type === 'fri'
    && episodes[previous]?.slot_type === 'wed' && episodes[previous].status === 'published') {
    episodes[previous] = { ...episodes[previous], status: 'in_production' }
  }
  return { ...registry, active_episode: episode, episodes }
}

export function scopedCardRegistrySha(file, episode) {
  return sha(canonical(scopedRegistry(JSON.parse(fs.readFileSync(file, 'utf8')), episode)))
}

// EP58 signed the entire registry before the scoped projection existed.
// Honor that exact old signature only if reconstructing the sole allowed
// transition (current episode in_production -> published, plus later episodes)
// produces the receipt's original SHA. Never rewrite the receipt or mutate
// the registry to make a review appear green.
export function legacyPublishedCardRegistrySha(file, episode, receiptSha) {
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (registry.episodes?.[episode]?.status !== 'published') return null
  const reconstructed = sha(canonical(scopedRegistry(registry, episode)))
  return reconstructed === receiptSha ? reconstructed : null
}

// A consumed research brief binds the raw registry SHA, not the card-scoped
// projection.  Permit only the exact predecessor-Wednesday publish flip when
// reconstructing that SHA; a different date, holding, episode or source still
// fails the byte comparison.  This is for EP60+ Friday post-deadline review.
export function compatibleFridayBriefRegistrySha(file, episode, receiptSha, receiptBytes = null) {
  const number = numberOf(episode)
  if (!Number.isSafeInteger(number) || number < 60) return null
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  const previous = `ep${number - 1}`
  if (registry.episodes?.[episode]?.slot_type !== 'fri'
    || registry.episodes?.[previous]?.slot_type !== 'wed'
    || registry.episodes[previous].status !== 'published') return null
  const reconstructed = scopedRegistry(registry, episode)
  const ownPublishOnly = scopedRegistry(registry, episode, { normalizePrevious: false })
  return [ownPublishOnly, reconstructed].some(candidate => {
    const bytes = Buffer.from(canonical(candidate))
    return (receiptBytes === null || bytes.length === receiptBytes) && sha(bytes) === receiptSha
  })
    ? receiptSha : null
}
