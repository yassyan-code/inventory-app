import { useState } from 'react'
import { fetchRestockReport, URGENCY_LABELS } from '../lib/restockAdvisor'

const DEFAULT_THRESHOLD = 5

function daysText(it) {
  if (it.daysLeft === null) return '出庫の履歴なし'
  return `あと約${it.daysLeft}日`
}

export default function RestockPanel() {
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [state, setState] = useState({ status: 'idle' }) // idle | loading | done | error

  const valid = Number.isInteger(threshold) && threshold >= 0 && threshold <= 1000

  async function run(e) {
    e.preventDefault()
    if (!valid) return
    setState({ status: 'loading' })
    const r = await fetchRestockReport(threshold)
    setState(r.ok ? { status: 'done', report: r.report } : { status: 'error', error: r.error })
  }

  const report = state.status === 'done' ? state.report : null

  return (
    <section className="restock-panel" aria-labelledby="restock-title">
      <h2 id="restock-title">補充の提案</h2>
      <p className="restock-note">
        在庫が少ない商品と出庫ペースをAIが調べ、補充の優先順位を提案します。
        <strong>提案です。発注するかどうかは、ご自身で判断してください。</strong>
      </p>

      <form className="restock-form" onSubmit={run}>
        <label>
          この数以下を「少ない」とする
          <input
            type="number"
            min="0"
            max="1000"
            value={Number.isNaN(threshold) ? '' : threshold}
            onChange={(e) => setThreshold(e.target.value === '' ? NaN : Number(e.target.value))}
          />
        </label>
        <button type="submit" disabled={!valid || state.status === 'loading'}>
          {state.status === 'loading' ? '調べています…(30秒ほど)' : '補充の提案を作る'}
        </button>
      </form>
      {!valid && <p className="message message--error">0〜1000の整数を入れてください</p>}

      <div role="status" aria-live="polite">
        {state.status === 'error' && <p className="message message--error">{state.error}</p>}
      </div>

      {report && (
        <div className="restock-result">
          {!report.ai && (
            <p className="message message--error">
              AIが使えなかったので、数量と出庫ペースだけの一覧です(提案の文はありません)。
            </p>
          )}
          {report.summary && <p className="restock-summary">{report.summary}</p>}
          {report.items.length === 0 ? (
            <p>在庫が {report.threshold ?? threshold} 以下の商品はありません。</p>
          ) : (
            <ul className="restock-list" aria-label="補充の提案(優先度の高い順)">
              {report.items.map((it) => (
                <li key={it.productId} className={`restock-item restock-item--${it.urgency}`}>
                  <div className="restock-item__head">
                    <span className={`restock-badge restock-badge--${it.urgency}`}>
                      {URGENCY_LABELS[it.urgency]}
                    </span>
                    <strong>{it.name}</strong>
                    {it.category && <span className="restock-item__cat">{it.category}</span>}
                  </div>
                  <p className="restock-item__facts">
                    残り {it.quantity}個
                    {it.daysLeft === null ? '' : ` ／ 1日あたり ${it.perDay}個`} ／ {daysText(it)}
                    {it.suggestedQty !== null && <> ／ 補充の目安 <strong>{it.suggestedQty}個</strong></>}
                  </p>
                  {it.reason && <p className="restock-item__reason">{it.reason}</p>}
                  {it.capped && (
                    <p className="restock-item__raised">
                      出庫の履歴がなく、減るペースが分からないため、緊急度は「今週中」までにしています。出庫を記録すると、精度が上がります
                    </p>
                  )}
                  {it.lowered && (
                    <p className="restock-item__raised">残り日数の基準に合わせて、緊急度を調整しました</p>
                  )}
                  {it.raised && (
                    <p className="restock-item__raised">基準に合わせて、緊急度を引き上げました</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
