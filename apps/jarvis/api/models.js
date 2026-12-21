import { createHosted } from '../server/hosted.js'

const hosted = createHosted()

export const GET = async () => Response.json(await hosted.list(), { headers: { 'cache-control': 'no-store' } })
