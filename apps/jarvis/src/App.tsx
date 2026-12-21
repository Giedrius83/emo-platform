import { Activity, ChevronDown, ChevronUp, Cpu, Terminal } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import BioPanel from './hud/BioPanel.tsx'
import { BottomStrip, TopBar } from './hud/Bars.tsx'
import { Charts, RoutingLog } from './hud/Analytics.tsx'
import CommandBar from './hud/CommandBar.tsx'
import Conversation from './hud/Conversation.tsx'
import { ClearanceDialog, Settings } from './hud/Dialogs.tsx'
import Files from './hud/Files.tsx'
import { Memories, Tasks } from './hud/Lists.tsx'
import SystemPanel from './hud/SystemPanel.tsx'
import { useAgent, type Agent } from './lib/useAgent.ts'
import Globe from './scene/Globe.tsx'

const STARTERS = {
  pc: ['What is taking up space on my PC?', 'Summarise my newest note', 'Give me my briefing'],
  web: ['What is in the news today?', 'Set a 10 minute timer for pasta', 'Give me my briefing'],
}

function Module({ tabs, extra, className = '' }: { tabs: [string, ReactNode][]; extra?: ReactNode; className?: string }) {
  const [at, setAt] = useState(0)
  return (
    <section className={`panel bracket flex min-h-0 min-w-0 flex-col ${className}`} style={{ '--corner': '9px' } as React.CSSProperties}>
      <div className="flex items-center overflow-x-auto border-b border-line px-1" role="tablist">
        {tabs.map(([name], i) => (
          <button key={name} role="tab" aria-selected={i === at} className="tab" onClick={() => setAt(i)}>
            {name}
          </button>
        ))}
        <span className="flex-1" />
        {extra}
      </div>
      <div className="min-h-0 flex-1" role="tabpanel">
        {tabs[at][1]}
      </div>
    </section>
  )
}

function Centre({ agent, small }: { agent: Agent; small: boolean }) {
  const [open, setOpen] = useState(true)
  const empty = agent.messages.length === 0
  const { mood, notice, interim, talking, rung } = agent
  const caption =
    notice ||
    interim ||
    (mood === 'speaking' ? 'Speaking' : mood === 'thinking' ? '' : talking ? 'Listening. Just talk.' : mood === 'listening' ? 'Say “Jarvis” when you need me' : '')
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
      <div className="relative min-h-0 flex-1">
        <motion.div className={`absolute inset-x-0 ${empty ? 'top-13 bottom-13 max-lg:bottom-24' : 'inset-y-0'}`} animate={{ opacity: empty ? 1 : 0.24 }} transition={{ duration: 0.8 }}>
          <Globe mood={mood} tier={agent.tier} pulse={interim} />
        </motion.div>
        {empty ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-between py-2">
            <p className="glow font-title text-[clamp(26px,3.4vw,46px)] font-bold tracking-[0.16em] text-gold">J.A.R.V.I.S.</p>
            <ul className="pointer-events-auto flex flex-wrap justify-center gap-2">
              {STARTERS[agent.pc ? 'pc' : 'web'].map((s) => (
                <li key={s}>
                  <button className="border border-line bg-void/75 px-3 py-1.5 text-[15px] hover:border-cyan hover:text-cyan" onClick={() => agent.send(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="absolute inset-0">
            <Conversation agent={agent} />
          </div>
        )}
      </div>

      {rung.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-l-2 border-gold bg-gold/12 py-1.5 pr-2 pl-4" role="alert">
          <p className="font-semibold">Time’s up: {rung.map((t) => t.label).join(', ')}</p>
          <button className="button gold" onClick={agent.dismissTimers}>
            Dismiss
          </button>
        </div>
      )}
      <AnimatePresence>
        {caption && (
          <motion.p role="status" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className={`text-center text-[17px] font-semibold ${notice ? 'text-gold' : 'text-cyan'}`}>
            {caption}
          </motion.p>
        )}
      </AnimatePresence>

      <CommandBar agent={agent} />

      {!small && <div className={`grid flex-none grid-cols-2 gap-2.5 ${open ? 'h-[clamp(170px,27vh,330px)]' : 'h-9'}`}>
        <Module
          tabs={[
            ['Files', open && <Files agent={agent} />],
            ['Tasks', open && <Tasks agent={agent} />],
            ['Memory', open && <Memories agent={agent} />],
          ]}
        />
        <Module
          tabs={[
            ['Routing log', open && <RoutingLog agent={agent} />],
            ['Charts', open && <Charts agent={agent} />],
          ]}
          extra={
            <button className="icon h-8" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Fold the panels away' : 'Show the panels'} title={open ? 'Fold away' : 'Show'}>
              {open ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
            </button>
          }
        />
      </div>}
    </div>
  )
}

const phone = matchMedia('(max-width: 1023px)')
const usePhone = () =>
  useSyncExternalStore(
    (changed) => {
      phone.addEventListener('change', changed)
      return () => phone.removeEventListener('change', changed)
    },
    () => phone.matches,
  )

const PAGES = [
  ['core', 'Core', Cpu],
  ['command', 'Command', Terminal],
  ['body', 'Body', Activity],
] as const

export default function App() {
  const agent = useAgent()
  const [settings, setSettings] = useState(false)
  // Phones show one column at a time.
  const [page, setPage] = useState<(typeof PAGES)[number][0]>('command')
  const small = usePhone()
  const on = (p: string) => (page === p ? '' : 'max-lg:hidden')
  return (
    <div
      className="scanlines flex h-dvh flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        agent.addFiles(e.dataTransfer.files)
      }}
    >
      <TopBar agent={agent} onSettings={() => setSettings(true)} />
      <main className="flex min-h-0 flex-1 gap-3 px-3 lg:grid lg:grid-cols-[minmax(0,22fr)_minmax(0,50fr)_minmax(0,28fr)]">
        <div className={`flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 max-lg:overflow-y-auto ${on('core')}`}>
          <SystemPanel agent={agent} className="lg:flex-1 max-lg:flex-none max-lg:overflow-visible" />
          {small && <Module
            className="h-80 flex-none"
            tabs={[
              ['Files', <Files agent={agent} />],
              ['Tasks', <Tasks agent={agent} />],
              ['Memory', <Memories agent={agent} />],
              ['Log', <RoutingLog agent={agent} />],
              ['Charts', <Charts agent={agent} />],
            ]}
          />}
        </div>
        <div className={`flex min-h-0 min-w-0 flex-1 ${on('command')}`}>
          <Centre agent={agent} small={small} />
        </div>
        <BioPanel className={`flex-1 ${on('body')}`} />
      </main>
      <div className="max-lg:hidden">
        <BottomStrip agent={agent} />
      </div>
      <nav className="mt-2 grid grid-cols-3 border-t border-line lg:hidden" aria-label="Sections">
        {PAGES.map(([id, name, Icon]) => (
          <button key={id} className={`flex h-13 items-center justify-center gap-2 font-semibold ${page === id ? 'bg-cyan/10 text-cyan' : 'text-dim'}`} aria-current={page === id} onClick={() => setPage(id)}>
            <Icon size={18} aria-hidden="true" /> {name}
          </button>
        ))}
      </nav>
      {agent.ask && <ClearanceDialog ask={agent.ask} agent={agent} />}
      {settings && <Settings agent={agent} onClose={() => setSettings(false)} />}
    </div>
  )
}
