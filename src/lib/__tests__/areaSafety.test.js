import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { describeNoAdvisory, feedAnswered } from '../areaSafety.js'

describe('Area safety wording', () => {
  it('shows the green card only after a completed check', () => {
    assert.equal(describeNoAdvisory('SAFE').variant, 'safe')
    for (const level of ['LOCATION_REQUIRED', 'NO_DATA', 'WATCH', undefined, null]) {
      const card = describeNoAdvisory(level)
      assert.equal(card.variant, 'neutral', `${level} must not look clear`)
      assert.match(card.headline, /can't/)
    }
  })

  it('does not count a failed feed as an empty one', () => {
    assert.equal(feedAnswered({ status: 'fulfilled', value: { success: true, data: [] } }), true)
    assert.equal(feedAnswered({ status: 'fulfilled', value: { success: false, data: [] } }), false)
    assert.equal(feedAnswered({ status: 'rejected' }), false)
    assert.equal(feedAnswered(undefined), false)
  })
})
