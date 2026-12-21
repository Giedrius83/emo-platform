import type { FileUIPart, TextUIPart } from 'ai'

const PHOTOS_KEPT = 2
const TEXT_FILE = /^text\/|json|xml|yaml|csv|javascript/
const TEXT_NAME = /\.(txt|md|csv|tsv|json|xml|ya?ml|log|js|jsx|ts|tsx|py|html|css|sql|sh|ini|toml)$/i

/** Notes are text parts written by the app, such as "[video: beach.mp4]". */
export const NOTE = /^\[(photo|video|file|saved on PC|file on PC): ([^\]\n]*)\]/

const note = (kind: string, name: string) => `[${kind}: ${name.replace(/[\]\n]/g, ' ')}]`

function draw(source: CanvasImageSource, width: number, height: number, max: number, quality: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

async function readPhoto(file: File): Promise<FileUIPart[]> {
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(`${file.name} is in a photo format this browser cannot open. Try JPEG or PNG.`)
  }
  const url = draw(bitmap, bitmap.width, bitmap.height, 1280, 0.8)
  bitmap.close()
  return [{ type: 'file', mediaType: 'image/jpeg', filename: file.name, url }]
}

const once = (target: EventTarget, event: string) =>
  new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 15_000)
    const done = (fn: (v: unknown) => void) => (value: unknown) => {
      clearTimeout(timer)
      fn(value)
    }
    target.addEventListener(event, done(resolve), { once: true })
    target.addEventListener('error', done(reject), { once: true })
  })

/** Take stills spread over the whole video. Models see these; the sound is not sent. */
async function readVideo(file: File, count = 6): Promise<FileUIPart[]> {
  const video = document.createElement('video')
  const address = URL.createObjectURL(file)
  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const loaded = once(video, 'loadeddata')
    video.src = address
    video.load()
    await loaded
    if (!Number.isFinite(video.duration)) {
      // Recordings made in a browser only learn their length after a long seek.
      const seeked = once(video, 'seeked')
      video.currentTime = 1e7
      await seeked
    }
    const length = Number.isFinite(video.duration) ? video.duration : video.currentTime
    const parts: FileUIPart[] = []
    for (let i = 0; i < count; i++) {
      const at = ((i + 0.5) * length) / count
      const seeked = once(video, 'seeked')
      video.currentTime = at
      await seeked
      const url = draw(video, video.videoWidth, video.videoHeight, 768, 0.7)
      parts.push({ type: 'file', mediaType: 'image/jpeg', filename: `video-${Math.round(at)}s.jpg`, url })
    }
    return parts
  } catch {
    throw new Error(`${file.name} is in a video format this browser cannot open. Try MP4.`)
  } finally {
    video.removeAttribute('src')
    URL.revokeObjectURL(address)
  }
}

interface Opened {
  kind: string
  parts: FileUIPart[]
  text?: string
}

async function readAny(file: File, savedTo: string | null): Promise<Opened> {
  if (file.type.startsWith('image/')) return { kind: 'photo', parts: await readPhoto(file) }
  if (file.type.startsWith('video/')) return { kind: 'video', parts: await readVideo(file) }
  if (TEXT_FILE.test(file.type) || TEXT_NAME.test(file.name)) {
    const text = await file.slice(0, 60_000).text()
    return { kind: 'file', parts: [], text }
  }
  if (savedTo) return { kind: 'file', parts: [] }
  throw new Error(`Jarvis can open photos, videos and text files here. For ${file.name}, connect your PC.`)
}

export interface Attachment {
  id: string
  name: string
  preview?: string
  parts: (FileUIPart | TextUIPart)[]
}

/** Turn a chosen file into message parts. With a PC connected the original is saved there too. */
export async function attach(file: File, upload?: ((file: File) => Promise<string>) | null): Promise<Attachment> {
  const savedTo = upload ? await upload(file) : null
  let read: Opened
  try {
    read = await readAny(file, savedTo)
  } catch (error) {
    if (!savedTo) throw error
    read = { kind: 'file', parts: [] }
  }
  const label = note(read.kind, file.name) + (read.text ? `\n${read.text}` : '')
  return {
    id: crypto.randomUUID(),
    name: file.name,
    preview: read.parts[0]?.url,
    parts: [
      ...read.parts,
      { type: 'text' as const, text: label },
      ...(savedTo ? [{ type: 'text' as const, text: note('saved on PC', savedTo) }] : []),
    ],
  }
}

/** Drop photo data except in the newest messages that have any. The note stays behind. */
export function dropPhotos<M extends { parts: { type: string }[] }>(messages: M[], keep = PHOTOS_KEPT): M[] {
  let left = keep
  return messages
    .toReversed()
    .map((m) => {
      if (!m.parts.some((p) => p.type === 'file') || left-- > 0) return m
      return { ...m, parts: m.parts.filter((p) => p.type !== 'file') }
    })
    .toReversed()
}
