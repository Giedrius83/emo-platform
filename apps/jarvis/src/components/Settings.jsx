import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { LANGUAGES } from '../lib/speech.js'

export default function Settings({ open, onClose, settings, language, pc, canListen, onChange }) {
  const ref = useRef(null)
  useEffect(() => {
    if (open) ref.current.showModal()
    else ref.current.close()
  }, [open])
  return (
    <dialog ref={ref} className="settings" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label="Settings">
      <div>
        <header>
          <h2>Settings</h2>
          <button className="icon" onClick={onClose} aria-label="Close settings">
            <X size={20} />
          </button>
        </header>
        {canListen && (
          <label className="row">
            <span>
              Answer to my name
              <small>Say “Jarvis” anywhere in a sentence, hands free</small>
            </span>
            <input
              type="checkbox"
              className="toggle"
              checked={settings.alwaysListen}
              onChange={(e) => onChange({ alwaysListen: e.target.checked })}
            />
          </label>
        )}
        <label className="row">
          Voice language
          <select value={language} onChange={(e) => onChange({ language: e.target.value })}>
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          Read replies aloud
          <select value={settings.speak} onChange={(e) => onChange({ speak: e.target.value })}>
            <option value="voice">When I speak</option>
            <option value="always">Always</option>
            <option value="never">Never</option>
          </select>
        </label>
        <label className="row">
          Appearance
          <select value={settings.theme} onChange={(e) => onChange({ theme: e.target.value })}>
            <option value="auto">Match my device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <p className="hint">
          {pc
            ? `Memory, tasks and uploads are kept on ${pc.pc}.${pc.agents.length ? ` Assistants found there: ${pc.agents.join(', ')}.` : ''}`
            : 'To let Jarvis use your files, start the agent on your PC and open the link it shows. Until then, memory and tasks stay in this browser.'}
        </p>
        <p className="hint">
          Local models keep what you say on your PC. Cloud models receive it to answer you, and web searches go to a search service. Your
          browser may send microphone audio to Google, Microsoft or Apple to turn it into text.
        </p>
      </div>
    </dialog>
  )
}
