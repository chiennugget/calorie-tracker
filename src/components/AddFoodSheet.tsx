import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { IconCheck, IconPlus, IconScan, IconSearch } from './Icons'
import { lookupBarcode, searchFoods, type FoodProduct } from '../lib/foodApi'
import { dayPhrase, formatDayLabel } from '../lib/date'
import { store } from '../lib/useStore'
import type { AppData, DateKey, EntryOrigin, FoodEntry, MealSlot, Nutrients, SavedMeal } from '../lib/types'
import { daySummary } from '../lib/nutrition'
import { foodKey, recentFoods, recentMeals, usualFoods } from '../lib/insights'
import { MEAL_SLOTS, SLOT_LABELS } from '../lib/types'
import { BarcodeScanner } from './BarcodeScanner'
import { FoodPicker, type PickedFood } from './FoodPicker'
import { MealForm } from './MealForm'
import { toast } from './toast'
import { BackLink, MacroLine, NumberField, Sheet, fmt, kcal, toNum } from './ui'
import { HawkerPicker } from './HawkerPicker'
import { POPULAR_SG_DISHES, searchSgDishes, type SgDish } from '../lib/sgFoods'
import { menuItemSummary, searchFatSecret, searchRestaurantItems, type MenuItem } from '../lib/restaurantApi'
import { SUPABASE_ANON_KEY, SUPABASE_URL, cloudConfigured, fatSecretEnabled } from '../cloud/config'
import { ConfidenceBadge, FatSecretAttribution, MenuItemPicker } from './MenuItemPicker'

// Restaurant search lives in the same Supabase project as cloud backup (public key, read-only data).
const RESTAURANT_TARGET = cloudConfigured ? { url: SUPABASE_URL, key: SUPABASE_ANON_KEY } : null
const FATSECRET_TARGET = fatSecretEnabled ? RESTAURANT_TARGET : null

export type Tab = 'search' | 'meals' | 'quick' | 'scan'

const SOURCE_TABS: { value: Exclude<Tab, 'scan'>; label: string }[] = [
  { value: 'search', label: 'Search' },
  { value: 'meals', label: 'Saved' },
  { value: 'quick', label: 'Quick' },
]

