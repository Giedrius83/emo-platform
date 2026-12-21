import path from 'node:path'
import { queuedPath } from '../server/guard.js'

const PHOTO = /\.(jpe?g|png|webp)$/i

/** Put the content of queued files into the messages the model sees. It is read fresh and never stored in the chat. */
export const createExpander = (files, allowed) =>
  async function expand(messages, run, context = 16_384) {
    let budget = run.cloud ? 300_000 : Math.round(context * 3.8 * 0.5)
    const last = messages.findLastIndex((m) => m.role === 'user')
    const result = [...messages]
    // Newest first, so the file just asked about gets the room.
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role !== 'user') continue
      const parts = []
      for (const part of messages[i].parts) {
        const wanted = queuedPath(part)
        if (!wanted) {
          parts.push(part)
          continue
        }
        const say = (text) => parts.push({ type: 'text', text: `[file on PC: ${wanted}]\n${text}` })
        if (!allowed()) {
          say('[Access to files is switched off.]')
          continue
        }
        try {
          const file = await files.resolve(wanted)
          if (PHOTO.test(file)) {
            say('[A photo. Use look_at_photo to see it.]')
            continue
          }
          const { text, error, nextStart, private: reason } = await files.read(file)
          if (reason && run.cloud && !(run.cleared && i === last)) say('[This file is private. Its content was kept on the PC.]')
          else if (error) say(`[${error}]`)
          else if (budget < 200) say('[Not included: too much text. Use read_file if it is needed.]')
          else {
            const shown = text.slice(0, budget)
            budget -= shown.length
            if (reason) run.private = true
            say(`<file name=${JSON.stringify(path.basename(file))}>\n${shown}\n</file>${nextStart || shown.length < text.length ? '\n[The file continues. Use read_file for the rest.]' : ''}`)
          }
        } catch (error) {
          say(`[Could not be read: ${error.code ? 'it is missing or locked.' : error.message}]`)
        }
      }
      result[i] = { ...messages[i], parts }
    }
    return result
  }
