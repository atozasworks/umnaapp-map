import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret'
process.env.FRONTEND_URL = 'https://umnaapp.test'
process.env.MAPS_HOST = 'maps.umnaapp.test'
delete process.env.CORS_ORIGINS

const { normalizeAllowedOrigins, originMatches, generateRawApiKey } = await import(
  '../utils/apiKeyCrypto.js'
)
const { isEmbedSurface } = await import('../middleware/apiKeyAuth.js')
const { default: prisma } = await import('../config/database.js')
const { findActiveApiKey, invalidateApiKeyCache } = await import('../services/apiKeyService.js')
const { hashApiKey } = await import('../utils/apiKeyCrypto.js')

function fakeReq(headers, hostname = 'api.umnaapp.test') {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return { hostname, get: (name) => lower[String(name).toLowerCase()] }
}

test('embed surface needs our own host, not just a /map path', () => {
  const header = { 'X-Umna-Surface': 'embed' }
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://umnaapp.test/embedded-map?key=x' })), true)
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://maps.umnaapp.test/' })), true)
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://api.umnaapp.test/map/abc' })), true)

  // Previously accepted: any host with a /map path, or any maps.* host.
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://evil.example/map/x' })), false)
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://maps.evil.example/' })), false)
  // Our host but not an embed page.
  assert.equal(isEmbedSurface(fakeReq({ ...header, Referer: 'https://umnaapp.test/api-keys' })), false)
  // Missing header or referer.
  assert.equal(isEmbedSurface(fakeReq({ Referer: 'https://umnaapp.test/embedded-map' })), false)
  assert.equal(isEmbedSurface(fakeReq(header)), false)
})

test('website restrictions are normalized and validated', () => {
  assert.deepEqual(
    normalizeAllowedOrigins('https://Example.com/path\nhttps://*.example.com, http://localhost:3000/\n\n'),
    ['https://example.com', 'https://*.example.com', 'http://localhost:3000']
  )
  assert.deepEqual(normalizeAllowedOrigins(undefined), [])
  assert.deepEqual(normalizeAllowedOrigins(['https://a.com', 'https://a.com']), ['https://a.com'])
  assert.throws(() => normalizeAllowedOrigins(['example.com']), /Invalid website/)
  assert.throws(() => normalizeAllowedOrigins(['*']), /Invalid website/)
  assert.throws(() => normalizeAllowedOrigins(['javascript:alert(1)']), /Invalid website/)
  assert.throws(
    () => normalizeAllowedOrigins(Array.from({ length: 21 }, (_, i) => `https://s${i}.com`)),
    /up to 20/
  )
})

test('origin matching supports exact origins and subdomain wildcards', () => {
  const list = ['https://example.com', 'https://*.shop.com', 'http://localhost:3000']
  assert.equal(originMatches([], 'https://anything.com'), true)
  assert.equal(originMatches(list, 'https://example.com'), true)
  assert.equal(originMatches(list, 'https://a.shop.com'), true)
  assert.equal(originMatches(list, 'https://a.b.shop.com'), true)
  assert.equal(originMatches(list, 'http://localhost:3000'), true)

  assert.equal(originMatches(list, 'http://example.com'), false)
  assert.equal(originMatches(list, 'https://shop.com'), false)
  assert.equal(originMatches(list, 'https://evilshop.com'), false)
  assert.equal(originMatches(list, 'https://example.com.evil.com'), false)
  assert.equal(originMatches(list, 'http://localhost:4000'), false)
  assert.equal(originMatches(list, ''), false)
})

test('valid keys are cached; invalidation forces a fresh lookup', async () => {
  const raw = generateRawApiKey()
  const row = { id: 'k1', active: true, scopes: ['map'], allowedOrigins: [] }
  let calls = 0
  const original = Object.getOwnPropertyDescriptor(prisma, 'apiKey')
  Object.defineProperty(prisma, 'apiKey', {
    configurable: true,
    value: {
      findUnique: async () => {
        calls += 1
        return row
      },
    },
  })
  try {
    assert.equal(await findActiveApiKey(raw), row)
    assert.equal(await findActiveApiKey(raw), row)
    assert.equal(calls, 1)
    invalidateApiKeyCache(hashApiKey(raw))
    await findActiveApiKey(raw)
    assert.equal(calls, 2)
  } finally {
    if (original) Object.defineProperty(prisma, 'apiKey', original)
    else delete prisma.apiKey
  }
})
