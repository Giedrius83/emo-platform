import { Check, ChevronDown, Cloud, Laptop, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`

const about = (m) =>
  [
    m.remote && 'Runs on Ollama’s servers',
    m.parameters,
    m.size,
    m.free ? 'Free' : m.price && `${money(m.price[0])} in, ${money(m.price[1])} out`,
    m.images && 'Sees photos',
    m.tools === false && 'Chat only, no tools',
  ]
    .filter(Boolean)
    .join(' · ')

const LOCAL_HELP = {
  off: 'Ollama is not running on your PC. Install it from ollama.com or start it, then refresh.',
  empty: 'Ollama has no models yet. In a terminal, run',
  away: 'Local models need the Jarvis agent on your PC. Open Jarvis from there, or from your phone through your PC.',
}
const CLOUD_HELP = {
  loading: 'Asking OpenCode which models you have…',
  missing: 'OpenCode is not installed on your PC. In a terminal, run',
  'signed-out': 'OpenCode is installed, but not signed in. In a terminal, run',
  failed: 'OpenCode did not answer. Check that it opens on your PC, then refresh.',
  'no-key': 'To use your OpenCode models here, add OPENCODE_API_KEY to this project in Vercel.',
}
const COMMANDS = { empty: 'ollama pull qwen3:8b', missing: 'npm install -g opencode-ai', 'signed-out': 'opencode auth login' }

export default function ModelPicker({ lists, model, loading, onRefresh, onChoose }) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState('local')
  const [search, setSearch] = useState('')
  const box = useRef(null)

  const toggle = () => {
    if (!open) {
      setSide(model?.id.startsWith('local:') || !model ? 'local' : 'cloud')
      setSearch('')
      onRefresh(false)
    }
    setOpen(!open)
  }

  useEffect(() => {
    if (!open) return
    const outside = (e) => !box.current.contains(e.target) && setOpen(false)
    const escape = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      box.current.querySelector('button').focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const { status, models } = lists[side]
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = models.filter((m) => words.every((w) => `${m.name} ${m.group ?? ''} ${m.free ? 'free' : ''}`.toLowerCase().includes(w)))
  const groups = [...new Set(shown.map((m) => m.group))]
  const help = (side === 'local' ? LOCAL_HELP : CLOUD_HELP)[status]
  const Where = model?.id.startsWith('local:') && !model.remote ? Laptop : Cloud

  return (
    <div className="picker" ref={box}>
      <button type="button" className="chip" onClick={toggle} aria-expanded={open} aria-haspopup="dialog">
        {model && <Where size={15} aria-hidden="true" />}
        <span>{model?.name ?? (loading ? 'Finding models…' : 'Choose a model')}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="sheet" role="dialog" aria-label="Choose a model">
          <div className="sides">
            {[
              ['local', 'On this PC', 'Ollama', Laptop],
              ['cloud', 'Cloud', 'OpenCode', Cloud],
            ].map(([key, title, source, Icon]) => (
              <button type="button" key={key} aria-pressed={side === key} onClick={() => setSide(key)}>
                <Icon size={18} aria-hidden="true" />
                <span>
                  {title}
                  <small>{source}</small>
                </span>
              </button>
            ))}
          </div>
          {models.length > 8 && (
            <input
              className="field"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search, or type “free”"
              aria-label="Search models"
            />
          )}
          <div className="models">
            {help && (
              <p className="hint">
                {help}
                {COMMANDS[status] && <code>{COMMANDS[status]}</code>}
              </p>
            )}
            {groups.map((group) => (
              <section key={group ?? ''}>
                {groups.length > 1 && <h3>{group}</h3>}
                {shown
                  .filter((m) => m.group === group)
                  .map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      className="model"
                      aria-pressed={m.id === model?.id}
                      onClick={() => {
                        onChoose(m.id)
                        setOpen(false)
                      }}
                    >
                      <span>
                        {m.name}
                        <small>{about(m)}</small>
                      </span>
                      {m.id === model?.id && <Check size={18} aria-hidden="true" />}
                    </button>
                  ))}
              </section>
            ))}
            {models.length > 0 && !shown.length && <p className="hint">No model matches “{search}”.</p>}
          </div>
          <footer>
            <small>{side === 'cloud' ? 'Prices are per million tokens. Some free models may learn from what you send.' : 'What you say to these stays on your PC.'}</small>
            <button type="button" className="quiet" onClick={() => onRefresh(true)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'turning' : ''} aria-hidden="true" /> Refresh
            </button>
          </footer>
        </div>
      )}
    </div>
  )
}
