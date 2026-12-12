import type { EntryOrigin } from '../lib/types'
import { useState } from 'react'
import { FATSECRET_ATTRIBUTION, menuItemName, unitOf, type MenuItem } from '../lib/restaurantApi'
import { scaleNutrients } from '../lib/nutrition'
import type { PickedFood } from './FoodPicker'
import { BackLink, MacroLine, NumberField, kcal, toNum } from './ui'

const REGION_NAMES: Record<string, string> = { AU: 'Australian', JP: 'Japanese', US: 'US' }

export function ConfidenceBadge({ item }: { item: MenuItem }) {
  return <span className={`badge ${item.confidence.toLowerCase()}`}>{item.confidence}</span>
}

export function FatSecretAttribution() {
  return (
    <a className="attribution small" href={FATSECRET_ATTRIBUTION.url} target="_blank" rel="noreferrer">
      {FATSECRET_ATTRIBUTION.text}
    </a>
  )
}

/** What a user should know before trusting the numbers. */
function caveats(i: MenuItem): string[] {
  const out: string[] = []
  if (i.provider === 'fatsecret')
    out.push('Third-party estimate from FatSecret, not checked against the restaurant. It may describe a non-Singapore menu.')
  else if (i.region && i.region !== 'SG')
    out.push(`From the ${REGION_NAMES[i.region] ?? i.region} menu, as this chain doesn't publish Singapore figures. Recipes and portions may differ.`)
  if (i.confidence === 'Calculated') out.push('Calculated from the published figures (for example, per-100 ml values × cup size).')
  if (i.macrosIncomplete) out.push('Some macros weren’t published, so they count as 0.')
  if (i.note) out.push(i.note)
  return out
}

/** Choose an amount of a restaurant menu item (ours or FatSecret). */
export function MenuItemPicker({ item, onAdd, onBack }: { item: MenuItem; onAdd: (f: PickedFood) => void; onBack: () => void }) {
  const perServing = item.basis === 'per_serving'
  const origin: EntryOrigin = item.confidence === 'Calculated' ? 'calculated' : item.confidence === 'Official' ? 'official' : 'estimated'
  const unit = unitOf(item)
  const [amount, setAmount] = useState(perServing ? '1' : String(item.servingAmount ?? 100))
  const [save, setSave] = useState(false)
  const a = toNum(amount)
  const total = scaleNutrients(item.nutrients, perServing ? a : a / 100)
  const name = menuItemName(item)
  const servingLabel = perServing ? (item.variant ?? '1 serving') : `${a} ${unit}`

  return (
    <div className="stack">
      <BackLink label="Back to results" onClick={onBack} />
      <div>
        <h3 className="food-title">{item.name}</h3>
        <p className="muted row gap wrap">
          {item.brand && <span>{item.brand}</span>}
          {item.variant && <span>· {item.variant}</span>}
          <ConfidenceBadge item={item} />
        </p>
      </div>
      <NumberField
        label={perServing ? 'Number of servings' : 'Amount'}
        value={amount}
        onChange={setAmount}
        suffix={perServing ? '×' : unit}
        step={perServing ? '0.25' : '1'}
        autoFocus
      />
      <p className="muted small">
        {perServing ? 'Per serving' : `Per 100 ${unit}`}: {kcal(item.nutrients.calories)} kcal
      </p>
      {caveats(item).map((c) => (
        <p key={c} className="hint">
          {c}
        </p>
      ))}
      <label className="check">
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
        Save to My Meals
      </label>
      <p className="muted small">
        {item.provider === 'fatsecret' ? (
          <FatSecretAttribution />
        ) : (
          <>
            Source:{' '}
            {item.sourceUrl ? (
              <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                {item.sourceName ?? item.brand ?? 'restaurant'}
              </a>
            ) : (
              (item.sourceName ?? 'restaurant')
            )}
          </>
        )}
      </p>
      <div className="sticky-cta">
        <div className="grow" aria-live="polite">
          <div className="cta-kcal">{kcal(total.calories)} kcal</div>
          <MacroLine n={total} className="small" />
        </div>
        <button
          className="btn primary"
          disabled={a <= 0}
          onClick={() =>
            onAdd(
              perServing
                ? { name, nutrients: item.nutrients, servings: a, servingLabel, origin, saveToMeals: save }
                : { name, nutrients: total, servings: 1, servingLabel, origin, saveToMeals: save },
            )
          }
        >
          Add to diary
        </button>
      </div>
    </div>
  )
}
