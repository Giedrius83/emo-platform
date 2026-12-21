import { Activity, Brain, Droplet, HeartPulse, Thermometer } from 'lucide-react'
import { useLive, vitals, type Vitals } from '../lib/live.ts'
import Figure from '../scene/Figure.tsx'
import { Spark, type Series } from './gauges.tsx'

const state = (v: Vitals) => (v.heartRate > 100 ? 'raised' : v.heartRate < 50 ? 'low' : 'stable')

export default function BioPanel({ className = '' }: { className?: string }) {
  const { now, history } = useLive(vitals)
  const live = now?.live ?? []
  const line = (key: keyof Omit<Vitals, 'live'>, tone: Series['tone'], label: string): Series => ({ tone, label, values: history.map((v) => v[key]) })
  const cards = now
    ? [
        { keys: ['heartRate'], name: 'Heart rate', icon: HeartPulse, value: String(now.heartRate), unit: 'BPM', note: state(now), series: [line('heartRate', 'cyan', 'Heart')], min: 45, max: 120, digits: 0 },
        { keys: ['systolic', 'diastolic'], name: 'Blood pressure', icon: Activity, value: `${now.systolic}/${now.diastolic}`, unit: 'mmHg', series: [line('systolic', 'gold', 'Upper'), line('diastolic', 'cyan', 'Lower')], min: 50, max: 150, digits: 0 },
        { keys: ['spo2'], name: 'SpO₂', icon: Droplet, value: String(now.spo2), unit: '%', series: [line('spo2', 'cyan', 'SpO₂')], min: 90, max: 100, digits: 0 },
        { keys: ['temperature'], name: 'Core temp', icon: Thermometer, value: now.temperature.toFixed(1), unit: '°C', series: [line('temperature', 'gold', 'Temp')], min: 36, max: 38, digits: 1 },
        { keys: ['focus'], name: 'Focus activity', icon: Brain, value: String(now.focus), unit: '%', series: [line('focus', 'cyan', 'Focus')], min: 0, max: 100, digits: 0 },
      ]
    : []
  return (
    <section className={`panel bracket relative flex min-h-0 flex-col overflow-hidden p-4 ${className}`} aria-label="Biometric diagnostics">
      <header className="z-10 flex items-start justify-between gap-2">
        <div>
          <h2 className="heading">Biometric diagnostics</h2>
          <p className="text-[14px] leading-tight text-cyan">Subject 001</p>
        </div>
        <span className={`tag ${live.length ? 'text-cyan' : 'text-gold'}`}>{live.length === 6 ? 'LIVE' : live.length ? 'PARTLY LIVE' : 'SIMULATED'}</span>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[1.5fr_1fr]">
        <div className="relative -mr-2 -ml-4 min-h-0">
          <Figure />
        </div>
        <ul className="flex min-h-0 flex-col justify-evenly gap-1.5 overflow-y-auto py-1">
          {cards.map((c) => (
            <li key={c.name}>
              <div className="flex items-center justify-between gap-1">
                <span className="label">{c.name}</span>
                <c.icon size={17} className="flex-none text-cyan" aria-hidden="true" />
              </div>
              <p className="whitespace-nowrap leading-tight">
                <span className="num glow text-[clamp(19px,2.9vh,27px)] font-medium text-gold">{c.value}</span> <span className="text-[15px] text-ink">{c.unit}</span>
                {c.note && <span className="ml-1.5 text-[14px] text-cyan">{c.note}</span>}
              </p>
              <Spark series={c.series} min={c.min} max={c.max} digits={c.digits} step={1} height="clamp(24px, 3.8vh, 52px)" />
              {live.length > 0 && live.length < 6 && !c.keys.every((k) => live.includes(k)) && <span className="text-[12px] text-gold">Simulated</span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
