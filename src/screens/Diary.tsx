import { useState } from 'react'
import { MealForm } from '../components/MealForm'
import { toast } from '../components/toast'
import { MacroLine, NumberField, Sheet, fmt, kcal, toNum } from '../components/ui'
import { IconCheck, IconChevronLeft, IconChevronRight, IconCopy, IconDrop, IconPlus, IconRun, IconStar, IconUndo, IconX } from '../components/Icons'
import { addDays, dayPhrase, formatDayLabel, fromDateKey, today } from '../lib/date'
import { daySummary, entriesFor, entryTotal, sumEntries } from '../lib/nutrition'
import { shouldRemindBackup, usualFoods, weekOf } from '../lib/insights'
import { downloadBackup } from '../lib/backup'
import { useCloud } from '../cloud/cloud'
import { BLOCK_MESSAGES } from '../lib/cloudBackup'
import { displayWater, waterIncrements } from '../lib/units'
import { store } from '../lib/useStore'
import type { AppData, DateKey, EntryOrigin, FoodEntry, MealSlot } from '../lib/types'
import { MEAL_SLOTS, SLOT_LABELS } from '../lib/types'


function WeekStrip({ date, setDate, data }: { date: DateKey; setDate: (d: DateKey) => void; data: AppData }) {
  const days = weekOf(date)
  const t = today()
  const logged = new Set(data.entries.map((e) => e.date))
  return (
    <div className="week">
      <button className="week-nav" aria-label="Previous week" onClick={() => setDate(addDays(date, -7))}>
        <IconChevronLeft size={20} />
      </button>
      <div className="week-days">
        {days.map((d) => {
          const dt = fromDateKey(d)
          return (
            <button
              key={d}
              className={`week-day ${d === date ? 'selected' : ''} ${d === t ? 'today' : ''} ${d > t ? 'future' : ''}`}
              onClick={() => setDate(d)}
              aria-current={d === date ? 'date' : undefined}
            >
              <span className="sr-only">
                {formatDayLabel(d)}
                {logged.has(d) ? ', logged' : ''}
              </span>
              <span className="wd" aria-hidden>
                {dt.toLocaleDateString(undefined, { weekday: 'narrow' })}
              </span>
              <span className="dn" aria-hidden>
                {dt.getDate()}
              </span>
              <span className={`dot ${logged.has(d) ? 'on' : ''}`} />
            </button>
          )
        })}
      </div>
      <button className="week-nav" aria-label="Next week" onClick={() => setDate(addDays(date, 7))}>
        <IconChevronRight size={20} />
      </button>
    </div>
  )
}

const STAMP_LABELS: Record<EntryOrigin, string> = {
  official: 'Official',
  calculated: 'Calculated',
  estimated: 'Estimated',
  packaged: 'Label',
}

/** Where an entry's numbers came from, kept on the entry so the diary can say so. */
export function SourceStamp({ origin }: { origin?: EntryOrigin }) {
  if (!origin) return null
  return <span className={`stamp ${origin}`}>{STAMP_LABELS[origin]}</span>
}

