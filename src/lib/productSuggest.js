// 商品名の整形・カテゴリ提案を Supabase Edge Function「suggest-product」に頼む(第63課題→第96課題で移行)。
// AIは補助なので、失敗・遅延・未デプロイの環境では例外にせず null を返し、
// 呼び出し側は手入力のまま進める。
// supabase.functions.invoke は、ログイン中のJWTを自動で付けて呼ぶ。

import { supabase } from './supabaseClient'

const TIMEOUT_MS = 5000

export async function suggestProductFields(rawName, categories = [], client = supabase) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), TIMEOUT_MS)
  })

  try {
    const call = client.functions
      .invoke('suggest-product', { body: { rawName, categories } })
      .then(({ data, error }) => (error ? null : data))
    const body = await Promise.race([call, timeout])

    if (typeof body?.name !== 'string' || !body.name) return null
    return { name: body.name, category: typeof body.category === 'string' ? body.category : '' }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
