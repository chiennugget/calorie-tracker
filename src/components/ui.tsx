import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import type { Nutrients } from '../lib/types'
import { IconChevronLeft, IconX } from './Icons'

/**
 * Locks page scrolling while any sheet is open. iOS Safari ignores
 * `overflow: hidden` on <body>, so the body is pinned with position: fixed
 * and the scroll position is restored afterwards.
 */
let lockCount = 0
let savedScrollY = 0
function lockScroll() {
  if (lockCount++ > 0) return
  savedScrollY = window.scrollY
  const b = document.body.style
  b.position = 'fixed'
  b.top = `-${savedScrollY}px`
  b.left = '0'
  b.right = '0'
  b.overflow = 'hidden'
}
function unlockScroll() {
  if (--lockCount > 0) return
  lockCount = 0
  const b = document.body.style
  b.position = b.top = b.left = b.right = b.overflow = ''
  window.scrollTo(0, savedScrollY)
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  tall = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** Fixed near-full height, so content (e.g. a search box) never jumps as results change. */
  tall?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  useEffect(() => {
    if (!open) return
    lockScroll()
    return unlockScroll
  }, [open])
  return (
    <dialog
      ref={ref}
      className={`sheet ${tall ? 'tall' : ''}`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      {open && (
        <div className="sheet-inner">
          <header className="sheet-head">
            <h2>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <IconX size={18} strokeWidth={2.4} />
            </button>
          </header>
          <div className="sheet-body">{children}</div>
        </div>
      )}
    </dialog>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  suffix,
  step = 'any',
  min = 0,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  suffix?: string
  step?: string
  min?: number
  autoFocus?: boolean
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-wrap">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  )
}

export function ProgressBar({ value, goal, className = '' }: { value: number; goal: number; className?: string }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0
  const over = goal > 0 && value > goal * 1.02
  return (
    <div className={`bar ${className} ${over ? 'over' : ''}`}>
      <div style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Ring({
  value,
  goal,
  size = 120,
  stroke = 10,
  className = '',
  children,
}: {
  value: number
  goal: number
  size?: number
  stroke?: number
  className?: string
  children?: ReactNode
}) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = goal > 0 ? Math.min(1, value / goal) : 0
  const over = goal > 0 && value > goal
  return (
    <div className={`ring ${className}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className={`ring-fill ${over ? 'over' : ''}`}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  )
}

export function MacroLine({ n, className = '' }: { n: Nutrients; className?: string }) {
  return (
    <span className={`macro-line ${className}`}>
      <b className="p"><abbr title="protein">P</abbr> {fmt(n.protein)}</b> <b className="c"><abbr title="carbs">C</abbr> {fmt(n.carbs)}</b>{' '}
      <b className="f"><abbr title="fat">F</abbr> {fmt(n.fat)}</b>
      <span className="sr-only"> grams</span>
    </span>
  )
}

export const fmt = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString()
export const kcal = (n: number) => Math.round(n).toLocaleString()

/** One choice from a few, as a radio group (arrow keys move the choice, like native radios). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  /** Accessible name for the group, e.g. "Portion". */
  label?: string
}) {
  const move = (e: ReactKeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = options[(i + step + options.length) % options.length]
    onChange(next.value)
    const buttons = (e.currentTarget.parentElement?.querySelectorAll('button') ?? []) as NodeListOf<HTMLButtonElement>
    buttons[(i + step + options.length) % options.length]?.focus()
  }
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => move(e, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function toNum(s: string): number {
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}

/** "‹ Back" link used inside sheets, with the same chevron as the top bar. */
export function BackLink({ label = 'Back', onClick }: { label?: string; onClick: () => void }) {
  return (
    <button type="button" className="link back" onClick={onClick}>
      <IconChevronLeft size={18} strokeWidth={2.6} />
      {label}
    </button>
  )
}

/** Signed number with a true minus sign (−0.4, +1.2) for tabular stats. */
export const signed = (n: number, text: string | number = Math.abs(n)) => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${text}`
