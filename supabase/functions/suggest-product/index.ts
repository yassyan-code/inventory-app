// Supabase Edge Function: 商品名の整形・カテゴリ提案(第96課題)。
// 本体は ../_shared/suggestProductHandler.js(テスト済み)。ここは環境変数を渡して起動するだけ。
//
// 必要な環境変数(Supabase が自動で入れる): SUPABASE_URL, SUPABASE_ANON_KEY
// 自分で設定する(Secrets): ANTHROPIC_API_KEY  → supabase secrets set ANTHROPIC_API_KEY=...

import { createRateLimiter } from '../_shared/chatGuard.js'
import { createSuggestProductHandler } from '../_shared/suggestProductHandler.js'

const handler = createSuggestProductHandler({
  env: {
    url: Deno.env.get('SUPABASE_URL'),
    anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
    apiKey: Deno.env.get('ANTHROPIC_API_KEY'),
  },
  // 1ユーザーあたり 10分に30回まで。インスタンスごとのメモリ上なので、完全な上限ではなく防波堤
  limiter: createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 }),
})

Deno.serve(handler)
