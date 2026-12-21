import { ArrowUp, AudioLines, FileText, Paperclip, Square, X } from 'lucide-react'
import { useRef, useState } from 'react'

export default function Composer({ picker, attachments, attaching, anyFile, busy, canTalk, onFiles, onDetach, onSend, onStop, onTalk }) {
  const [input, setInput] = useState('')
  const files = useRef(null)
  const ready = !attaching && (input.trim() || attachments.length > 0)
  const submit = () => {
    if (!ready) return
    onSend(input)
    setInput('')
  }
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {(attachments.length > 0 || attaching) && (
        <ul className="attachments" aria-label="Attached files">
          {attachments.map((a) => (
            <li key={a.id}>
              {a.preview ? <img src={a.preview} alt="" /> : <FileText size={18} aria-hidden="true" />}
              <span>{a.name}</span>
              <button type="button" className="icon small" onClick={() => onDetach(a.id)} aria-label={`Remove ${a.name}`}>
                <X size={14} />
              </button>
            </li>
          ))}
          {attaching && <li className="hint">Preparing…</li>}
        </ul>
      )}
      <textarea
        rows={1}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          submit()
        }}
        onPaste={(e) => {
          if (!e.clipboardData.files.length) return
          e.preventDefault()
          onFiles(e.clipboardData.files)
        }}
        placeholder="Ask, or hand something over"
        aria-label="Message Jarvis"
        maxLength={8000}
      />
      <div className="tools">
        <input
          ref={files}
          type="file"
          multiple
          hidden
          accept={anyFile ? undefined : 'image/*,video/*,text/*,.md,.csv,.json'}
          onChange={(e) => {
            onFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <button type="button" className="icon" onClick={() => files.current.click()} aria-label="Add photos, videos or files" title="Add photos, videos or files">
          <Paperclip size={19} />
        </button>
        {picker}
        <span className="grow" />
        {busy ? (
          <button type="button" className="round" onClick={onStop} aria-label="Stop">
            <Square size={14} fill="currentColor" />
          </button>
        ) : ready || !canTalk ? (
          <button type="submit" className="round" disabled={!ready} aria-label="Send">
            <ArrowUp size={20} />
          </button>
        ) : (
          <button type="button" className="round" onClick={onTalk} aria-label="Talk to Jarvis" title="Talk to Jarvis">
            <AudioLines size={20} />
          </button>
        )}
      </div>
    </form>
  )
}
