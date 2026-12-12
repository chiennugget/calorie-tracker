import { useMemo, useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from '../components/toast'
import { NumberField, Segmented, signed, toNum } from '../components/ui'
import { addDays, dayPhrase, formatDayLabel, formatShort, fromDateKey, today } from '../lib/date'
import { trendWeights } from '../lib/nutrition'
import { projectGoalDate } from '../lib/insights'
import { displayWeight, inputWeightToKg } from '../lib/units'
import { store } from '../lib/useStore'
import type { AppData, WeighIn } from '../lib/types'

type Range = '30' | '90' | '365' | 'all'

/** History rows shown before "Show all". */
const HISTORY_ROWS = 8

export function Weight({ data }: { data: AppData }) {
  const unit = data.settings.weightUnit
  const todays = data.weighIns.find((w) => w.date === today())
  const [date, setDate] = useState(today())
  const [value, setValue] = useState(todays ? String(displayWeight(todays.weightKg, unit)) : '')
  const [note, setNote] = useState('')
  const [range, setRange] = useState<Range>('90')
  const [more, setMore] = useState(false)
  const [allHistory, setAllHistory] = useState(false)
  // True after a history row is tapped: the form then edits that day and offers Delete.
  const [editing, setEditing] = useState(false)
  const formRef = useRef<HTMLElement>(null)
  // Every weight reads to one decimal, so 78.0 lines up with 78.1.
  const w1 = (kg: number) => displayWeight(kg, unit).toFixed(1)

  const series = useMemo(() => trendWeights(data.weighIns), [data.weighIns])
  const visible = useMemo(() => {
    if (range === 'all') return series
    const from = addDays(today(), -Number(range))
    return series.filter((p) => p.date >= from)
  }, [series, range])
  const chart = visible.map((p) => ({
    date: p.date,
    weight: displayWeight(p.weight, unit),
    trend: displayWeight(p.trend, unit),
  }))
  // Even, whole-number y ticks (1, 2 or 5 apart) that hold every point and the goal line.
  const yAxis = useMemo(() => {
    const goal = data.settings.profile?.goalWeightKg
    const values = chart.flatMap((c) => [c.weight, c.trend])
    if (!values.length) return { domain: [0, 1] as [number, number], ticks: [0, 1] }
    // Show the goal line only when it sits near the data; a far goal would flatten the trend.
    const g = goal ? displayWeight(goal, unit) : undefined
    if (g !== undefined && g >= Math.min(...values) - 2 && g <= Math.max(...values) + 2) values.push(g)
    const lo = Math.min(...values) - 0.5
    const hi = Math.max(...values) + 0.5
    const step = hi - lo <= 6 ? 1 : hi - lo <= 14 ? 2 : 5
    const start = Math.floor(lo / step) * step
    const end = Math.ceil(hi / step) * step
    const ticks = Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + i * step)
    return { domain: [start, end] as [number, number], ticks }
  }, [chart, data.settings.profile?.goalWeightKg, unit])

  const latest = series.at(-1)
  const first = series[0]
  const weekAgo = [...series].reverse().find((p) => p.date <= addDays(latest?.date ?? today(), -7))
  const goalKg = data.settings.profile?.goalWeightKg
  const projection = useMemo(() => projectGoalDate(data, today()), [data])

  const change = (from?: number, to?: number) =>
    from === undefined || to === undefined ? '—' : `${signed(to - from, displayWeight(Math.abs(to - from), unit))} ${unit}`
  // Progress from where you started towards the goal weight, 0–100.
  const goalPct =
    goalKg && first && latest && first.trend !== goalKg
      ? Math.max(0, Math.min(100, ((first.trend - latest.trend) / (first.trend - goalKg)) * 100))
      : null
  const exists = data.weighIns.some((w) => w.date === date)
  const history = useMemo(() => [...data.weighIns].sort((a, b) => b.date.localeCompare(a.date)), [data.weighIns])
  const shownHistory = allHistory ? history : history.slice(0, HISTORY_ROWS)

  // Tapping a history row loads it into the form above, where it can be corrected or deleted.
  const edit = (w: WeighIn) => {
    setDate(w.date)
    setValue(w1(w.weightKg))
    setNote(w.note ?? '')
    setMore(w.date !== today() || !!w.note)
    setEditing(true)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    formRef.current?.querySelector('input')?.focus({ preventScroll: true })
  }
  const cancel = () => {
    setDate(today())
    setValue(todays ? w1(todays.weightKg) : '')
    setNote('')
    setMore(false)
    setEditing(false)
  }
  const remove = () => {
    const w = data.weighIns.find((x) => x.date === date)
    if (!w) return
    store.deleteWeight(w.date)
    setDate(today())
    setValue('')
    setNote('')
    setMore(false)
    setEditing(false)
    toast(`Deleted weigh-in for ${dayPhrase(w.date)}`, { label: 'Undo', run: () => store.logWeight(w) })
  }

  return (
    <div className="screen">
      <div className="tingkat">
        <section className="lid-wrap" aria-label="Weight summary">
          <div className="lid-handle" aria-hidden />
          <div className="lid">
            {latest ? (
              <>
                <div className="lid-figs">
                  <p className="lid-fig">
                    <span className="hero-number">{w1(latest.trend)}</span>
                    <span className="unit">{unit}</span>
                    <span className="lid-label">trend weight</span>
                  </p>
                  {weekAgo && (
                    <p className="lid-fig">
                      <span className="side-number">{signed(latest.trend - weekAgo.trend, displayWeight(Math.abs(latest.trend - weekAgo.trend), unit))}</span>
                      <span className="unit">{unit}</span>
                      <span className="lid-label">this week</span>
                    </p>
                  )}
                </div>
                {goalKg && goalPct !== null && (
                  <div
                    className="lid-meter"
                    role="progressbar"
                    aria-label="Progress to goal weight"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(goalPct)}
                  >
                    <div style={{ width: `${goalPct}%` }} />
                  </div>
                )}
                <p className="lid-sub">
                  <span>
                    Last weigh-in <b>{w1(latest.weight)}</b> {unit}
                  </span>
                  {goalKg && (
                    <span>
                      <b>{change(latest.trend, goalKg).replace(/^[+\u2212]/, '')}</b> to {displayWeight(goalKg, unit)} {unit}
                    </span>
                  )}
                  {goalKg && projection && (
                    <span>
                      Around <b>{fromDateKey(projection.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</b>
                    </span>
                  )}
                </p>
              </>
            ) : (
              <p className="lid-empty">Your trend weight shows here after your first weigh-in.</p>
            )}
          </div>
        </section>

        <section className="tier weigh-form" ref={formRef}>
          <h3>{editing && exists ? `Weigh-in, ${formatDayLabel(date)}` : 'Log weigh-in'}</h3>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const v = toNum(value)
              if (v <= 0) return
              store.logWeight({ date, weightKg: inputWeightToKg(v, unit), note: note.trim() || undefined })
              setNote('')
              setEditing(false)
              toast(`Logged ${v} ${unit} for ${dayPhrase(date)}`)
            }}
          >
            <div className="weigh-row">
              <NumberField label="Weight" value={value} onChange={setValue} suffix={unit} step="0.1" />
              <button className="btn primary" disabled={toNum(value) <= 0}>
                {exists ? 'Update' : 'Save'}
              </button>
            </div>
            {more ? (
              <div className="grid-2">
                <label className="field">
                  <span>Date</span>
                  <input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} />
                </label>
                <label className="field">
                  <span>Note (optional)</span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. after holiday" />
                </label>
              </div>
            ) : (
              <button type="button" className="link small text-left" onClick={() => setMore(true)}>
                {date === today() ? 'Today' : formatDayLabel(date)} · Change date or add a note
              </button>
            )}
            <p className="muted small">Weigh in first thing in the morning, after the bathroom, for consistent numbers.</p>
            {editing && exists && (
              <div className="danger-zone weigh-edit-actions">
                <button type="button" className="btn" onClick={cancel}>
                  Cancel
                </button>
                <button type="button" className="btn danger" onClick={remove}>
                  Delete weigh-in
                </button>
              </div>
            )}
          </form>
        </section>

        {latest && (
          <section className="tier">
            <div className="row between">
              <h3>Trend</h3>
              <span className="muted small">
                {change(first?.weight, latest.weight)} since {formatShort(first?.date ?? today())}
              </span>
            </div>
            <Segmented
              label="Chart range"
              value={range}
              onChange={setRange}
              options={[
                { value: '30', label: '30d' },
                { value: '90', label: '90d' },
                { value: '365', label: '1y' },
                { value: 'all', label: 'All' },
              ]}
            />
            {chart.length > 1 ? (
              <div className="chart">
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={chart} margin={{ top: 10, right: 8, bottom: 0, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={formatShort} tick={{ fontSize: 11, fill: 'var(--muted)' }} minTickGap={24} axisLine={false} tickLine={false} />
                    <YAxis domain={yAxis.domain} ticks={yAxis.ticks} interval={0} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      labelFormatter={(l) => formatShort(String(l))}
                      formatter={(v, n) => [`${v} ${unit}`, n === 'trend' ? 'Trend' : 'Weight']}
                      contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8 }}
                    />
                    {goalKg && <ReferenceLine y={displayWeight(goalKg, unit)} stroke="var(--good)" strokeDasharray="4 4" />}
                    <Line type="monotone" dataKey="weight" stroke="var(--muted)" strokeWidth={0} dot={{ r: 2.5, fill: 'var(--muted)' }} isAnimationActive={false} />
                    <Line type="monotone" dataKey="trend" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
                <p className="muted small">Dots are daily weigh-ins; the line is your smoothed trend, which ignores day-to-day water swings.</p>
              </div>
            ) : (
              <p className="muted">Log at least two weigh-ins to see your chart.</p>
            )}
          </section>
        )}

        {series.length > 0 && (
          <section className="tier">
            <div className="row between">
              <h3>History</h3>
              <span className="muted small">Tap a day to change it</span>
            </div>
            <ul className="list">
              {shownHistory.map((w) => (
                <li key={w.date} className="list-item">
                  <button type="button" className="plain history-row" onClick={() => edit(w)} aria-current={editing && w.date === date ? 'true' : undefined}>
                    <span>
                      <span className="item-name">{formatDayLabel(w.date)}</span>
                      {w.note && <span className="muted small">{w.note}</span>}
                    </span>
                    <span className="kcal">
                      {w1(w.weightKg)}
                      <span className="unit"> {unit}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {history.length > HISTORY_ROWS && (
              <button type="button" className="link small text-left" onClick={() => setAllHistory((v) => !v)} aria-expanded={allHistory}>
                {allHistory ? 'Show fewer' : `Show all ${history.length} weigh-ins`}
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
