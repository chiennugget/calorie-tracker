import { Fragment, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Segmented, kcal, signed } from '../components/ui'
import { addDays, formatShort, fromDateKey, lastNDays, today } from '../lib/date'
import { daySummary, entriesFor, loggingStreak, sumEntries, trendWeights } from '../lib/nutrition'
import { adaptiveCalorieGoal, estimateTdee, projectGoalDate, weekBudget, weeklyRateAt } from '../lib/insights'
import { store } from '../lib/useStore'
import { toast } from '../components/toast'
import { displayWeight } from '../lib/units'
import type { AppData } from '../lib/types'
import { MEAL_SLOTS, SLOT_LABELS } from '../lib/types'

export function Progress({ data }: { data: AppData }) {
  const [range, setRange] = useState<'7' | '30' | '90'>('7')
  const days = useMemo(() => lastNDays(today(), Number(range)), [range])
  const summaries = useMemo(() => days.map((d) => daySummary(data, d)), [data, days])
  const logged = summaries.filter((s) => s.logged)
  const goal = data.settings.goals.calories

  const avg = (f: (s: (typeof summaries)[number]) => number) =>
    logged.length ? logged.reduce((a, s) => a + f(s), 0) / logged.length : 0
  const avgCal = avg((s) => s.food.calories)
  const avgP = avg((s) => s.food.protein)
  const avgC = avg((s) => s.food.carbs)
  const avgF = avg((s) => s.food.fat)
  const avgEx = avg((s) => s.exercise)
  const daysUnder = logged.filter((s) => s.remaining >= 0).length

  const chart = summaries.map((s) => ({
    date: s.date,
    calories: Math.round(s.food.calories),
    over: s.remaining < 0,
  }))

  const goals = data.settings.goals
  const macros = [
    { key: 'p', name: 'Protein', g: avgP, goal: goals.protein },
    { key: 'c', name: 'Carbs', g: avgC, goal: goals.carbs },
    { key: 'f', name: 'Fat', g: avgF, goal: goals.fat },
  ]
  const streak = loggingStreak(data, today())

  const bySlot = MEAL_SLOTS.map((slot) => {
    const total = logged.reduce((a, s) => a + sumEntries(entriesFor(data, s.date, slot)).calories, 0)
    return { slot, avg: logged.length ? total / logged.length : 0 }
  })
  const slotTotal = bySlot.reduce((a, b) => a + b.avg, 0)

  // Round y-axis steps (500 kcal, or 1,000 above 3,000) that always clear the goal line.
  const yTop = Math.max(goal * 1.08, ...chart.map((c) => c.calories))
  const yStep = yTop > 3000 ? 1000 : 500
  const yTicks = Array.from({ length: Math.ceil(yTop / yStep) + 1 }, (_, i) => i * yStep)

  const t = today()
  const tdeeEst = useMemo(() => estimateTdee(data, t), [data, t])
  const projection = useMemo(() => projectGoalDate(data, t), [data, t])
  const profile = data.settings.profile
  const adaptiveGoal = tdeeEst && profile ? adaptiveCalorieGoal(tdeeEst.tdee, profile) : null
  // The suggestion never goes below a safe floor; when that floor applies, the real rate is slower than the profile's.
  const rateAtGoal = tdeeEst && adaptiveGoal !== null ? weeklyRateAt(tdeeEst.tdee, adaptiveGoal) : null
  const floored = profile?.goal === 'lose' && rateAtGoal !== null && rateAtGoal < profile.ratePerWeekKg - 0.05
  const unit = data.settings.weightUnit
  const week = weekBudget(data, t)

  return (
    <div className="screen">
      <div className="tingkat">
        {/* The lid: this week's budget, whatever range the tiers below show. */}
        <section className="lid-wrap" aria-label="This week">
          <div className="lid-handle" aria-hidden />
          <div className="lid">
            <div className="lid-figs">
              <p className="lid-fig">
                <span className="hero-number">{kcal(Math.abs(week.remaining))}</span>
                <span className="unit">kcal</span>
                <span className="lid-label">{week.remaining < 0 ? 'over this week' : 'left this week'}</span>
              </p>
              {/* Only suggest a daily figure when it's a sensible one: "eat 3,600 a day" is not advice. */}
              {week.daysLeft > 1 && week.remaining > 0 && week.perDayLeft <= goal ? (
                <p className="lid-fig">
                  <span className="side-number">{kcal(week.perDayLeft)}</span>
                  <span className="unit">kcal</span>
                  <span className="lid-label">a day keeps you on track</span>
                </p>
              ) : (
                <p className="lid-fig">
                  <span className="side-number">{week.daysLeft}</span>
                  <span className="lid-label">{week.daysLeft === 1 ? 'day to go' : 'days to go'}</span>
                </p>
              )}
            </div>
            <div
              className="lid-meter"
              role="progressbar"
              aria-label="Weekly calories"
              aria-valuemin={0}
              aria-valuemax={week.budget}
              aria-valuenow={Math.round(week.eaten)}
            >
              <div style={{ width: `${Math.min(100, (week.eaten / Math.max(1, week.budget)) * 100)}%` }} />
            </div>
            <p className="lid-sub">
              <span>
                Eaten <b>{kcal(week.eaten)}</b> of {kcal(week.budget)}
              </span>
              {week.daysLeft > 1 && week.perDayLeft > goal && <span>Under budget so far</span>}
              {week.skippedDays > 0 && (
                <span>
                  {week.skippedDays} unlogged {week.skippedDays === 1 ? 'day' : 'days'} left out
                </span>
              )}
            </p>
          </div>
        </section>

        <section className="tier">
          <div className="row between">
            <h3>Calories</h3>
            {logged.length > 0 && (
              <span className="kcal">
                {kcal(avgCal)}
                <span className="unit"> kcal a day</span>
              </span>
            )}
          </div>
          <Segmented
            label="Range"
            value={range}
            onChange={setRange}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
          />
          <p className="muted small">
            {logged.length ? (
              <>
                <b>{daysUnder}</b> of {logged.length} logged {logged.length === 1 ? 'day' : 'days'} on target · <b>{streak}</b>{' '}
                {streak === 1 ? 'day' : 'days'} logged in a row
                {avgEx > 0 && (
                  <>
                    {' '}
                    · <b>{kcal(avgEx)}</b> kcal exercise a day
                  </>
                )}
              </>
            ) : (
              <>Nothing logged in the last {range} days.</>
            )}
          </p>
          <div className="chart" role="img" aria-label={`Calories eaten each day for the last ${range} days, against your ${kcal(goal)} kcal goal. ${daysUnder} of ${logged.length} logged days on target.`}>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chart} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--grid)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => (range === '7' ? fromDateKey(d).toLocaleDateString(undefined, { weekday: 'narrow' }) : formatShort(d))}
                  tick={{ fontSize: 12, fill: 'var(--muted)' }}
                  interval={range === '7' ? 0 : 'preserveStartEnd'}
                  minTickGap={range === '7' ? 0 : 16}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: 'var(--muted)' }}
                  axisLine={false}
                  tickLine={false}
                  domain={[0, yTicks.at(-1)!]}
                  ticks={yTicks}
                />
                <Tooltip
                  labelFormatter={(l) => formatShort(String(l))}
                  formatter={(v) => [`${v} kcal`, 'Eaten']}
                  cursor={{ fill: 'var(--grid)' }}
                  contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8 }}
                />
                <ReferenceLine y={goal} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: 'Goal', position: 'insideTopRight', fontSize: 11, fill: 'var(--muted)' }} />
                <Bar dataKey="calories" radius={[8, 8, 8, 8]} isAnimationActive={false}>
                  {chart.map((c) => (
                    // Over-goal days are drawn in ink rather than alarm red: information, not failure.
                    <Cell key={c.date} fill={c.over ? 'var(--text)' : 'var(--accent)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="tier">
          <h3>Average macros</h3>
          <p className="muted small">Average per logged day, against your daily goal</p>
          {logged.length > 0 ? (
            <ul className="macro-bars">
              {macros.map((m) => (
                <li key={m.key} className={m.key}>
                  <div className="row between">
                    <span className="item-name">{m.name}</span>
                    <span className="kcal">
                      {Math.round(m.g)}
                      <span className="unit"> of {m.goal} g</span>
                    </span>
                  </div>
                  <div className="share-bar" aria-hidden>
                    <div style={{ width: `${m.goal > 0 ? Math.min(100, (m.g / m.goal) * 100) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Log some food to see your macros.</p>
          )}
        </section>

        <section className="tier" aria-labelledby="by-meal-title">
          <h3 id="by-meal-title">Calories by meal</h3>
          <p className="muted small">Your average logged day, packed tier by tier</p>
          {slotTotal > 0 ? (
            // A small tingkat: each tier's height follows that meal's share of the day.
            <div className="pack">
              <div className="pack-cap" aria-hidden>
                <span className="pack-handle" />
                <span className="pack-lid" />
              </div>
              <span />
              {bySlot.map((b) => {
                const share = b.avg / slotTotal
                return (
                  <Fragment key={b.slot}>
                    <span className={`pack-tier ${b.slot}`} style={{ height: `${Math.round(30 + share * 150)}px` }} aria-hidden />
                    <p className="pack-label">
                      <span className="item-name">{SLOT_LABELS[b.slot]}</span>
                      <span className="kcal">
                        {kcal(b.avg)}
                        <span className="unit"> kcal · {Math.round(share * 100)}%</span>
                      </span>
                    </p>
                  </Fragment>
                )
              })}
            </div>
          ) : (
            <p className="muted">Log some food to see how your day splits.</p>
          )}
        </section>

        <section className="tier">
          <h3>Weight</h3>
          {(() => {
            // Same anchor as the Weight tab's "this week": the last trend point at or before the start of the range.
            const all = trendWeights(data.weighIns)
            const start = addDays(t, -Number(range))
            const base = [...all].reverse().find((p) => p.date <= start) ?? all.find((p) => p.date >= days[0])
            const last = all.at(-1)
            if (!base || !last || base === last) return <p className="muted">Log weigh-ins on the Weight tab to see changes here.</p>
            const diff = last.trend - base.trend
            return (
              <div className="weight-change">
                <p className={`weight-change-value ${diff <= 0 ? 'down' : 'up'}`} aria-label={`${diff <= 0 ? 'Down' : 'Up'} ${displayWeight(Math.abs(diff), unit)} ${unit}`}>
                  {signed(diff, displayWeight(Math.abs(diff), unit))}
                  <span className="unit"> {unit}</span>
                </p>
                <p className="muted small">Trend weight change over the last {range} days</p>
              </div>
            )
          })()}
        </section>

        <section className="tier" aria-labelledby="maint-title">
          <h3 id="maint-title">Your real maintenance</h3>
          {tdeeEst ? (
            <div className="stack-tight">
              <p>
                Over the last 4 weeks you averaged <b>{kcal(tdeeEst.avgIntake)} kcal</b> a day and your trend weight moved{' '}
                <b>
                  {tdeeEst.kgPerWeek > 0 ? '+' : ''}
                  {displayWeight(tdeeEst.kgPerWeek, unit)} {unit}/week
                </b>
                . That puts your maintenance at about <b>{kcal(tdeeEst.tdee)} kcal/day</b>.
              </p>
              {adaptiveGoal !== null && profile && profile.goal !== 'maintain' && Math.abs(adaptiveGoal - goal) >= 50 && (
                <>
                  {floored && rateAtGoal !== null ? (
                    <p className="small">
                      Aim for <b>{kcal(adaptiveGoal)} kcal</b> instead of {kcal(goal)}. That's the lowest we suggest, so you'd lose about{' '}
                      {displayWeight(rateAtGoal, unit)} {unit} a week rather than {displayWeight(profile.ratePerWeekKg, unit)} {unit}.
                    </p>
                  ) : (
                    <p className="small">
                      To {profile.goal} {displayWeight(profile.ratePerWeekKg, unit)} {unit}/week, aim for <b>{kcal(adaptiveGoal)} kcal</b> instead of{' '}
                      {kcal(goal)}.
                    </p>
                  )}
                  <button
                    className="btn primary"
                    onClick={() => {
                      const prev = data.settings.goals
                      store.updateSettings({ goals: { ...prev, calories: adaptiveGoal } })
                      toast(`Calorie goal set to ${kcal(adaptiveGoal)}`, { label: 'Undo', run: () => store.updateSettings({ goals: prev }) })
                    }}
                  >
                    Use {kcal(adaptiveGoal)} kcal as my goal
                  </button>
                </>
              )}
            </div>
          ) : (
            <p className="muted small">
              Log your food on at least 10 days and weigh in a few times over 2+ weeks. The app then works out your real maintenance from
              what you ate and how your weight moved. That's usually more accurate than any formula.
            </p>
          )}
          {projection && (
            <p className="small">
              At your current pace ({displayWeight(Math.abs(projection.kgPerWeek), unit)} {unit}/week) you'll reach your goal weight around{' '}
              <b>{fromDateKey(projection.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</b> (
              {Math.round(projection.weeks)} weeks).
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
