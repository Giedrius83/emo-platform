import { useState } from 'react'
import { LANGUAGES } from '../lib/speech.js'
import { formatLeft } from '../lib/store.js'

function Timers({ timers, now, onRemove }) {
  return (
    <section>
      <h2>Timers</h2>
      {timers.length === 0 && <p className="hint">Ask for one: “ten minutes for the oven”.</p>}
      <ul>
        {timers.map((t) => (
          <li key={t.id} className="timer">
            <span className="left">{formatLeft(t.endsAt - now)}</span>
            <span>{t.label}</span>
            <button className="remove" onClick={() => onRemove(t.id)} aria-label={`Cancel ${t.label}`}>
              Cancel
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Tasks({ tasks, onToggle, onRemove, onAdd }) {
  const [draft, setDraft] = useState('')
  const sorted = [...tasks].sort((a, b) => a.done - b.done)
  return (
    <section>
      <h2>Tasks</h2>
      <ul>
        {sorted.map((t) => (
          <li key={t.id} className={t.done ? 'done' : ''}>
            <label>
              <input type="checkbox" checked={t.done} onChange={(e) => onToggle(t.id, e.target.checked)} />
              <span>
                {t.text}
                {t.due && <small>Due {t.due}</small>}
              </span>
            </label>
            <button className="remove" onClick={() => onRemove(t.id)} aria-label={`Delete ${t.text}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          onAdd(draft.trim())
          setDraft('')
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a task"
          aria-label="Add a task"
          maxLength={300}
        />
      </form>
    </section>
  )
}

function Memories({ memories, onRemove }) {
  return (
    <section>
      <h2>Memory</h2>
      {memories.length === 0 && <p className="hint">Tell Jarvis something worth remembering about you.</p>}
      <ul>
        {memories.map((m) => (
          <li key={m.id}>
            <span>{m.text}</span>
            <button className="remove" onClick={() => onRemove(m.id)} aria-label={`Forget ${m.text}`}>
              Forget
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Settings({ settings, language, onChange }) {
  return (
    <section>
      <h2>Settings</h2>
      <label className="field">
        Voice language
        <select value={language} onChange={(e) => onChange({ language: e.target.value })}>
          {LANGUAGES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Read replies aloud
        <select value={settings.speak} onChange={(e) => onChange({ speak: e.target.value })}>
          <option value="voice">When I speak</option>
          <option value="always">Always</option>
          <option value="never">Never</option>
        </select>
      </label>
      <label className="field">
        Model
        <select value={settings.model} onChange={(e) => onChange({ model: e.target.value })}>
          <option value="free">Free (GPT-5.4 nano)</option>
          <option value="fast">Fast (Claude Haiku, needs credits)</option>
          <option value="gemini">Gemini (needs credits)</option>
          <option value="grok">Grok (needs credits)</option>
          <option value="smart">Smartest (Claude Sonnet, needs credits)</option>
        </select>
      </label>
      <p className="hint">
        Your data is sent to the AI only to answer you. Chrome and Safari may
        send microphone audio to Google or Apple to turn it into text.
      </p>
    </section>
  )
}

function Pc({ pc }) {
  return (
    <section>
      <h2>Your PC</h2>
      {pc ? (
        <p className="hint">
          {pc.online ? `Connected to ${pc.pc}.` : `${pc.pc} is not answering. Check that it is on.`}
          {pc.agents.length > 0 && ` Assistants found there: ${pc.agents.join(', ')}.`}
        </p>
      ) : (
        <p className="hint">
          Not connected, so Jarvis cannot reach your files here. Start the Jarvis agent on your PC and open the link it
          shows. Memory and tasks stay in this browser.
        </p>
      )}
    </section>
  )
}

export default function Panel({ pc, state, now, language, actions, open }) {
  return (
    <aside className={`panel ${open ? 'open' : ''}`} id="panel" aria-label="Timers, tasks, memory and settings">
      <Pc pc={pc} />
      <Timers timers={state.timers} now={now} onRemove={(id) => actions.remove('timers', id)} />
      <Tasks
        tasks={state.tasks}
        onToggle={actions.toggleTask}
        onAdd={actions.addTask}
        onRemove={(id) => actions.remove('tasks', id)}
      />
      <Memories memories={state.memories} onRemove={(id) => actions.remove('memories', id)} />
      <Settings settings={state.settings} language={language} onChange={actions.setSettings} />
    </aside>
  )
}
