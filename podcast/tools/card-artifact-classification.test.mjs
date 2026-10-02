import assert from 'node:assert/strict'
import test from 'node:test'

import { isCarouselArtifactRel } from './lib/audience-tone-contract.mjs'

test('episode card HTML and image are carousel artifacts', () => {
  assert.equal(isCarouselArtifactRel('每週台股大小事/EP50-每週台股大小事.html'), true)
  assert.equal(isCarouselArtifactRel('每週台股大小事/EP50-每週台股大小事-01-cover.png'), true)
})

test('editorial intake source pages are evidence, not carousel artifacts', () => {
  assert.equal(isCarouselArtifactRel('editorial-intake-sources/late-start/mops-conferences-sii-202608.html'), false)
  assert.equal(isCarouselArtifactRel('.editorial-intake-staging/raw/provider-page.htm'), false)
  assert.equal(isCarouselArtifactRel('.editorial-intake-staging\\raw\\provider-page.jpg'), false)
  assert.equal(isCarouselArtifactRel('每週台股大小事/sources/twse-holiday-2026.html'), false)
  assert.equal(isCarouselArtifactRel('每週台股大小事\\sources\\mops-original.htm'), false)
  assert.equal(isCarouselArtifactRel('每週台股大小事/source-summary.html'), true)
})

test('non-card files remain outside carousel discovery', () => {
  assert.equal(isCarouselArtifactRel('research.md'), false)
  assert.equal(isCarouselArtifactRel('market-pack.json'), false)
})
