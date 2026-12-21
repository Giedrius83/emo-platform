import { createChatHandler } from '../server/chat.js'
import { createHosted } from '../server/hosted.js'

export const maxDuration = 60

export const POST = createChatHandler(createHosted())