export function Diary({
  data,
  date,
  setDate,
  onAdd,
  onOpenCalculator,
  onOpenCloud,
  onOpenBackup,
}: {
  data: AppData
  date: DateKey
  setDate: (d: DateKey) => void
  onAdd: (slot: MealSlot) => void
  onOpenCalculator: () => void
  onOpenCloud: () => void
  onOpenBackup: () => void
}) {
  const s = daySummary(data, date)
  const g = data.settings.goals
  const [editing, setEditing] = useState<FoodEntry | null>(null)
  const [exerciseOpen, setExerciseOpen] = useState(false)
  const [copying, setCopying] = useState<MealSlot | null>(null)
  const [now] = useState(() => Date.now())
  const cloud = useCloud()
  const cloudOn = cloud.configured && !!cloud.email
  // Cloud uploads update meta.lastBackupAt, so with cloud on this only shows if it has stopped working for a while.
  const remindBackup = shouldRemindBackup(data, now)
  const cloudPaused = cloudOn && cloud.status === 'blocked' && cloud.block && cloud.block !== 'not-onboarded' ? cloud.block : null
  const over = s.remaining < 0
  const proteinLeft = g.protein - s.food.protein
  const eatenPct = s.goal > 0 ? Math.min(100, (s.food.calories / s.goal) * 100) : 0
  const waterPct = g.waterMl > 0 ? Math.min(100, (s.water / g.waterMl) * 100) : 0
  const exercises = data.exercise.filter((x) => x.date === date)
  const waterDone = g.waterMl > 0 && s.water >= g.waterMl

  return (
    <div className="screen diary">
      <WeekStrip date={date} setDate={setDate} data={data} />
      {date !== today() && (
        <button className="link center-text small" onClick={() => setDate(today())}>
          Back to today
        </button>
      )}

      {!data.meta.onboarded && !data.entries.length && (
        <WelcomeCard onOpenCalculator={onOpenCalculator} onOpenCloud={cloud.configured ? onOpenCloud : undefined} />
      )}
      {cloudPaused && (
        <section className="card notice-card" role="region" aria-label="Cloud backup paused">
          <p className="small">
            <span className="notice-title">Cloud backup paused.</span> {BLOCK_MESSAGES[cloudPaused]}
          </p>
          <button className="btn primary" onClick={onOpenCloud}>
            Review cloud backup
          </button>
        </section>
      )}
      {remindBackup && !cloudPaused && (
        <BackupReminder data={data} now={now} onOpenCloud={cloud.configured && !cloudOn ? onOpenCloud : undefined} onOpenBackup={onOpenBackup} />
      )}

      <div className="tingkat">
        <section className="lid-wrap" aria-label="What's left today">
          <div className="lid-handle" aria-hidden />
          <div className="lid">
            <div className="lid-figs">
              <p className="lid-fig">
                <span className="hero-number">{kcal(Math.abs(s.remaining))}</span>
                <span className="unit">kcal</span>
                <span className="lid-label">{over ? `over your ${kcal(s.goal)} goal` : `left of ${kcal(s.goal)}`}</span>
              </p>
              <p className="lid-fig">
                <span className="protein-number">{fmt(Math.abs(proteinLeft))}</span>
                <span className="unit">g</span>
                <span className="lid-label">{proteinLeft > 0 ? 'protein to go' : 'protein goal reached'}</span>
              </p>
            </div>
            <div
              className="lid-meter"
              role="progressbar"
              aria-label="Calories eaten"
              aria-valuemin={0}
              aria-valuemax={Math.round(s.goal)}
              aria-valuenow={Math.round(s.food.calories)}
            >
              <div style={{ width: `${eatenPct}%` }} />
            </div>
            <p className="lid-sub">
              <span>
                Eaten <b>{kcal(s.food.calories)}</b>
              </span>
              <span>
                Carbs <b>{fmt(s.food.carbs)}</b> of {g.carbs} g
              </span>
              <span>
                Fat <b>{fmt(s.food.fat)}</b> of {g.fat} g
              </span>
              {s.exercise > 0 && (
                <span>
                  Burned <b>{kcal(s.exercise)}</b>, not counted
                </span>
              )}
            </p>
          </div>
        </section>

        {MEAL_SLOTS.map((slot) => (
          <Tier
            key={slot}
            data={data}
            date={date}
            slot={slot}
            since={now}
            onAdd={() => onAdd(slot)}
            onEdit={setEditing}
            onCopy={() => setCopying(slot)}
          />
        ))}
      </div>

      <div className="extras">
        <section className={`extra water-card ${waterDone ? 'done' : ''}`} aria-label="Water">
          <header className="meal-head">
            <span className="extra-icon" aria-hidden>
              {waterDone ? <IconCheck size={20} strokeWidth={2.6} /> : <IconDrop size={20} />}
            </span>
            <div className="grow">
              <h3>Water</h3>
              <p className="meal-meta">
                {waterDone ? 'Goal reached · ' : ''}
                <b className="meal-kcal">{displayWater(s.water, data.settings.waterUnit)}</b> of {displayWater(g.waterMl, data.settings.waterUnit)}
              </p>
            </div>
            {s.water > 0 && (
              <button
                className="meal-icon-btn"
                aria-label={`Undo ${waterIncrements(data.settings.waterUnit)[0].label}`}
                onClick={() => store.addWater(date, -waterIncrements(data.settings.waterUnit)[0].ml)}
              >
                <IconUndo size={18} />
              </button>
            )}
          </header>
          <div className="water-bar" role="progressbar" aria-label="Water" aria-valuemin={0} aria-valuemax={g.waterMl} aria-valuenow={Math.round(s.water)}>
            <div style={{ width: `${waterPct}%` }} />
          </div>
          <div className="water-actions">
            {waterIncrements(data.settings.waterUnit).map((w) => (
              <button key={w.label} className="pill-btn" onClick={() => store.addWater(date, w.ml)}>
                {w.label}
              </button>
            ))}
          </div>
        </section>

        <section className="extra exercise-card" aria-label="Exercise">
          <header className="meal-head">
            <span className="extra-icon" aria-hidden>
              <IconRun size={20} />
            </span>
            <div className="grow">
              <h3>Exercise</h3>
              <p className="meal-meta">
                {s.exercise ? (
                  <>
                    <b className="meal-kcal">{kcal(s.exercise)} kcal</b> burned · not added to your budget
                  </>
                ) : (
                  'Nothing logged yet'
                )}
              </p>
            </div>
            <button className="meal-add" onClick={() => setExerciseOpen(true)} aria-label="Add exercise">
              <IconPlus size={20} strokeWidth={2.4} />
            </button>
          </header>
          {exercises.length > 0 && (
            <ul className="meal-items">
              {exercises.map((x) => (
                <li key={x.id} className="meal-item static">
                  <span className="grow">
                    <span className="item-name">{x.name}</span>
                    {x.minutes ? <span className="item-sub">{x.minutes} min</span> : null}
                  </span>
                  <span className="kcal">
                    {kcal(x.calories)}
                    <span className="unit"> kcal</span>
                  </span>
                  <button
                    className="icon-btn small"
                    aria-label={`Delete exercise, ${x.name}`}
                    onClick={() => {
                      store.deleteExercise(x.id)
                      toast(`Deleted ${x.name}`, { label: 'Undo', run: () => store.addExercise({ ...x }) })
                    }}
                  >
                    <IconX size={16} strokeWidth={2.4} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <EntryEditor entry={editing} onClose={() => setEditing(null)} />
      <ExerciseSheet open={exerciseOpen} date={date} onClose={() => setExerciseOpen(false)} />
      <CopyMealSheet from={date} slot={copying} onClose={() => setCopying(null)} />
    </div>
  )
}

/** One tier of the carrier: a meal, banded in its colour, with what's packed in it. */
function Tier({
  data,
  date,
  slot,
  since,
  onAdd,
  onEdit,
  onCopy,
}: {
  data: AppData
  date: DateKey
  slot: MealSlot
  /** Entries created after this moment settle into place as they arrive. */
  since: number
  onAdd: () => void
  onEdit: (e: FoodEntry) => void
  onCopy: () => void
}) {
  const label = SLOT_LABELS[slot]
  const list = entriesFor(data, date, slot)
  const total = sumEntries(list)
  const usual = list.length ? undefined : usualFoods(data, slot, 1)[0]?.entry
  const canCopy = !list.length && !usual && entriesFor(data, addDays(date, -1), slot).length > 0
  return (
    <section className={`meal-card ${slot}`} aria-label={label}>
      <header className="meal-head">
        <h3 className="grow">{label}</h3>
        {list.length > 0 && (
          <>
            <span className="meal-total">
              {kcal(total.calories)}
              <span className="unit"> kcal</span>
            </span>
            <button className="meal-icon-btn" onClick={onCopy} aria-label={`Copy ${label} to another day`}>
              <IconCopy size={18} />
            </button>
          </>
        )}
        <button className="meal-add" onClick={onAdd} aria-label={`Add to ${label}`}>
          <IconPlus size={20} strokeWidth={2.4} />
        </button>
      </header>
      {list.length > 0 && (
        <>
          <ul className="meal-items">
            {list.map((e) => {
              const t = entryTotal(e)
              const sub = `${e.servings !== 1 ? `${fmt(e.servings)} × ` : ''}${e.servingLabel ?? (e.servings !== 1 ? 'serving' : '')}`
              return (
                <li key={e.id} className={e.createdAt > since ? 'fresh' : undefined}>
                  <button className="meal-item" onClick={() => onEdit(e)}>
                    <span className="grow">
                      <span className="item-name">
                        {e.name}
                        <SourceStamp origin={e.origin} />
                      </span>
                      {sub && <span className="item-sub">{sub}</span>}
                    </span>
                    <span className="kcal">{kcal(t.calories)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="meal-macros">
            <MacroLine n={total} />
          </p>
        </>
      )}
      {usual && (
        <UsualButton
          entry={usual}
          label={label}
          onLog={() => {
            const added = store.addEntry({
              date,
              slot,
              name: usual.name,
              nutrients: usual.nutrients,
              servings: usual.servings,
              servingLabel: usual.servingLabel,
              source: usual.source,
              savedMealId: usual.savedMealId,
              barcode: usual.barcode,
              origin: usual.origin,
            })
            toast(`Added ${usual.name} to ${label}`, { label: 'Undo', run: () => store.deleteEntry(added.id) })
          }}
        />
      )}
      {canCopy && (
        <button
          className="pill-btn copy-yesterday"
          onClick={() => {
            const copies = store.copyEntries(addDays(date, -1), date, slot)
            const n = copies.length
            toast(`Copied ${n} item${n === 1 ? '' : 's'} from yesterday`, {
              label: 'Undo',
              run: () => store.deleteEntries(copies.map((c) => c.id)),
            })
          }}
        >
          <IconCopy size={16} /> Copy yesterday's {label.toLowerCase()}
        </button>
      )}
      {!list.length && !usual && !canCopy && <p className="tier-empty">Nothing logged yet</p>}
    </section>
  )
}

/** An empty tier's usual food, logged in one tap. */
function UsualButton({ entry, label, onLog }: { entry: FoodEntry; label: string; onLog: () => void }) {
  const t = entryTotal(entry)
  return (
    <button className="usual-btn" onClick={onLog} aria-label={`Log your usual ${entry.name} to ${label}, ${kcal(t.calories)} kcal`}>
      <span className="grow">
        <span className="muted">Usual: </span>
        {entry.name}
      </span>
      <span className="usual-kcal">
        <IconPlus size={16} strokeWidth={2.6} />
        {kcal(t.calories)}
      </span>
    </button>
  )
}

function WelcomeCard({ onOpenCalculator, onOpenCloud }: { onOpenCalculator: () => void; onOpenCloud?: () => void }) {
  return (
    <section className="card welcome-card" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Welcome to Caltrack</h2>
      <p className="small">
        Your diary is kept on this phone, with no account needed. Start by working out your calorie and protein targets. It takes about 30
        seconds.
      </p>
      <div className="row gap wrap">
        <button className="btn primary" onClick={onOpenCalculator}>
          Set my goals
        </button>
        <button className="btn ghost" onClick={() => store.updateMeta({ onboarded: true })}>
          Use defaults
        </button>
      </div>
      {onOpenCloud && (
        <p className="small">
          Used this app before?{' '}
          <button className="link" onClick={onOpenCloud}>
            Restore from cloud backup
          </button>
        </p>
      )}
      <p className="muted small">Add this page to your home screen to use it like an app, even offline.</p>
    </section>
  )
}

function BackupReminder({
  data,
  now,
  onOpenCloud,
  onOpenBackup,
}: {
  data: AppData
  now: number
  onOpenCloud?: () => void
  onOpenBackup: () => void
}) {
  const last = data.meta.lastBackupAt
  const days = last ? Math.floor((now - last) / 86_400_000) : null
  return (
    <section className="card notice-card" role="region" aria-label="Backup reminder">
      <p className="small">
        <span className="notice-title">{days === null ? 'No backup yet.' : `Last backup ${days} days ago.`}</span> Your diary is kept on
        this phone only. A backup file keeps a copy safe if the phone is lost or the browser's data is cleared.
      </p>
      <div className="row gap wrap">
        {onOpenCloud && (
          <button className="btn primary" onClick={onOpenCloud}>
            Turn on cloud backup
          </button>
        )}
        <button className={`btn ${onOpenCloud ? '' : 'primary'}`} onClick={() => downloadBackup(data)}>
          Download backup
        </button>
        <button className="btn ghost" onClick={() => store.updateMeta({ backupReminderDismissedAt: Date.now() })}>
          Later
        </button>
      </div>
      <button className="link small" onClick={onOpenBackup}>
        More backup options
      </button>
    </section>
  )
}

function CopyMealSheet({ from, slot, onClose }: { from: DateKey; slot: MealSlot | null; onClose: () => void }) {
  return (
    <Sheet open={slot !== null} onClose={onClose} title={slot ? `Copy ${SLOT_LABELS[slot]}` : 'Copy meal'}>
      {slot && <CopyMealBody key={`${from}-${slot}`} from={from} slot={slot} onClose={onClose} />}
    </Sheet>
  )
}

function CopyMealBody({ from, slot, onClose }: { from: DateKey; slot: MealSlot; onClose: () => void }) {
  const t = today()
  const [to, setTo] = useState<DateKey>(from === t ? addDays(t, 1) : t)
  const [toSlot, setToSlot] = useState<MealSlot>(slot)
  const quick = [
    { label: 'Today', d: t },
    { label: 'Tomorrow', d: addDays(t, 1) },
  ].filter((q) => !(q.d === from && toSlot === slot))
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (to === from && toSlot === slot) return
        const copies = store.copyEntries(from, to, slot, toSlot)
        onClose()
        toast(`Copied ${copies.length} item${copies.length === 1 ? '' : 's'} to ${SLOT_LABELS[toSlot]}, ${dayPhrase(to)}`, {
          label: 'Undo',
          run: () => store.deleteEntries(copies.map((c) => c.id)),
        })
      }}
    >
      <div className="row gap wrap">
        {quick.map((q) => (
          <button type="button" key={q.label} className={`chip ${to === q.d ? 'active' : ''}`} onClick={() => setTo(q.d)}>
            {q.label}
          </button>
        ))}
      </div>
      <div className="grid-2">
        <label className="field">
          <span>Date</span>
          <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
        <label className="field">
          <span>Meal</span>
          <select value={toSlot} onChange={(e) => setToSlot(e.target.value as MealSlot)}>
            {MEAL_SLOTS.map((m) => (
              <option key={m} value={m}>
                {SLOT_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button className="btn primary" disabled={to === from && toSlot === slot}>
        Copy to {dayPhrase(to)}
      </button>
    </form>
  )
}

function EntryEditor({ entry, onClose }: { entry: FoodEntry | null; onClose: () => void }) {
  return (
    <Sheet open={!!entry} onClose={onClose} title="Edit entry">
      {entry && <EntryEditorBody key={entry.id} entry={entry} onClose={onClose} />}
    </Sheet>
  )
}

function EntryEditorBody({ entry, onClose }: { entry: FoodEntry; onClose: () => void }) {
  const [slot, setSlot] = useState<MealSlot>(entry.slot)
  return (
        <div className="stack">
          <label className="field">
            <span>Meal</span>
            <select value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
              {MEAL_SLOTS.map((s) => (
                <option key={s} value={s}>
                  {SLOT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <MealForm
            key={entry.id}
            initial={entry}
            submitLabel="Save changes"
            onSubmit={(v) => {
              store.updateEntry(entry.id, {
                name: v.name,
                nutrients: v.nutrients,
                servings: v.servings,
                servingLabel: v.servingLabel,
                slot,
              })
              onClose()
            }}
          />
          <button
            className="btn ghost"
            onClick={() => {
              store.saveMeal({ name: entry.name, nutrients: entry.nutrients, servingLabel: entry.servingLabel, barcode: entry.barcode })
              toast(`Saved "${entry.name}" to My Meals`)
            }}
          >
            <IconStar size={16} /> Save to My Meals
          </button>
          {entry.origin && (
            <p className="muted small">
              Source: <SourceStamp origin={entry.origin} />
            </p>
          )}
          {/* Delete stands apart from the other actions, so it's never hit by accident. */}
          <div className="danger-zone">
            <button
              className="btn danger"
              onClick={() => {
                const copy = entry
                store.deleteEntry(entry.id)
                onClose()
                toast(`Deleted ${copy.name}`, {
                  label: 'Undo',
                  run: () => store.addEntry({ ...copy }),
                })
              }}
            >
              Delete
            </button>
          </div>
        </div>
  )
}

const EXERCISE_PRESETS: { name: string; kcalPerMin: number }[] = [
  { name: 'Walking', kcalPerMin: 4 },
  { name: 'Running', kcalPerMin: 11 },
  { name: 'Cycling', kcalPerMin: 8 },
  { name: 'Weight training', kcalPerMin: 5 },
  { name: 'Swimming', kcalPerMin: 9 },
  { name: 'HIIT', kcalPerMin: 12 },
]

function ExerciseSheet({ open, date, onClose }: { open: boolean; date: DateKey; onClose: () => void }) {
  const [name, setName] = useState('')
  const [minutes, setMinutes] = useState('')
  const [calories, setCalories] = useState('')
  return (
    <Sheet open={open} onClose={onClose} title="Add exercise">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (toNum(calories) <= 0) return
          store.addExercise({ date, name: name.trim() || 'Exercise', calories: Math.round(toNum(calories)), minutes: toNum(minutes) || undefined })
          setName('')
          setMinutes('')
          setCalories('')
          onClose()
        }}
      >
        <div className="row gap wrap">
          {EXERCISE_PRESETS.map((p) => (
            <button
              type="button"
              key={p.name}
              className={`chip ${name === p.name ? 'active' : ''}`}
              onClick={() => {
                setName(p.name)
                if (toNum(minutes)) setCalories(String(Math.round(toNum(minutes) * p.kcalPerMin)))
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Activity</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 5k run" />
        </label>
        <div className="grid-2">
          <NumberField
            label="Duration"
            value={minutes}
            suffix="min"
            step="1"
            onChange={(v) => {
              setMinutes(v)
              const preset = EXERCISE_PRESETS.find((p) => p.name === name)
              if (preset && toNum(v)) setCalories(String(Math.round(toNum(v) * preset.kcalPerMin)))
            }}
          />
          <NumberField label="Calories burned" value={calories} onChange={setCalories} suffix="kcal" step="1" />
        </div>
        <p className="muted small">Preset estimates are rough averages, so use your watch's number if you have one. Exercise isn't added to your calorie budget.</p>
        <button className="btn primary" disabled={toNum(calories) <= 0}>
          Add exercise
        </button>
      </form>
    </Sheet>
  )
}
