import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const file = (appData = process.env.APPDATA) =>
  path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Jarvis.cmd')

/** Windows runs everything in the Startup folder when the user signs in. */
export async function turnOn({ script, node = process.execPath, appData }) {
  const target = file(appData)
  // A percent sign starts a variable in these files, so it has to be doubled.
  const quoted = (value) => `"${value.replaceAll('%', '%%')}"`
  const lines = ['@echo off', 'chcp 65001 >nul', `start "Jarvis" /min ${quoted(node)} ${quoted(script)} --quiet`, '']
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, lines.join('\r\n'))
  return target
}

export const turnOff = (appData) => rm(file(appData), { force: true })
