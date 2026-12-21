import { useId, useState, type ReactNode } from 'react'

type Tone = 'cyan' | 'gold'
const COLOR = { cyan: 'var(--color-cyan)', gold: 'var(--color-gold)' }

export interface Series {
  tone: Tone
  label: string
  values: (number | null)[]
}

/** A small area chart. Pointing at it, or tapping it, reads out the value at that moment. */
export function Spark({ series, min = 0, max, unit = '', step, height = 'clamp(28px, 4.4vh, 58px)', digits = 0 }: { series: Series[]; min?: number; max?: number; unit?: string; step: number; height?: string; digits?: number }) {
  const id = useId()
  const [at, setAt] = useState<number | null>(null)
  const all = series.flatMap((s) => s.values).filter((v) => v !== null)
  const top = max ?? Math.max(1, ...all) * 1.15
  const y = (v: number) => 32 - (Math.min(1, Math.max(0, (v - min) / (top - min || 1))) * 30)
  const length = series[0].values.length
  // A feed that has just started fills the width at once.
  const count = Math.max(2, length)
  const x = (i: number) => (i / (count - 1)) * 100
  const index = at === null ? null : Math.min(length - 1, Math.max(0, Math.round(at * (count - 1))))
  return (
    <div
      className="relative touch-pan-y"
      style={{ height }}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        setAt((e.clientX - box.left) / box.width)
      }}
      onPointerLeave={() => setAt(null)}
    >
      <svg viewBox="0 0 100 34" preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
        <path d="M0 33H100M0 17H100" stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="1 4" />
        {series.map((s) => {
          const points = s.values.map((v, i) => (v === null ? null : `${x(i).toFixed(2)} ${y(v).toFixed(2)}`)).filter(Boolean)
          if (points.length < 2) return null
          const line = `M${points.join('L')}`
          return (
            <g key={s.label}>
              <linearGradient id={`${id}${s.tone}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={COLOR[s.tone]} stopOpacity="0.42" />
                <stop offset="1" stopColor={COLOR[s.tone]} stopOpacity="0.02" />
              </linearGradient>
              <path d={`${line}V33H${points[0]!.split(' ')[0]}Z`} fill={`url(#${id}${s.tone})`} />
              <path d={line} fill="none" stroke={COLOR[s.tone]} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>
          )
        })}
      </svg>
      {index !== null && series[0].values[index] !== undefined && (
        <>
          <span className="pointer-events-none absolute inset-y-0 w-px bg-ink/60" style={{ left: `${x(index)}%` }} />
          <span className="tip" style={{ left: `${Math.min(78, Math.max(22, x(index)))}%` }}>
            {series.map((s) => (
              <span key={s.label} className="block">
                {series.length > 1 && `${s.label} `}
                {s.values[index]?.toFixed(digits) ?? 'none'}
                {unit}
              </span>
            ))}
            <span className="text-dim">{index === length - 1 ? 'now' : `${Math.round((length - 1 - index) * step)} s ago`}</span>
          </span>
        </>
      )}
    </div>
  )
}

/** The ring from the drawing: a thick arc for the value inside two thin turning ones. */
export function Ring({ value, tone = 'cyan', active = false, children }: { value: number | null; tone?: Tone; active?: boolean; children: ReactNode }) {
  const share = Math.min(1, Math.max(0, (value ?? 0) / 100))
  const main = COLOR[tone]
  const other = COLOR[tone === 'cyan' ? 'gold' : 'cyan']
  const around = 2 * Math.PI * 40
  return (
    <div className={`relative aspect-square w-full ${active ? 'ring-active' : ''}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full" aria-hidden="true">
        <g className="spin-slow" style={{ transformOrigin: '60px 60px' }}>
          <circle cx="60" cy="60" r="56" fill="none" stroke={other} strokeWidth="0.8" strokeDasharray="58 14 90 30" opacity="0.75" />
        </g>
        <g className="spin-back" style={{ transformOrigin: '60px 60px' }}>
          <circle cx="60" cy="60" r="50.5" fill="none" stroke={main} strokeWidth="1" strokeDasharray="2 4" opacity="0.5" />
        </g>
        <circle cx="60" cy="60" r="40" fill="none" stroke={main} strokeWidth="9" opacity="0.13" />
        <circle
          className="ring-value"
          cx="60"
          cy="60"
          r="40"
          fill="none"
          stroke={main}
          strokeWidth="9"
          strokeDasharray={`${share * around} ${around}`}
          transform="rotate(-90 60 60)"
          style={{ transition: 'stroke-dasharray 900ms ease-out' }}
        />
        <circle cx="60" cy="60" r="33" fill="none" stroke={main} strokeWidth="0.6" opacity="0.45" />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center leading-tight">{children}</div>
    </div>
  )
}

export function Bar({ value, tone = 'cyan' }: { value: number | null; tone?: Tone }) {
  return (
    <div className="bar" aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%`, background: COLOR[tone] }} />
    </div>
  )
}
