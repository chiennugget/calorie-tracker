import { useState } from 'react'
import {
  DEFAULT_OPTIONS,
  OIL_LABELS,
  PORTION_LABELS,
  SG_ADDONS,
  computeDish,
  describeDish,
  setAddOnCount,
  type DishOptions,
  type OilLevel,
  type Portion,
  type SgDish,
} from '../lib/sgFoods'
import { scaleNutrients } from '../lib/nutrition'
import type { PickedFood } from './FoodPicker'
import { BackLink, MacroLine, NumberField, Segmented, kcal, toNum } from './ui'
import { IconCheck } from './Icons'

/** Portion / oil / add-on controls used by the hawker picker. */
export function DishOptionsEditor({ dish, value, onChange }: { dish: SgDish; value: DishOptions; onChange: (o: DishOptions) => void }) {
  const setAddOn = (id: string, delta: number) => onChange(setAddOnCount(value, id, (value.addOns[id] ?? 0) + delta))
  return (
    <div className="stack">
      <div className="field">
        <span>Portion</span>
        <Segmented
          label="Portion"
          value={value.portion}
          onChange={(portion: Portion) => onChange({ ...value, portion })}
          options={(Object.keys(PORTION_LABELS) as Portion[]).map((p) => ({ value: p, label: PORTION_LABELS[p] }))}
        />
      </div>
      {dish.oilG > 0 && (
        <div className="field">
          <span>Oil level</span>
          <Segmented
            label="Oil level"
            value={value.oil}
            onChange={(oil: OilLevel) => onChange({ ...value, oil })}
            options={(Object.keys(OIL_LABELS) as OilLevel[]).map((o) => ({ value: o, label: OIL_LABELS[o] }))}
          />
        </div>
      )}
      {dish.addOns && dish.addOns.length > 0 && (
        <div className="field">
          <span>Add-ons</span>
          <ul className="addons">
            {dish.addOns.map((id) => {
              const a = SG_ADDONS[id]
              const count = value.addOns[id] ?? 0
              const delta = `${a.n.calories > 0 ? '+' : ''}${a.n.calories} kcal`
              // Yes/no modifiers ("No chicken skin", "Less rice") are a single toggle, never a count.
              if (a.max === 1)
                return (
                  <li key={id} className={`toggle ${count ? 'on' : ''}`}>
                    <button type="button" role="switch" aria-checked={count > 0} onClick={() => setAddOn(id, count ? -1 : 1)}>
                      <span className="toggle-box" aria-hidden>
                        {count > 0 && <IconCheck size={14} strokeWidth={3} />}
                      </span>
                      <span className="grow">
                        {a.name}
                        <span className="muted small"> {delta}</span>
                      </span>
                    </button>
                  </li>
                )
              return (
                <li key={id} className={count ? 'on' : ''}>
                  <span className="grow">
                    {a.name}
                    <span className="muted small"> {delta}</span>
                  </span>
                  {count > 0 && (
                    <button type="button" className="step" aria-label={`Remove ${a.name}`} onClick={() => setAddOn(id, -1)}>
                      −
                    </button>
                  )}
                  {count > 0 && <b className="count">{count}</b>}
                  <button type="button" className="step" aria-label={`Add ${a.name}`} onClick={() => setAddOn(id, 1)}>
                    +
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

/** The order as you'd say it at the stall: "1 chicken rice · less rice · no chicken skin". */
function orderLine(dish: SgDish, o: DishOptions, qty: number): string {
  const name = describeDish(dish, { portion: 'regular', oil: 'normal', addOns: {} }).toLowerCase()
  const extras = describeDish(dish, o).slice(dish.name.length).replace(/^ \(|\)$/g, '')
  return [`${qty > 0 ? qty : 1} ${name}`, ...extras.split(', ').filter(Boolean)].join(' · ')
}

export function HawkerPicker({ dish, onAdd, onBack }: { dish: SgDish; onAdd: (f: PickedFood) => void; onBack: () => void }) {
  const [opts, setOpts] = useState<DishOptions>(DEFAULT_OPTIONS)
  const [qty, setQty] = useState('1')
  const [save, setSave] = useState(false)
  const per = computeDish(dish, opts)
  const total = scaleNutrients(per, toNum(qty))

  return (
    <div className="stack">
      <BackLink onClick={onBack} />
      <div>
        <h3 className="food-title">{dish.name}</h3>
        <p className="muted small">
          Typical {dish.serving}: {kcal(dish.n.calories)} kcal · Singapore hawker estimate
        </p>
      </div>
      <DishOptionsEditor dish={dish} value={opts} onChange={setOpts} />
      <NumberField label={dish.countable ? `Quantity (${dish.serving})` : 'Servings'} value={qty} onChange={setQty} step="0.5" />
      <label className="check">
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
        Save to My Meals
      </label>
      <p className="muted small">Hawker plates vary a lot between stalls, so these are typical estimates, not lab values.</p>
      <div className="sticky-cta">
        <div className="grow" aria-live="polite">
          <div className="cta-kcal">{kcal(total.calories)} kcal</div>
          <div className="cta-order">{orderLine(dish, opts, toNum(qty))}</div>
          <MacroLine n={total} className="small" />
        </div>
        <button
          className="btn primary"
          disabled={toNum(qty) <= 0}
          onClick={() =>
            onAdd({ name: describeDish(dish, opts), nutrients: per, servings: toNum(qty), servingLabel: dish.serving, origin: 'estimated', saveToMeals: save })
          }
        >
          Add to diary
        </button>
      </div>
    </div>
  )
}
