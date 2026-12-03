import { describe, expect, it, vi } from 'vitest'
import { createRateLimiter } from './chatGuard.js'
import { createSuggestProductHandler } from './suggestProductHandler.js'

const URL_ = 'https://example.supabase.co'
const env = { url: URL_, anonKey: 'anon', apiKey: 'sk-secret-test' }

// Supabase Auth と Anthropic を、URLで見分ける偽物の fetch
function makeFetch({ userOk = true, aiStatus = 200, aiBody } = {}) {
  return vi.fn(async (url) => {
    if (String(url).startsWith(`${URL_}/auth/v1/user`)) {
      return userOk
        ? new Response(JSON.stringify({ id: 'user-1' }), { status: 200 })
        : new Response('{}', { status: 401 })
    }
    if (String(url).startsWith('https://api.anthropic.com/v1/messages')) {
      const body = aiBody ?? {
        content: [
          { type: 'tool_use', name: 'register_product_fields', input: { name: 'カルビー ポテトチップス うすしお 60g', category: '菓子' } },
        ],
      }
      return new Response(JSON.stringify(body), { status: aiStatus })
    }
    throw new Error('unexpected url ' + url)
  })
}

function setup(opts = {}, limiterOpts = { limit: 30, windowMs: 600000 }) {
  const fetchImpl = makeFetch(opts)
  const handler = createSuggestProductHandler({ env: opts.env ?? env, limiter: createRateLimiter(limiterOpts), fetchImpl })
  return { handler, fetchImpl }
}

const post = (body, headers = { authorization: 'Bearer good' }) =>
  new Request('https://fn.example/suggest-product', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('suggest-product handler', () => {
  it('OPTIONS(プリフライト)は204でCORSヘッダー', async () => {
    const { handler } = setup()
    const res = await handler(new Request('https://fn.example/', { method: 'OPTIONS' }))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })

  it('POST以外は405', async () => {
    const { handler } = setup()
    expect((await handler(new Request('https://fn.example/', { method: 'GET' }))).status).toBe(405)
  })

  it('ログインなし(Authorization なし)は401。AIは呼ばない', async () => {
    const { handler, fetchImpl } = setup()
    const res = await handler(post({ rawName: 'x' }, {}))
    expect(res.status).toBe(401)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('Supabaseが拒否したトークンは401。AIは呼ばない', async () => {
    const { handler, fetchImpl } = setup({ userOk: false })
    const res = await handler(post({ rawName: 'x' }))
    expect(res.status).toBe(401)
    expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('anthropic'))).toBe(false)
  })

  it('回数制限を超えると429。AIは呼ばない', async () => {
    const { handler, fetchImpl } = setup({}, { limit: 1, windowMs: 600000 })
    expect((await handler(post({ rawName: '牛乳' }))).status).toBe(200)
    const aiCallsBefore = fetchImpl.mock.calls.filter(([u]) => String(u).includes('anthropic')).length
    expect((await handler(post({ rawName: '牛乳' }))).status).toBe(429)
    const aiCallsAfter = fetchImpl.mock.calls.filter(([u]) => String(u).includes('anthropic')).length
    expect(aiCallsAfter).toBe(aiCallsBefore)
  })

  it('JSONでない本文・rawNameなし・長すぎるrawNameは400', async () => {
    const { handler } = setup()
    expect((await handler(post('{こわれた'))).status).toBe(400)
    expect((await handler(post({}))).status).toBe(400)
    expect((await handler(post({ rawName: 'あ'.repeat(201) }))).status).toBe(400)
  })

  it('成功: 200で { name, category }。AIには鍵をヘッダーで渡し、本文には入れない', async () => {
    const { handler, fetchImpl } = setup()
    const res = await handler(post({ rawName: '【送料無料】カルビー ポテチ うすしお 60g まとめ買い', categories: ['菓子'] }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ name: 'カルビー ポテトチップス うすしお 60g', category: '菓子' })
    const [, init] = fetchImpl.mock.calls.find(([u]) => String(u).includes('anthropic'))
    expect(init.headers['x-api-key']).toBe('sk-secret-test')
    expect(init.body).not.toContain('sk-secret-test')
  })

  it('AIの出力が使えない形なら502', async () => {
    const { handler } = setup({ aiBody: { content: [{ type: 'text', text: 'こんにちは' }] } })
    expect((await handler(post({ rawName: '牛乳' }))).status).toBe(502)
  })

  it('AI側のAPIエラーは500。鍵もエラー詳細も返さない', async () => {
    const { handler } = setup({ aiStatus: 529, aiBody: { error: 'overloaded sk-secret-test' } })
    const res = await handler(post({ rawName: '牛乳' }))
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('sk-secret-test')
    expect(text).not.toContain('overloaded')
  })

  it('ANTHROPIC_API_KEY が未設定なら500(AIは呼ばない)', async () => {
    const { handler, fetchImpl } = setup({ env: { ...env, apiKey: undefined } })
    const res = await handler(post({ rawName: '牛乳' }))
    expect(res.status).toBe(500)
    expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('anthropic'))).toBe(false)
  })

  it('エラー応答にもCORSヘッダーが付く(ブラウザがエラー内容を読める)', async () => {
    const { handler } = setup()
    const res = await handler(post({}, {}))
    expect(res.status).toBe(401)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})
