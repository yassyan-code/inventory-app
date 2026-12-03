import { afterEach, describe, expect, it, vi } from 'vitest'

// supabaseClient は読み込み時に環境変数を要求するので、テストでは差し替える
vi.mock('./supabaseClient', () => ({ supabase: {} }))

import { suggestProductFields } from './productSuggest.js'

const fakeClient = (result) => ({ functions: { invoke: vi.fn(() => result) } })

afterEach(() => vi.useRealTimers())

describe('suggestProductFields', () => {
  it('成功すると { name, category } を返し、関数名と入力を渡す', async () => {
    const client = fakeClient(Promise.resolve({ data: { name: 'カルビー ポテトチップス うすしお 60g', category: '菓子' }, error: null }))
    const r = await suggestProductFields('【送料無料】ポテチ', ['菓子'], client)
    expect(r).toEqual({ name: 'カルビー ポテトチップス うすしお 60g', category: '菓子' })
    expect(client.functions.invoke).toHaveBeenCalledWith('suggest-product', {
      body: { rawName: '【送料無料】ポテチ', categories: ['菓子'] },
    })
  })
  it('エラーが返ったら null(例外にしない)', async () => {
    const client = fakeClient(Promise.resolve({ data: null, error: new Error('401') }))
    expect(await suggestProductFields('x', [], client)).toBeNull()
  })
  it('呼び出しが例外を投げても null', async () => {
    const client = fakeClient(Promise.reject(new Error('network')))
    expect(await suggestProductFields('x', [], client)).toBeNull()
  })
  it('形が違う返事(name が無い・空)は null。category が無ければ空文字', async () => {
    expect(await suggestProductFields('x', [], fakeClient(Promise.resolve({ data: { category: '飲料' }, error: null })))).toBeNull()
    expect(await suggestProductFields('x', [], fakeClient(Promise.resolve({ data: { name: '' }, error: null })))).toBeNull()
    expect(await suggestProductFields('x', [], fakeClient(Promise.resolve({ data: { name: '牛乳' }, error: null })))).toEqual({ name: '牛乳', category: '' })
  })
  it('5秒たっても返らなければ null(待たせない)', async () => {
    vi.useFakeTimers()
    const client = fakeClient(new Promise(() => {}))
    const p = suggestProductFields('x', [], client)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await p).toBeNull()
  })
})
