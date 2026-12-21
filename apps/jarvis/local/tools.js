import { tool } from 'ai'
import { readFile, stat } from 'node:fs/promises'
import { hostname, platform } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { askModel, REMOTE_AGENTS } from '../server/agents.js'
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

export function createLocalTools({ files, home, agents }) {
  const names = [...new Set([...Object.keys(agents), ...Object.keys(REMOTE_AGENTS)])]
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
      execute: safely(({ path: p, start }) => files.read(p, start)),
    }),
    look_at_photo: tool({
      description: 'See a photo stored on the PC (JPEG, PNG or WebP, up to 5 MB).',
      inputSchema: z.object({ path: where }),
      execute: safely(async ({ path: p }) => {
        const file = await files.resolve(p)
        if (!PHOTO_TYPES[path.extname(file).toLowerCase()]) throw new Error('That is not a JPEG, PNG or WebP photo.')
        if ((await stat(file)).size > 5_000_000) throw new Error('That photo is over 5 MB.')
        return { file }
      }),
      // Only the path is kept in the chat. The photo is read when the model needs it.
      async toModelOutput({ output }) {
        if (output.error) return { type: 'error-text', value: output.error }
        try {
          // The path came back through the browser, so check it again.
          const file = await files.resolve(output.file)
          const mediaType = PHOTO_TYPES[path.extname(file).toLowerCase()]
          if (!mediaType) throw new Error('not a photo')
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
    ask_agent: tool({
      description: `Ask another AI assistant and get its answer. ${
        Object.keys(agents).join(', ') || 'None'
      } on this PC can also look at local files when given a path. The others see only the prompt.`,
      inputSchema: z.object({ agent: z.enum(names), prompt: z.string().max(20_000) }),
      execute: safely(async ({ agent, prompt }, { abortSignal }) => {
        if (!agents[agent]) return askModel(agent, prompt, abortSignal)
        const { output, exitCode, error } = await askInstalled(agents[agent], prompt, { cwd: home, signal: abortSignal })
        if (exitCode !== 0) return { agent, error: error ?? `${agent} failed: ${output.slice(-1000)}` }
        return { agent, answer: output.trim() }
      }),
    }),
  }
}

/** Everything that changes the PC or shows on its screen waits for a tap. */
export const NEEDS_OK = { write_file: 'user-approval', open_on_pc: 'user-approval', run_command: 'user-approval' }

export const localInstructions = (home, uploads) =>
  [
    `You are running on the user's PC "${hostname()}" (${platform()}), and they may be talking to you from their phone. Home folder: ${home}. Files they upload are saved in ${uploads}.`,
    'You can really read, write, open and run things here. Look before you change something, and check the result after. The user is asked to approve changes on screen, so do not ask again in words.',
  ].join(' ')
