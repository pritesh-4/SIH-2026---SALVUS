import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { describeArea, feedAnswered } from '../areaSafety.js'

describe('Area safety wording', () => {
  it('says "no known hazards" only after a completed check that found none', () => {
    assert.equal(describeArea('SAFE').tone, 'safe')
    for (const level of ['LOCATION_REQUIRED', 'NO_DATA', undefined, null]) {
      const area = describeArea(level)
      assert.equal(area.tone, 'neutral', `${level} must not look clear`)
      assert.match(area.sentence, /don’t|can’t/)
    }
  })

  it('names the hazard, and never calls an area safe while one is listed', () => {
    const flood = { title: 'River flood', recommended_action: 'Move to a higher floor.' }
    assert.deepEqual(describeArea('CRITICAL', flood), {
      tone: 'critical',
      sentence: 'Danger near you: River flood',
      detail: 'Move to a higher floor.',
    })
    assert.equal(describeArea('SAFE', flood).tone, 'neutral')
    assert.match(describeArea('SAFE', flood).sentence, /River flood/)
  })

  it('does not count a failed feed as an empty one', () => {
    assert.equal(feedAnswered({ status: 'fulfilled', value: { success: true, data: [] } }), true)
    assert.equal(feedAnswered({ status: 'fulfilled', value: { success: false, data: [] } }), false)
    assert.equal(feedAnswered({ status: 'rejected' }), false)
    assert.equal(feedAnswered(undefined), false)
  })
})
