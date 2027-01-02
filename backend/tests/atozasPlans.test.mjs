/**
 * GET /api/billing/me must say when the plan could not be read (known: false). Otherwise a person
 * who has paid is shown as "Free" while ATOZAS does not answer, and may pay a second time.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import kit from '../atozas/atozasPlans.cjs'

const USER = { id: 'u1', email: 'a@plan.test' }

/** The kit with an ATOZAS that gives these answers, one per call ('down' = no connection). */
function setup(t, ...answers) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () => {
    const answer = answers.shift()
    if (!answer || answer === 'down') throw new Error('connect ECONNREFUSED')
    return new Response(JSON.stringify({ ok: true, ...answer }))
  })
  const plans = kit.createAtozasPlans({
    appId: 'umnaapp',
    issuer: 'http://localhost',
    clientId: 'test',
    clientSecret: 'test',
    enforce: 'auto',
    getUser: (req) => req.user,
  })
  return (user = USER, query = {}) =>
    new Promise((resolve, reject) => {
      plans.router()({ method: 'GET', path: '/me', query, user }, { set() {}, json: resolve }, reject)
    })
}

test('the plan ATOZAS answers is known', async (t) => {
  const me = setup(t, { tier: 'pro', enforce: true })
  const answer = await me()
  assert.equal(answer.known, true)
  assert.equal(answer.tier, 'pro')
})

test('without an answer from ATOZAS the plan is unknown, and nothing is locked', async (t) => {
  const me = setup(t, 'down')
  const answer = await me()
  assert.equal(answer.signed_in, true)
  assert.equal(answer.known, false)
  assert.equal(answer.enforce, false)
})

test('after a payment the old cached plan is not shown as the new one', async (t) => {
  const me = setup(t, { tier: 'free', enforce: true }, 'down')
  assert.equal((await me()).known, true)
  assert.equal((await me(USER, { fresh: '1' })).known, false)
  assert.equal((await me()).known, false)
})

test('a visitor has no plan to read', async (t) => {
  const me = setup(t, 'down')
  const answer = await me(null)
  assert.equal(answer.signed_in, false)
  assert.equal(answer.known, true)
})
