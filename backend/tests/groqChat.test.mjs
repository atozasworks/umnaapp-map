/** AI model fallback, and no-AI answers being reported so they are not counted. No network. */
import test from 'node:test'
import assert from 'node:assert/strict'
import axios from 'axios'

process.env.GROQ_API_KEY = 'test-key'
process.env.GROQ_MODEL = 'retired-model'
delete process.env.GROQ_ASSISTANT_MODEL

const { groqChat } = await import('../services/groqChat.js')
const { runMapAssistant } = await import('../services/mapAssistantService.js')
const { parseIntentWithGroq } = await import('../services/groqAskMapsService.js')

const httpError = (status, error = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { error } } })
const answer = (content) => ({ data: { choices: [{ message: { content } }] } })
const ask = (models) => groqChat({ key: 'k', models, timeout: 1000, body: { messages: [] } })

/** Replace axios.post for one test; returns the models that were asked, in order. */
function mockPost(t, handler) {
  const asked = []
  t.mock.method(axios, 'post', async (_url, body) => {
    asked.push(body.model)
    return handler(body)
  })
  return asked
}

test('a retired model is replaced, and is not asked again', async (t) => {
  const asked = mockPost(t, ({ model }) => {
    if (model === 'gone-1') throw httpError(404, { code: 'model_not_found' })
    return answer(' hello ')
  })
  assert.equal(await ask(['gone-1']), 'hello')
  assert.equal(await ask(['gone-1']), 'hello')
  assert.deepEqual(asked, ['gone-1', 'openai/gpt-oss-20b', 'openai/gpt-oss-20b'])
})

test('a model at its rate limit is skipped for that request only', async (t) => {
  let busy = true
  const asked = mockPost(t, ({ model }) => {
    if (model === 'busy-model' && busy) throw httpError(429)
    return answer('hello')
  })
  assert.equal(await ask(['busy-model']), 'hello')
  busy = false
  assert.equal(await ask(['busy-model']), 'hello')
  assert.deepEqual(asked, ['busy-model', 'openai/gpt-oss-20b', 'busy-model'])
})

test('when every model is at its rate limit, the 429 is reported', async (t) => {
  const asked = mockPost(t, () => {
    throw httpError(429)
  })
  await assert.rejects(ask([]), /HTTP 429/)
  assert.deepEqual(asked, ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'])
})

test('other errors are not hidden by trying more models', async (t) => {
  const asked = mockPost(t, () => {
    throw httpError(500)
  })
  await assert.rejects(ask(['broken-model']), /HTTP 500/)
  assert.deepEqual(asked, ['broken-model'])
})

test('a working AI answer is reported as AI', async (t) => {
  mockPost(t, ({ model, response_format }) => {
    if (model === 'retired-model') throw httpError(404, { code: 'model_not_found' })
    return answer(response_format ? '{"category":"Hotel","locationType":"near_me"}' : 'Tap Save.')
  })
  const found = await parseIntentWithGroq('best hotels near me')
  assert.equal(found.usedAi, true)
  assert.equal(found.intent.category, 'Hotel')
  assert.deepEqual(await runMapAssistant([{ role: 'user', content: 'How do I save?' }]), { reply: 'Tap Save.', aiEnabled: true })
})

for (const [name, handler] of [
  ['fails', () => { throw httpError(500) }],
  ['answers nothing', () => answer('')],
]) {
  test(`when the AI ${name}, the built-in answer is reported as no AI`, async (t) => {
    mockPost(t, handler)
    const found = await parseIntentWithGroq('hotels near me')
    assert.equal(found.usedAi, false)
    assert.equal(found.intent.category, 'Hotel')
    const chat = await runMapAssistant([{ role: 'user', content: 'How do I save a place?' }])
    assert.equal(chat.aiEnabled, false)
    assert.ok(chat.reply)
  })
}
