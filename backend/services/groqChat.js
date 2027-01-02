/**
 * Groq chat call shared by PlaceFinder and the Map Assistant.
 *
 * Groq retires models from time to time and then answers 404 for them. The
 * models are tried in order, and one the account no longer has is skipped until
 * the server restarts, so an old GROQ_MODEL value does not switch the AI off.
 * Rate limits are per model, so a 429 also moves on to the next one, but only
 * for that request.
 */
import axios from 'axios'

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions'
const FALLBACK_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b']
const unavailableModels = new Set()

const isModelUnavailable = (err) => {
  const status = err.response?.status
  const { code, message } = err.response?.data?.error || {}
  return (
    status === 404 ||
    (status === 400 && (code === 'model_decommissioned' || /model.*(decommissioned|does not exist)/i.test(message || '')))
  )
}

/**
 * @param {object} opts
 * @param {string} opts.key Groq API key
 * @param {Array<string|undefined>} opts.models preferred models; the built-in ones are tried after them
 * @param {object} opts.body chat completion body without `model`
 * @param {number} opts.timeout milliseconds for each try
 * @returns {Promise<string>} the reply text, '' when the model sent none
 */
export async function groqChat({ key, models = [], body, timeout }) {
  const candidates = [...models, ...FALLBACK_MODELS]
    .map((m) => String(m || '').trim())
    .filter((m, i, all) => m && all.indexOf(m) === i && !unavailableModels.has(m))

  let lastError = new Error('No Groq model is available')
  for (const model of candidates) {
    try {
      const { data } = await axios.post(
        GROQ_API_URL,
        {
          ...body,
          model,
          // These models think before they answer, and that uses up max_tokens.
          ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        },
        { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout }
      )
      const content = data?.choices?.[0]?.message?.content
      return typeof content === 'string' ? content.trim() : ''
    } catch (err) {
      lastError = err
      if (err.response?.status === 429) {
        console.warn(`[groq] model ${model} is at its rate limit, trying the next one`)
        continue
      }
      if (!isModelUnavailable(err)) throw err
      console.warn(`[groq] model ${model} is not available, trying the next one`)
      unavailableModels.add(model)
    }
  }
  throw lastError
}