export function AddFoodSheet({
  open,
  onClose,
  date,
  initialSlot,
  initialTab,
  data,
}: {
  open: boolean
  onClose: () => void
  date: DateKey
  initialSlot: MealSlot
  initialTab?: Tab
  data: AppData
}) {
  const [slot, setSlot] = useState<MealSlot>(initialSlot)
  const [tab, setTab] = useState<Exclude<Tab, 'scan'>>('search')
  const [scanning, setScanning] = useState(false)

  // Reset as the sheet opens (during render, not in an effect): always on search with your usual foods,
  // never straight into the camera unless asked.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setSlot(initialSlot)
      setTab(initialTab && initialTab !== 'scan' ? initialTab : 'search')
      setScanning(initialTab === 'scan')
    }
  }

  const left = (added: number) => {
    const r = daySummary(data, date).remaining - added
    return r >= 0 ? `${kcal(r)} kcal left` : `${kcal(-r)} kcal over`
  }

  const add = (f: {
    name: string
    nutrients: Nutrients
    servings: number
    servingLabel?: string
    source: 'quick' | 'saved' | 'food'
    savedMealId?: string
    barcode?: string
    origin?: EntryOrigin
    saveToMeals?: boolean
  }) => {
    let savedMealId = f.savedMealId
    if (f.saveToMeals) {
      const existing = data.savedMeals.find((m) => m.name.toLowerCase() === f.name.toLowerCase())
      savedMealId = existing
        ? existing.id
        : store.saveMeal({ name: f.name, nutrients: f.nutrients, servingLabel: f.servingLabel, barcode: f.barcode }).id
    }
    const entry = store.addEntry({
      date,
      slot,
      name: f.name,
      nutrients: f.nutrients,
      servings: f.servings,
      servingLabel: f.servingLabel,
      source: f.source,
      savedMealId,
      barcode: f.barcode,
      origin: f.origin,
    })
    toast(`Added ${f.name} to ${SLOT_LABELS[slot]} · ${left(f.nutrients.calories * f.servings)}`, {
      label: 'Undo',
      run: () => store.deleteEntry(entry.id),
    })
  }

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = SOURCE_TABS[(i + step + SOURCE_TABS.length) % SOURCE_TABS.length].value
    setTab(next)
    document.getElementById(`add-tab-${next}`)?.focus()
  }

  return (
    <Sheet tall open={open} onClose={onClose} title={`Add to ${formatDayLabel(date)}`}>
      <div className="add-head">
        <label className={`slot-token ${slot}`}>
          <span className="sr-only">Meal</span>
          <select value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
            {MEAL_SLOTS.map((s) => (
              <option key={s} value={s}>
                {SLOT_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <div className="source-tabs" role="tablist" aria-label="Add from">
          {SOURCE_TABS.map(({ value, label }, i) => (
            <button
              key={value}
              id={`add-tab-${value}`}
              type="button"
              role="tab"
              aria-selected={tab === value}
              aria-controls={`add-panel-${value}`}
              tabIndex={tab === value ? 0 : -1}
              onClick={() => setTab(value)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {/* Every panel stays mounted, so a half-built hawker order survives a look at Saved or Quick. */}
      <div className="tab-body">
        <div role="tabpanel" id="add-panel-search" aria-labelledby="add-tab-search" hidden={tab !== 'search'}>
          <SearchTab
            data={data}
            date={date}
            slot={slot}
            scanning={scanning}
            setScanning={setScanning}
            onAddAny={add}
            onAdd={(f) => add({ ...f, source: 'food' })}
          />
        </div>
        <div role="tabpanel" id="add-panel-meals" aria-labelledby="add-tab-meals" hidden={tab !== 'meals'}>
          <SavedMealsTab meals={data.savedMeals} onAdd={add} onGoQuick={() => setTab('quick')} />
        </div>
        <div role="tabpanel" id="add-panel-quick" aria-labelledby="add-tab-quick" hidden={tab !== 'quick'}>
          <MealForm
            key={`${date}-${slot}`}
            submitLabel="Add to diary"
            showSaveToggle
            onSubmit={(v) => {
              add({ ...v, source: 'quick' })
              onClose()
            }}
          />
        </div>
      </div>
    </Sheet>
  )
}

type AddFn = (f: {
  name: string
  nutrients: Nutrients
  servings: number
  servingLabel?: string
  source: 'quick' | 'saved' | 'food'
  savedMealId?: string
  barcode?: string
  origin?: EntryOrigin
}) => void

/** Round "+" that flips to a green tick for a moment, so repeated adds from one list feel confirmed. */
function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <button
      className={`add-btn ${done ? 'done' : ''}`}
      aria-label={label}
      onClick={() => {
        onClick()
        setDone(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setDone(false), 1200)
      }}
    >
      {done ? <IconCheck size={20} strokeWidth={2.8} /> : <IconPlus size={20} strokeWidth={2.6} />}
    </button>
  )
}

function ServingRow({
  name,
  nutrients,
  servingLabel,
  sub,
  onAdd,
}: {
  name: string
  nutrients: Nutrients
  servingLabel?: string
  sub?: string
  onAdd: (servings: number) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [servings, setServings] = useState('1')
  return (
    <li className="list-item">
      <div className="row">
        <button className="grow text-left plain" onClick={() => setExpanded(!expanded)}>
          <div className="item-name">{name}</div>
          <div className="muted small">
            {kcal(nutrients.calories)} kcal{servingLabel ? ` · ${servingLabel}` : ''}
            {sub ? ` · ${sub}` : ''}
          </div>
        </button>
        <AddButton label={`Add ${name}`} onClick={() => onAdd(1)} />
      </div>
      {expanded && (
        <div className="row gap expand">
          <MacroLine n={nutrients} className="grow" />
          <div className="servings-input">
            <NumberField label="Servings" value={servings} onChange={setServings} step="0.25" />
          </div>
          <button className="btn primary" disabled={toNum(servings) <= 0} onClick={() => onAdd(toNum(servings))}>
            Add
          </button>
        </div>
      )}
    </li>
  )
}

function SavedMealsTab({ meals, onAdd, onGoQuick }: { meals: SavedMeal[]; onAdd: AddFn; onGoQuick: () => void }) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'used' | 'recent' | 'az'>('used')
  const list = useMemo(() => {
    const filtered = meals.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()))
    return filtered.sort((a, b) =>
      sort === 'az'
        ? a.name.localeCompare(b.name)
        : sort === 'recent'
          ? (b.lastUsed ?? b.createdAt) - (a.lastUsed ?? a.createdAt)
          : b.useCount - a.useCount || a.name.localeCompare(b.name),
    )
  }, [meals, q, sort])

  if (!meals.length)
    return (
      <div className="empty">
        <p>No saved meals yet.</p>
        <p className="muted small">Tick "Also save to My Meals" when quick adding, or create meals in Settings → My meals.</p>
        <button className="btn" onClick={onGoQuick}>
          Quick add a meal
        </button>
      </div>
    )
  return (
    <div className="stack">
      <div className="row gap filter-row">
        <input type="search" className="grow" placeholder="Filter my meals" aria-label="Filter my meals" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="sort-select" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
          <option value="used">Most used</option>
          <option value="recent">Recent</option>
          <option value="az">A–Z</option>
        </select>
      </div>
      <ul className="list">
        {list.map((m) => (
          <ServingRow
            key={m.id}
            name={m.name}
            nutrients={m.nutrients}
            servingLabel={m.servingLabel}
            onAdd={(servings) =>
              onAdd({ name: m.name, nutrients: m.nutrients, servings, servingLabel: m.servingLabel, source: 'saved', savedMealId: m.id })
            }
          />
        ))}
      </ul>
    </div>
  )
}

/** Your usual foods for this meal, whole meals to log again, and recent foods: the search box's starting point. */
function RecentSection({ data, date, slot, onAdd }: { data: AppData; date: DateKey; slot: MealSlot; onAdd: AddFn }) {
  const usual = useMemo(() => usualFoods(data, slot), [data, slot])
  const usualKeys = new Set(usual.map((u) => u.entry.id))
  const recent = useMemo(() => recentFoods(data, slot), [data, slot])
  // Whole meals from the same slot only: a breakfast is rarely tonight's dinner.
  const meals = useMemo(() => recentMeals(data, date).filter((m) => m.slot === slot), [data, date, slot])
  if (!recent.length) return null

  const row = (e: FoodEntry, sub?: string) => (
    <ServingRow
      // Keyed by food, not entry id: adding makes a newer entry, and the row (and its ✓ feedback) should survive that.
      key={foodKey(e)}
      name={e.name}
      nutrients={e.nutrients}
      servingLabel={e.servingLabel}
      sub={sub ?? (e.servings !== 1 ? `last: ${fmt(e.servings)}×` : undefined)}
      onAdd={(servings) =>
        onAdd({
          name: e.name,
          nutrients: e.nutrients,
          servings,
          servingLabel: e.servingLabel,
          source: e.source,
          savedMealId: e.savedMealId,
          barcode: e.barcode,
          origin: e.origin,
        })
      }
    />
  )

  return (
    <div className="stack">
      {usual.length > 0 && (
        <section>
          <h3 className="section-label">Your usual {SLOT_LABELS[slot].toLowerCase()}</h3>
          <ul className="list">{usual.map((u) => row(u.entry, `${u.slotCount}× at ${SLOT_LABELS[slot].toLowerCase()}`))}</ul>
        </section>
      )}
      {meals.length > 0 && (
        <section>
          <h3 className="section-label">Log a whole meal again</h3>
          <ul className="list">
            {meals.map((m) => (
              <li key={`${m.date}-${m.slot}`} className="list-item">
                <div className="row">
                  <div className="grow">
                    <div className="item-name">{m.entries.map((e) => e.name).join(' + ')}</div>
                    <div className="muted small">
                      {kcal(m.calories)} kcal · {SLOT_LABELS[m.slot]}, {dayPhrase(m.date)}
                    </div>
                  </div>
                  <AddButton
                    label={`Add all ${m.entries.length} items from ${SLOT_LABELS[m.slot]} ${formatDayLabel(m.date)}`}
                    onClick={() => {
                      const copies = store.copyEntries(m.date, date, m.slot, slot)
                      toast(`Added ${copies.length} items to ${SLOT_LABELS[slot]}`, {
                        label: 'Undo',
                        run: () => store.deleteEntries(copies.map((c) => c.id)),
                      })
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="section-label">Recent</h3>
        <ul className="list">{recent.filter((r) => !usualKeys.has(r.entry.id)).slice(0, 8).map((r) => row(r.entry))}</ul>
      </section>
    </div>
  )
}

function SgDishRow({ dish, onPick }: { dish: SgDish; onPick: () => void }) {
  return (
    <li className="list-item">
      <button className="plain text-left full row between" onClick={onPick}>
        <span>
          <span className="item-name">{dish.name}</span>
          <span className="muted small">
            {dish.serving} · {kcal(dish.n.calories)} kcal{dish.oilG >= 15 ? ' · oily' : ''}
          </span>
        </span>
        <span className="chev" aria-hidden>
          ›
        </span>
      </button>
    </li>
  )
}

function MenuItemRow({ item, onPick }: { item: MenuItem; onPick: () => void }) {
  return (
    <li className="list-item">
      <button className="plain text-left full row between" onClick={onPick}>
        <span>
          <span className="item-name">{item.name}</span>
          <span className="muted small">
            {item.brand ? `${item.brand} · ` : ''}
            {menuItemSummary(item)}
            {item.region && item.region !== 'SG' ? ` · ${item.region} menu` : ''} <ConfidenceBadge item={item} />
          </span>
        </span>
        <span className="chev" aria-hidden>
          ›
        </span>
      </button>
    </li>
  )
}

/** Our restaurant table, searched as the user types (debounced). Failures just hide the section. */
function useRestaurantSearch(q: string): MenuItem[] {
  const [found, setFound] = useState<{ term: string; items: MenuItem[] }>({ term: '', items: [] })
  const term = q.trim()
  useEffect(() => {
    if (!RESTAURANT_TARGET || term.length < 2) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      searchRestaurantItems(RESTAURANT_TARGET, term, ctrl.signal)
        .then((items) => setFound({ term, items }))
        .catch(() => {
          if (!ctrl.signal.aborted) setFound({ term, items: [] })
        })
    }, 250)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [term])
  return term.length >= 2 && found.term === term ? found.items : []
}

function SearchTab({
  data,
  date,
  slot,
  scanning,
  setScanning,
  onAdd,
  onAddAny,
}: {
  data: AppData
  date: DateKey
  slot: MealSlot
  scanning: boolean
  setScanning: (on: boolean) => void
  onAdd: (f: PickedFood) => void
  onAddAny: AddFn
}) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FoodProduct[] | null>(null)
  const [searchedFor, setSearchedFor] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<FoodProduct | null>(null)
  const [dish, setDish] = useState<SgDish | null>(null)
  const [menuItem, setMenuItem] = useState<MenuItem | null>(null)
  const [more, setMore] = useState<MenuItem[] | null>(null)
  const [moreFailed, setMoreFailed] = useState(false)
  const sg = useMemo(() => searchSgDishes(q, 8), [q])
  const restaurants = useRestaurantSearch(q)

  // Packaged foods (Open Food Facts) search on their own once typing pauses. OFF rate-limits busy clients, so
  // it's one request per pause, never per keystroke; the button runs it at once (or retries after an error).
  const latest = useRef('')
  const requested = useRef('')
  const run = useCallback(async (term: string, force = false) => {
    if (!term || (!force && requested.current === term)) return
    requested.current = term
    setLoading(true)
    setError(null)
    setMoreFailed(false)
    // FatSecret runs alongside Open Food Facts; it's optional, so its failure never blocks results.
    const fatSecret = FATSECRET_TARGET
      ? searchFatSecret(FATSECRET_TARGET, term).then(
          (items) => latest.current === term && setMore(items),
          () => {
            if (latest.current !== term) return
            setMore(null)
            setMoreFailed(true)
          },
        )
      : Promise.resolve()
    try {
      const found = await searchFoods(term)
      if (latest.current === term) setResults(found)
    } catch {
      if (latest.current === term) {
        requested.current = ''
        setError("Packaged-food search isn't responding right now. Hawker dishes and restaurants above still work. Tap search on your keyboard to try again.")
      }
    } finally {
      await fatSecret
      if (latest.current === term) {
        setSearchedFor(term)
        setLoading(false)
      }
    }
  }, [])
  const term = q.trim()
  useEffect(() => {
    if (term.length < 3) return
    const t = setTimeout(() => run(term), 900)
    return () => clearTimeout(t)
  }, [term, run])

  if (scanning)
    return (
      <div className="stack">
        <BackLink label="Back to search" onClick={() => setScanning(false)} />
        <BarcodeTab onAdd={(f) => { onAdd(f); setScanning(false) }} />
      </div>
    )
  if (dish) return <HawkerPicker dish={dish} onBack={() => setDish(null)} onAdd={(f) => { onAdd(f); setDish(null) }} />
  if (menuItem)
    return <MenuItemPicker item={menuItem} onBack={() => setMenuItem(null)} onAdd={(f) => { onAdd(f); setMenuItem(null) }} />
  if (picked) return <FoodPicker product={picked} onBack={() => setPicked(null)} onAdd={(f) => { onAdd(f); setPicked(null) }} />

  return (
    <div className="stack">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          run(term, !!error || requested.current !== term)
        }}
      >
        <div className="search-field">
          <span className="search-icon" aria-hidden>
            <IconSearch size={18} />
          </span>
          <input
            type="search"
            aria-label="Search foods"
            placeholder="e.g. chicken rice, milo, oat milk"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              latest.current = e.target.value.trim()
              if (e.target.value.trim() !== searchedFor) {
                setLoading(false)
                setError(null)
                setResults(null)
                setMore(null)
                setMoreFailed(false)
              }
            }}
            enterKeyHint="search"
          />
          <button type="button" className="scan-btn" aria-label="Scan a barcode" onClick={() => setScanning(true)}>
            <IconScan size={22} />
          </button>
        </div>
      </form>

      {!q.trim() && <RecentSection data={data} date={date} slot={slot} onAdd={onAddAny} />}

      {!q.trim() && (
        <section>
          <h3 className="section-label">Popular hawker dishes</h3>
          <ul className="list">
            {POPULAR_SG_DISHES.map((d) => (
              <SgDishRow key={d.id} dish={d} onPick={() => setDish(d)} />
            ))}
          </ul>
        </section>
      )}

      {sg.length > 0 && (
        <section>
          <h3 className="section-label">Hawker &amp; kopitiam</h3>
          <ul className="list">
            {sg.map((d) => (
              <SgDishRow key={d.id} dish={d} onPick={() => setDish(d)} />
            ))}
          </ul>
        </section>
      )}

      {restaurants.length > 0 && (
        <section>
          <h3 className="section-label">Restaurants</h3>
          <ul className="list">
            {restaurants.slice(0, 10).map((m) => (
              <MenuItemRow key={m.key} item={m} onPick={() => setMenuItem(m)} />
            ))}
          </ul>
        </section>
      )}

      {loading && (
        <p className="muted small search-status" aria-live="polite">
          <span className="spinner small-dark" aria-hidden /> Looking up packaged foods{FATSECRET_TARGET ? ' and more restaurant items' : ''}…
        </p>
      )}
      {error && <p className="hint warn">{error}</p>}

      {results && (
        <section>
          <h3 className="section-label">Packaged foods</h3>
          {!results.length && <p className="muted small">No packaged foods found. Try another term, or use Quick add.</p>}
          <ul className="list">
            {results.map((p) => (
              <li key={p.code} className="list-item">
                <button className="plain text-left full" onClick={() => setPicked(p)}>
                  <div className="item-name">{p.name}</div>
                  <div className="muted small">
                    {p.brand ? `${p.brand} · ` : ''}
                    {kcal(p.per100g.calories)} kcal / 100 g
                    {p.perServing && p.servingSize ? ` · ${kcal(p.perServing.calories)} kcal / ${p.servingSize}` : ''}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {more && more.length > 0 && (
        <section>
          <div className="section-head">
            <h3 className="section-label">More restaurant &amp; brand items</h3>
            <FatSecretAttribution />
          </div>
          <ul className="list">
            {more.map((m) => (
              <MenuItemRow key={m.key} item={m} onPick={() => setMenuItem(m)} />
            ))}
          </ul>
        </section>
      )}
      {moreFailed && results && <p className="muted small">More restaurant items aren't available right now.</p>}
      {(restaurants.length > 0 || sg.length > 0) && <StampHelp />}
    </div>
  )
}

/** What the source stamps mean, one tap away wherever they appear in results. */
function StampHelp() {
  return (
    <details className="stamp-help">
      <summary>What do Official, Calculated and Estimated mean?</summary>
      <dl>
        <dt>
          <span className="stamp official">Official</span>
        </dt>
        <dd>Published by the restaurant for this item.</dd>
        <dt>
          <span className="stamp calculated">Calculated</span>
        </dt>
        <dd>Worked out from the restaurant's own figures, for example per-100 ml values times the cup size.</dd>
        <dt>
          <span className="stamp estimated">Estimated</span>
        </dt>
        <dd>A typical value. Hawker plates vary between stalls, so treat it as a good guess.</dd>
        <dt>
          <span className="stamp packaged">Label</span>
        </dt>
        <dd>From the packet's nutrition label, via Open Food Facts.</dd>
      </dl>
    </details>
  )
}

function BarcodeTab({ onAdd }: { onAdd: (f: PickedFood) => void }) {
  const [code, setCode] = useState<string | null>(null)
  const [product, setProduct] = useState<FoodProduct | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'notfound' | 'error'>('idle')

  const onDetected = useCallback(async (c: string) => {
    setCode(c)
    setStatus('loading')
    try {
      const p = await lookupBarcode(c)
      if (p) {
        setProduct(p)
        setStatus('idle')
      } else setStatus('notfound')
    } catch {
      setStatus('error')
    }
  }, [])

  const reset = () => {
    setCode(null)
    setProduct(null)
    setStatus('idle')
  }

  if (product) return <FoodPicker product={product} onBack={reset} onAdd={(f) => { onAdd(f); reset() }} />
  if (!code) return <BarcodeScanner onDetected={onDetected} />
  return (
    <div className="stack center">
      {status === 'loading' && <p>Looking up {code}…</p>}
      {status === 'notfound' && <p>No product found for barcode {code}. Use Quick add instead, or try again.</p>}
      {status === 'error' && <p>Lookup failed. Check your connection.</p>}
      {status !== 'loading' && (
        <button className="btn" onClick={reset}>
          Scan again
        </button>
      )}
    </div>
  )
}
