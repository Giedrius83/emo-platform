import { ArrowUp, File, Folder, Lock, LockOpen, Plus, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { browse, findFiles, markFile, readFile, type Entry, type Folder as Listing } from '../lib/api.ts'
import type { Agent } from '../lib/useAgent.ts'

const size = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`)

export default function Files({ agent }: { agent: Agent }) {
  const [at, setAt] = useState('')
  const [folder, setFolder] = useState<Listing | null>(null)
  const [found, setFound] = useState<Entry[] | null>(null)
  const [words, setWords] = useState('')
  const [open, setOpen] = useState<{ name: string; text: string } | null>(null)
  const [problem, setProblem] = useState('')
  const allowed = Boolean(agent.pc) && agent.state.controls.filesAccess

  const load = (path: string) =>
    browse(path).then(
      (f) => {
        setFolder(f)
        setAt(f.path)
        setProblem('')
      },
      (e) => setProblem(e.message),
    )
  useEffect(() => {
    if (allowed) load(at)
  }, [allowed]) // eslint-disable-line

  if (!agent.pc) return <p className="p-3 text-dim">Your files show up here once Jarvis runs on your PC. Start it there and open the link it shows.</p>
  if (!allowed) return <p className="p-3 text-dim">File access is off. Turn on “Local files access” to browse your folders.</p>

  const act = (promise: Promise<unknown>) => promise.catch((e) => setProblem(e.message))
  const look = (e: Entry) =>
    act(readFile(e.path).then((r) => setOpen({ name: e.name, text: r.error ?? `${r.text!.slice(0, 6000)}${r.text!.length > 6000 || r.nextStart ? '\n…' : ''}` })))
  const mark = (e: Entry) =>
    act(
      markFile(e.path, !e.private).then(({ private: reason }) => {
        const swap = (list: Entry[]) => list.map((x) => (x.path === e.path ? { ...x, private: reason } : x))
        if (found) setFound(swap(found))
        setFolder((f) => f && { ...f, entries: swap(f.entries) })
      }),
    )
  const entries = found ?? folder?.entries ?? []

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-line pr-2">
        <button className="icon" disabled={!found && !folder?.parent} onClick={() => (found ? (setFound(null), setWords('')) : load(folder!.parent!))} aria-label={found ? 'Close search results' : 'Up one folder'} title={found ? 'Close search results' : 'Up one folder'}>
          {found ? <X size={16} /> : <ArrowUp size={16} />}
        </button>
        <p className="num min-w-0 flex-1 truncate text-[12px] text-dim [direction:rtl]" title={at}>
          <bdi>{found ? `${found.length} found` : at}</bdi>
        </p>
        <form
          className="flex items-center"
          onSubmit={(e) => {
            e.preventDefault()
            if (words.trim()) act(findFiles(words).then((r) => setFound(r.entries)))
          }}
        >
          <Search size={14} className="text-dim" aria-hidden="true" />
          <input className="bare w-24 bg-transparent px-2 py-1 text-[15px] placeholder:text-muted" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find" aria-label="Find files by name" />
        </form>
      </div>
      {problem && <p className="px-3 py-1.5 text-gold">{problem}</p>}
      {open ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="flex items-center justify-between pl-3 font-semibold">
            <span className="truncate">{open.name}</span>
            <button className="icon" onClick={() => setOpen(null)} aria-label="Close file">
              <X size={16} />
            </button>
          </p>
          <pre className="code m-2 mt-0 max-h-none min-h-0 flex-1">{open.text}</pre>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto py-1">
          {entries.map((e) => {
            const queued = agent.queue.includes(e.path)
            const Icon = e.folder ? Folder : File
            return (
              <li key={e.path} className="group flex items-center hover:bg-cyan/6">
                <button className="flex min-h-8 min-w-0 flex-1 items-center gap-2 pl-3 text-left" onClick={() => (e.folder ? (setFound(null), load(e.path)) : look(e))}>
                  <Icon size={15} className={`flex-none ${e.folder ? 'text-cyan' : 'text-dim'}`} aria-hidden="true" />
                  <span className="truncate">{e.name}</span>
                  {!e.folder && <span className="num ml-auto pl-2 text-[11px] whitespace-nowrap text-muted">{size(e.size)}</span>}
                </button>
                <button
                  className={`icon h-8 w-8 ${e.private ? 'text-gold' : 'text-muted'}`}
                  aria-pressed={Boolean(e.private)}
                  aria-label={e.private ? `${e.name} is private. Lift this` : `Mark ${e.name} private`}
                  title={e.private ? `Private because of ${e.private}. Click to lift` : 'Mark private: never sent to the cloud without your OK'}
                  onClick={() => mark(e)}
                >
                  {e.private ? <Lock size={14} /> : <LockOpen size={14} />}
                </button>
                {!e.folder && (
                  <button className={`icon h-8 w-8 ${queued ? 'text-cyan' : ''}`} aria-pressed={queued} aria-label={queued ? `Take ${e.name} out of the queue` : `Queue ${e.name}`} title={queued ? 'Take out of the queue' : 'Add to your next message'} onClick={() => agent.toggleQueued(e.path)}>
                    <Plus size={16} className={`transition-transform ${queued ? 'rotate-45' : ''}`} />
                  </button>
                )}
              </li>
            )
          })}
          {entries.length === 0 && <li className="px-3 py-2 text-dim">{found ? 'Nothing found.' : folder ? 'This folder is empty.' : 'Loading'}</li>}
        </ul>
      )}
    </div>
  )
}
