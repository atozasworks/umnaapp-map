import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planRefusal } from '../src/utils/planRefusal.js'

test('a plan refusal is handed on with its message', () => {
  const data = { code: 'ATOZAS_PLAN', error: 'limit_reached', message: 'Your Free plan keeps 1 key.' }
  assert.equal(planRefusal({ response: { status: 402, data } }), data)
})

test('other failures are not plan refusals', () => {
  assert.equal(planRefusal(new Error('Network Error')), null)
  assert.equal(planRefusal({ response: { status: 500, data: { error: 'Failed' } } }), null)
  assert.equal(planRefusal({ response: { status: 502, data: '' } }), null)
  assert.equal(planRefusal(undefined), null)
})
