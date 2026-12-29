import { I, ITEMS } from '../core/items'
import { MAX_SWAP_USES, TRADE_LABELS, TRADE_OFFERS, type SwapView } from '../core/swaps'
import { BlockIcon } from './Blocks'

export function Swap({
  swap,
  onSwap,
  done,
}: {
  swap: SwapView
  onSwap: (index: number) => void
  done: () => void
}) {
  const offers = TRADE_OFFERS[swap.trade]
  return (
    <div className="dk-panel dk-swap">
      <h2>{TRADE_LABELS[swap.trade]}</h2>
      <div className="dk-swap-list">
        {offers.map((offer, idx) => {
          const giveId = I[offer.give]
          const getId = I[offer.get]
          const used = swap.uses[idx] ?? 0
          const left = Math.max(0, MAX_SWAP_USES - used)
          const have = swap.have?.[idx] ?? 0
          const ready = left > 0 && have >= offer.giveCount
          return (
            <div key={idx} className={'dk-swap-row' + (left === 0 ? ' dk-swap-out' : '')}>
              <div className="dk-swap-pair">
                <span className="dk-swap-item" title={ITEMS[giveId]?.name}>
                  <BlockIcon id={giveId} />
                  <b>{offer.giveCount}</b>
                </span>
                <span className="dk-swap-arrow" aria-hidden="true">➜</span>
                <span className="dk-swap-item" title={ITEMS[getId]?.name}>
                  <BlockIcon id={getId} />
                  <b>{offer.getCount}</b>
                </span>
              </div>
              <div className="dk-swap-meta">
                <strong>{ITEMS[getId]?.name}</strong>
                <small>
                  {left > 0
                    ? `${offer.giveCount} ${ITEMS[giveId]?.name} · ${left} left`
                    : 'Back tomorrow'}
                </small>
              </div>
              <button
                type="button"
                className={ready ? 'dk-go' : undefined}
                disabled={!ready}
                onClick={() => onSwap(idx)}
              >
                Swap
              </button>
            </div>
          )
        })}
      </div>
      <button type="button" onClick={done}>Done</button>
    </div>
  )
}
