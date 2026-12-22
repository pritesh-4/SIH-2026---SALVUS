import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { escapeHtml, incidentTone, pinHtml, popupHtml } from '../mapMarkers.js'

describe('Map markers', () => {
  it('never lets report text become HTML in a popup', () => {
    const html = popupHtml('<img src=x onerror=alert(1)>', ['"><script>steal()</script>', null])
    assert.doesNotMatch(html, /<img|<script/)
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
    assert.equal(escapeHtml(null), '')
  })

  it('colours a report by whether help is still missing', () => {
    assert.equal(incidentTone({ status: 'NEW', is_sos: true }), 'critical')
    assert.equal(incidentTone({ status: 'VERIFIED', severity: 'CRITICAL' }), 'critical')
    assert.equal(incidentTone({ status: 'TRIAGE_PENDING', severity: 'HIGH' }), 'warning')
    assert.equal(incidentTone({ status: 'EN_ROUTE', is_sos: true }), 'accent')
    assert.equal(incidentTone({ status: 'CANCELLED', severity: 'CRITICAL' }), 'neutral')
  })

  it('always draws an icon, even for an unknown kind', () => {
    assert.match(pinHtml({ icon: 'nope' }), /<path/)
  })
})
