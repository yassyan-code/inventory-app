// 商品名の整形・カテゴリ提案(Edge Function の本体)。第96課題。
// Web標準の Request → Response だけで書いてあるので、Deno でも Node のテストでも動く。
// 守り方は Vercel 版と同じ順番: ログイン必須 → 回数制限 → 入力検証 → AI。

import { createAnthropicClient } from './anthropicClient.js'
import { getUserId } from './chatGuard.js'
import { suggestProduct } from './suggestProduct.js'

// ブラウザ(Railway のページ)から別ドメインのこの関数を呼ぶので、CORS が要る。
// Cookie ではなく Bearer(JWT)で認証するので、オリジンは絞らなくても他人に悪用されない。
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

// env: { url, anonKey, apiKey }  limiter: createRateLimiter() の戻り値
export function createSuggestProductHandler({ env, limiter, fetchImpl = fetch }) {
  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

    // ゲートウェイは anon キーの JWT も通すので、「ログインした本人か」はここで必ず確かめる
    const userId = await getUserId(req.headers.get('authorization'), {
      url: env.url,
      anonKey: env.anonKey,
      fetchImpl,
    })
    if (!userId) return json(401, { error: 'ログインが必要です' })

    if (!limiter.allow(userId)) {
      return json(429, { error: '短時間に送信しすぎです。しばらくしてからお試しください' })
    }

    let input
    try {
      input = await req.json()
    } catch {
      return json(400, { error: 'invalid json' })
    }

    if (!env.apiKey) {
      console.error('[suggest-product] ANTHROPIC_API_KEY が設定されていません')
      return json(500, { error: '提案の取得に失敗しました' })
    }

    try {
      const client = createAnthropicClient({ apiKey: env.apiKey, fetchImpl })
      const result = await suggestProduct(client, input)
      if (!result.ok) {
        // 入力が悪い(400)のか、AIの出力が使えない(502)のかを分ける
        return json(result.kind === 'input' ? 400 : 502, { error: result.error })
      }
      return json(200, result.suggestion)
    } catch (err) {
      console.error('[suggest-product] エラー', err?.message)
      return json(500, { error: '提案の取得に失敗しました' })
    }
  }
}
