import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it } from 'vitest'

import { MAX_UPLOAD_BYTES } from '@dazbee/schema'

import { agentName } from './agent-name.ts'
import { agentApi, ApiRefusal } from './api.ts'
import { INSTRUCTIONS } from './instructions.ts'
import { mcpLog, REFUSAL_CHARS } from './mcp-log.ts'

/** A font face's link, as the API answers it, pointing at storage. */
const FONT_LINK = {
  face: { id: 'face-1', family: 'Brand Serif', weight: 400, style: 'normal', source: 'upload', byteSize: 1 },
  url: 'http://storage.test/fonts/face-1',
  previewUrl: 'http://storage.test/previews/face-1',
  expiresAt: '2026-11-21T12:00:00.000Z',
}

/** The API over a fetch whose storage answers `stored`, and every request it was sent. */
function apiWith(stored: () => Response) {
  const sent: Request[] = []
  const api = agentApi(
    {
      url: 'http://api.test',
      fetch: async (request) => {
        sent.push(request)
        return new URL(request.url).origin === 'http://storage.test' ? stored() : Response.json(FONT_LINK)
      },
    },
    'dazbee_at_token',
    'ws-test',
    () => {},
  )
  return { api, sent }
}

/** A body of `mib` MiB, sent a MiB at a time, with no length given. */
function streamed(mib: number) {
  let sent = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent++ < mib) controller.enqueue(new Uint8Array(1024 * 1024))
      else controller.close()
    },
  })
}

/** A log writing into `lines`, each parsed, on a clock that moves `stepMs` each time it is read. */
function testLog(stepMs = 0) {
  const lines: Record<string, unknown>[] = []
  let time = 0
  const log = mcpLog(
    (line) => lines.push(JSON.parse(line)),
    () => (time += stepMs),
  )
  return { log, lines }
}

/** A tool error telling `sentence`. */
function refusal(sentence: string): CallToolResult {
  return { content: [{ type: 'text', text: sentence }], isError: true }
}

describe('agentName', () => {
  it('prefers title over name and falls back to “AI agent” when blank or missing', () => {
    expect(agentName({ name: 'claude-code', title: 'Claude' })).toBe('Claude (agent)')
    expect(agentName({ name: 'test' })).toBe('test (agent)')
    expect(agentName({ name: 'test', title: '   ' })).toBe('test (agent)')
    expect(agentName(undefined)).toBe('AI agent')
    expect(agentName({ name: '' })).toBe('AI agent')
    expect(agentName({ name: ' \t ', title: '\u0007' })).toBe('AI agent')
  })

  it('strips control/format characters and cuts at 56 Unicode characters (64 total)', () => {
    expect(agentName({ name: 'Cl\u0000au\u001bde\n' })).toBe('Claude (agent)')
    expect(agentName({ name: 'x', title: '‮Claude​' })).toBe('Claude (agent)')
    const long = agentName({ name: 'x'.repeat(200) })
    expect(long).toBe(`${'x'.repeat(56)} (agent)`)
    expect(long).toHaveLength(64)
    expect(agentName({ name: '🐝'.repeat(60) })).toBe(`${'🐝'.repeat(56)} (agent)`)
  })
})

describe('agentApi', () => {
  it('reads a font file from its signed link without the agent’s token', async () => {
    const { api, sent } = apiWith(() => new Response(new Uint8Array([1, 2, 3])))
    expect(await api.fontBytes('brand-summer', 'face-1')).toEqual(new Uint8Array([1, 2, 3]))
    expect(sent.map((request) => request.headers.has('authorization'))).toEqual([true, false])
  })

  it('refuses a file at a signed link larger than any Dazbee stores, by its length or as it streams', async () => {
    const declared = apiWith(() => new Response('', { headers: { 'content-length': String(MAX_UPLOAD_BYTES + 1) } }))
    await expect(declared.api.fontBytes('brand-summer', 'face-1')).rejects.toBeInstanceOf(ApiRefusal)
    const endless = apiWith(() => new Response(streamed(MAX_UPLOAD_BYTES / 1024 / 1024 + 1)))
    await expect(endless.api.fontBytes('brand-summer', 'face-1')).rejects.toThrow(
      'A file in Dazbee’s storage is larger than any it stores',
    )
  })
})

describe('mcpLog', () => {
  it('logs answered calls without payload and redacts quoted values and caps refusal length', async () => {
    const { log, lines } = testLog(12.6)
    const answer: CallToolResult = { content: [{ type: 'text', text: '{"name":"Summer sale"}' }] }
    expect(await log.call('read_frame', async () => answer)).toBe(answer)
    await log.call('run_command', async () =>
      refusal('run_command: the layer “Big sale” can’t move; `frame` is required. Font "Brand Sans" is missing.'),
    )
    await log.call('batch', async () => refusal('There is no command “x” secret”; list_commands lists them.'))
    await log.call('batch', async () => refusal('"a" is not under "b"'))
    await log.call('batch', async () => refusal(`${'x'.repeat(REFUSAL_CHARS - 1)}🐝 and more after it`))
    expect(lines).toEqual([
      { event: 'tool call', tool: 'read_frame', ms: 13, refused: false },
      {
        event: 'tool call',
        tool: 'run_command',
        ms: 13,
        refused: true,
        refusal: 'run_command: the layer “…” can’t move; `…` is required. Font "…" is missing.',
      },
      {
        event: 'tool call',
        tool: 'batch',
        ms: 13,
        refused: true,
        refusal: 'There is no command “…”; list_commands lists them.',
      },
      { event: 'tool call', tool: 'batch', ms: 13, refused: true, refusal: '"…"' },
      { event: 'tool call', tool: 'batch', ms: 13, refused: true, refusal: `${'x'.repeat(REFUSAL_CHARS - 1)}🐝` },
    ])
  })

  it('names an MCP session the same when it opens and ends, never by its id', () => {
    const { log, lines } = testLog()
    log.opened('3f0c1e2a-session-id')
    log.ended('3f0c1e2a-session-id', 'idle')
    log.opened('another-session-id')
    const [opened, ended, other] = lines
    expect(opened).toEqual({ event: 'mcp session opened', session: expect.stringMatching(/^[0-9a-f]{12}$/) })
    expect(ended).toEqual({ event: 'mcp session ended', session: opened?.session, why: 'idle' })
    expect(other?.session).not.toBe(opened?.session)
    expect(JSON.stringify(lines)).not.toContain('session-id')
  })
})

describe('INSTRUCTIONS', () => {
  it('stays under 4,096 characters and names the key tools', () => {
    expect(INSTRUCTIONS.length).toBeLessThan(4_096)
    for (const tool of [
      'open_design',
      'close_design',
      'run_command',
      'batch',
      'render_frame',
      'check_frame',
      'add_image',
      'upload_image',
      'list_fonts',
      'ad_rules',
      'place_asset',
      'search_graphics',
      'place_graphic',
      'brand_from_website',
    ])
      expect(INSTRUCTIONS).toContain(tool)
  })
})
