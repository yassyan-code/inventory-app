// 利用者本人のJWTで、Supabase(PostgREST)から在庫を読む(第98課題)。
// service_role ではなく利用者のJWTを使うので、RLSがそのまま効く。他のチームの行は、そもそも返ってこない。

export function createStockDb({ url, anonKey, jwt, fetchImpl = fetch }) {
  async function get(path) {
    const res = await fetchImpl(`${url}/rest/v1/${path}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` },
    })
    if (!res.ok) throw new Error(`DB read error: ${res.status}`)
    return res.json()
  }

  return {
    // 保管中(archived でない)の商品の、現在数量
    async listStock() {
      const rows = await get(
        'stock_items?select=quantity,products!inner(id,name,category,archived_at)&products.archived_at=is.null&limit=1000',
      )
      return rows.map((r) => ({
        product_id: r.products.id,
        name: r.products.name,
        category: r.products.category,
        quantity: r.quantity,
      }))
    },
    // since 以降の出庫(change < 0)
    async listOutflows(sinceIso) {
      const rows = await get(
        `stock_movements?select=product_id,change&change=lt.0&created_at=gte.${encodeURIComponent(sinceIso)}&limit=10000`,
      )
      return rows.map((r) => ({ product_id: r.product_id, change: r.change }))
    },
  }
}
