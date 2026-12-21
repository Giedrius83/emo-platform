const ADDRESS = 'https://mcp.exa.ai/mcp'

/** Search through Exa's open endpoint, the same one OpenCode uses. It works with any model and needs no key. */
export async function searchWeb(query, { abortSignal, fetch: get = fetch } = {}) {
  try {
    const timeout = AbortSignal.timeout(25_000)
    const res = await get(ADDRESS, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'web_search_exa',
          arguments: { query, type: 'auto', numResults: 5, livecrawl: 'fallback', contextMaxCharacters: 8000 },
        },
      }),
      signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
    })
    const body = await res.text()
    if (!res.ok) throw new Error(`status ${res.status}: ${body.slice(0, 200)}`)
    // The answer is plain JSON or a single server-sent event.
    const messages = body.trim().startsWith('{') ? [body] : body.split('\n').flatMap((l) => (l.startsWith('data:') ? [l.slice(5)] : []))
    for (const message of messages) {
      const { result } = JSON.parse(message)
      const text = result?.content?.find((c) => c.text)?.text
      if (result?.isError) throw new Error(text ?? 'refused')
      if (text) return { results: text.slice(0, 12_000) }
    }
    return { results: 'Nothing was found.' }
  } catch (error) {
    console.error('[jarvis] search', error)
    return { error: 'The web search did not answer.' }
  }
}
