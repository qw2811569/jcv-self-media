// 這兩支測試從 portfolio-dashboard 搬來時用 vitest，本 repo 沒有它，所以搬完就沒再跑過。
// 斷言只用到下面幾個，用 node:assert 補上即可，不為兩支測試多裝一套 runner。
import assert from 'node:assert/strict'

export function expect(actual, message) {
  const build = (wanted) => ({
    toBe: (value) => assert.equal(Object.is(actual, value), wanted, message ?? `${JSON.stringify(actual)} vs ${JSON.stringify(value)}`),
    toEqual: (value) => (wanted ? assert.deepEqual(actual, value, message) : assert.notDeepEqual(actual, value, message)),
    toContain: (value) => assert.equal(actual.includes(value), wanted, message ?? `${JSON.stringify(actual)} 有沒有 ${JSON.stringify(value)}`),
    toMatch: (pattern) => (wanted ? assert.match(actual, pattern, message) : assert.doesNotMatch(actual, pattern, message)),
    toHaveLength: (value) => assert.equal(actual.length === value, wanted, message ?? `length ${actual.length} vs ${value}`),
    toBeDefined: () => assert.equal(actual !== undefined, wanted, message),
    toBeGreaterThan: (value) => assert.equal(actual > value, wanted, message ?? `${actual} > ${value}`),
  })
  return { ...build(true), not: build(false) }
}
