import { tool } from 'ai'
import { readFile, stat } from 'node:fs/promises'
import { hostname, platform } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { redact } from '../server/guard.js'
import { askAgentTool } from '../server/agents.js'
import { askInstalled, openOnPc, runShell } from './run.js'

const PHOTO_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
const where = z.string().max(1000).describe('A path. "~" is the home folder.')

/** Report a problem to the model instead of ending the reply. */
const safely = (fn) => async (input, options) => {
  try {
    return await fn(input, options)
  } catch (error) {
    return { error: error.message }
  }
}

const KEPT = 'This file is private, so its content stays on the PC. Tell the user they can ask the local model, or queue the file and agree to send it.'

/** `run` says where this turn is answered. A private file is never handed to a cloud model from here. */
export function createLocalTools({ files, home, agents = {}, cloud = {}, run = {} }) {
  return {
    list_folder: tool({
      description: "List a folder on the user's PC.",
      inputSchema: z.object({ path: where }),
      execute: safely(({ path: p }) => files.list(p)),
    }),
    find_files: tool({
      description: 'Find files and folders on the PC whose name contains all the given words.',
      inputSchema: z.object({ words: z.string().max(200), folder: where.default('~') }),
      execute: safely(({ words, folder }) => files.find(words, folder)),
    }),
    read_file: tool({
      description: 'Read a text file on the PC. For a long file, pass nextStart as start to continue.',
      inputSchema: z.object({ path: where, start: z.number().int().min(0).default(0) }),
      execute: safely(async ({ path: p, start }) => {
        // A mark at the top counts for every later part of the file.
        const reason = start ? (await files.read(p)).private : null
        const result = await files.read(p, start)
        if (!result.private && !reason) return result
        if (run.cloud) return { file: result.file, withheld: KEPT }
        run.private = true
        return { ...result, private: result.private ?? reason }
      }),
    }),
    look_at_photo: tool({
      description: 'See a photo stored on the PC (JPEG, PNG or WebP, up to 5 MB).',
      inputSchema: z.object({ path: where }),
      execute: safely(async ({ path: p }) => {
        const file = await files.resolve(p)
        if (!PHOTO_TYPES[path.extname(file).toLowerCase()]) throw new Error('That is not a JPEG, PNG or WebP photo.')
        if ((await stat(file)).size > 5_000_000) throw new Error('That photo is over 5 MB.')
        const reason = await files.privacy(file)
        if (!reason) return { file }
        if (run.cloud) return { file, withheld: KEPT }
        run.private = true
        return { file, private: reason }
      }),
      // Only the path is kept in the chat. The photo is read when the model needs it.
      async toModelOutput({ output }) {
        if (output.error ?? output.withheld) return { type: 'error-text', value: output.error ?? output.withheld }
        try {
          // The path came back through the browser, so check it again.
          const file = await files.resolve(output.file)
          const mediaType = PHOTO_TYPES[path.extname(file).toLowerCase()]
          if (!mediaType) throw new Error('not a photo')
          if (run.cloud && (await files.privacy(file))) return { type: 'error-text', value: KEPT }
          const data = (await readFile(file)).toString('base64')
          return { type: 'content', value: [{ type: 'file', mediaType, data: { type: 'data', data } }] }
        } catch {
          return { type: 'error-text', value: 'The photo can no longer be read.' }
        }
      },
    }),
    send_file: tool({
      description: 'Give the user a link to download a file from the PC onto the device they are using.',
      inputSchema: z.object({ path: where }),
      execute: safely(async ({ path: p }) => {
        const file = await files.resolve(p)
        const info = await stat(file)
        if (!info.isFile()) throw new Error('Only single files can be sent.')
        return { name: path.basename(file), size: info.size, url: `/api/file?path=${encodeURIComponent(file)}` }
      }),
    }),
    write_file: tool({
      description: 'Create a text file on the PC or replace its whole content.',
      inputSchema: z.object({ path: where, text: z.string().max(200_000) }),
      execute: safely(({ path: p, text }) => files.write(p, text)),
    }),
    open_on_pc: tool({
      description: "Open a web address, file or folder on the PC's own screen.",
      inputSchema: z.object({ target: z.string().max(2000) }),
      execute: safely(async ({ target }) => {
        const web = /^https?:\/\//i.test(target)
        const { exitCode, error, output } = await openOnPc(web ? new URL(target).href : await files.resolve(target))
        return exitCode === 0 ? { opened: target } : { error: error ?? output }
      }),
    }),
    run_command: tool({
      description: `Run a ${platform() === 'win32' ? 'PowerShell' : 'shell'} command on the PC and return what it prints. Use it to start apps, manage files and check the system.`,
      inputSchema: z.object({
        command: z.string().max(5000),
        why: z.string().max(200).describe('What this does, in plain words for the user'),
      }),
      execute: safely(({ command }, { abortSignal }) => runShell(command, { cwd: home, signal: abortSignal })),
    }),
    ...askAgentTool({
      cloud,
      installed: agents,
      askInstalled: (agent, prompt, signal) => askInstalled(agent, redact(prompt), { cwd: home, signal }),
    }),
  }
}

/**
 * Everything that changes the PC or shows on its screen waits for a tap. Once private files are part of the
 * talk, so does everything that would carry words out of the PC.
 */
export const needsOk = (askFirst) => (run) => {
  const outside = () => (run.private && !run.cloud ? 'user-approval' : undefined)
  const change = askFirst ? 'user-approval' : undefined
  return { write_file: change, open_on_pc: change, run_command: change, web_search: outside, ask_agent: outside }
}

export const localInstructions = (home, uploads) =>
  [
    `You are running on the user's PC "${hostname()}" (${platform()}), and they may be talking to you from their phone. Home folder: ${home}. Files they upload are saved in ${uploads}.`,
    'You can really read, write, open and run things here. Look before you change something, and check the result after. The user is asked to approve changes on screen, so do not ask again in words.',
  ].join(' ')
