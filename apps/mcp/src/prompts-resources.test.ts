import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { commandCatalog } from '@dazbee/doc'
import { BRAND_ROLE_TOKENS, SYNC_CLOSE } from '@dazbee/schema'

import { TOOLS } from './endpoint.ts'
import { type TestClient, type TestServer, testServer } from './test-client.ts'

/** Each prompt's arguments it can be given, all of them filled. */
const FILLED: Record<string, Record<string, string>> = {
  make_ad: { brand: 'Summer', message: 'Half price this weekend', sizes: '1080x1080, 1200x628' },
  add_sizes: { frame: 'sq', sizes: '1080x1920' },
  review_frames: { page: 'p1' },
}
const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }

let shared: TestServer
let sharedAgent: TestClient
let extra: TestServer | undefined

beforeAll(async () => {
  shared = testServer({ limits: { callsBurst: 1000 } })
  sharedAgent = await shared.connect(shared.api.addAccess().token())
})

afterEach(async () => {
  await extra?.endpoint.close()
  extra = undefined
})

afterAll(async () => {
  await shared.endpoint.close()
})

/** A client of a new access on an isolated server. */
async function freshAgent(
  options?: Parameters<typeof testServer>[0],
): Promise<{ server: TestServer; agent: TestClient }> {
  extra = testServer(options)
  return { server: extra, agent: await extra.connect(extra.api.addAccess().token()) }
}

/** The one user message's text the prompt gives with `args`. */
async function promptText(agent: TestClient, name: string, args: Record<string, string>): Promise<string> {
  const { messages } = await agent.client.getPrompt({ name, arguments: args })
  expect(messages).toHaveLength(1)
  const [message] = messages
  expect(message?.role).toBe('user')
  return message?.content.type === 'text' ? message.content.text : ''
}

/** The error getting the prompt answers, which it must. */
async function promptError(agent: TestClient, name: string, args: Record<string, string>): Promise<McpError> {
  const error = await agent.client.getPrompt({ name, arguments: args }).then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  expect(error).toBeInstanceOf(McpError)
  return error as McpError
}

/** The resource at `uri`, which must be one JSON text, parsed. */
async function readJson(agent: TestClient, uri: string): Promise<unknown> {
  const { contents } = await agent.client.readResource({ uri })
  expect(contents[0]).toMatchObject({ uri, mimeType: 'application/json' })
  const [first] = contents
  return JSON.parse(first && 'text' in first ? first.text : '')
}

/** The error reading `uri` answers, which it must. */
async function readError(agent: TestClient, uri: string): Promise<McpError> {
  const error = await agent.client.readResource({ uri }).then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  expect(error).toBeInstanceOf(McpError)
  return error as McpError
}

describe('prompts', () => {
  it('lists prompts, interpolates args/defaults with the shared check, and references only valid commands, tools and roles', async () => {
    const { prompts } = await sharedAgent.client.listPrompts()
    expect(
      prompts.map(({ name, arguments: args = [] }) => [
        name,
        args.map(({ name: arg, required }) => [arg, required ?? false]),
      ]),
    ).toEqual([
      [
        'make_ad',
        [
          ['brand', true],
          ['message', true],
          ['sizes', false],
        ],
      ],
      [
        'add_sizes',
        [
          ['frame', true],
          ['sizes', true],
        ],
      ],
      ['review_frames', [['page', false]]],
    ])
    for (const prompt of prompts) {
      expect(prompt.description?.length).toBeGreaterThan(40)
      for (const arg of prompt.arguments ?? []) expect(arg.description?.length).toBeGreaterThan(10)
    }

    const ad = await promptText(sharedAgent, 'make_ad', { brand: 'Summer', message: 'Half price this weekend' })
    expect(ad).toContain('Summer')
    expect(ad).toContain('Half price this weekend')
    expect(ad).toContain('1080x1080, 1080x1920, 1200x628')
    expect(await promptText(sharedAgent, 'review_frames', {})).toContain('the first page read_design lists')

    const commands = new Set(commandCatalog().map(({ name }) => name))
    const kinds = [...new Set([...commands].map((name) => name.split('.')[0]))]
    const commandLike = new RegExp(`\\b(?:${kinds.join('|')})\\.[a-zA-Z]+\\b`, 'g')
    const tools = new Set(TOOLS.map(({ name }) => name))
    const ends: string[] = []
    for (const [name, args] of Object.entries(FILLED)) {
      const text = await promptText(sharedAgent, name, args)
      ends.push(text)
      expect(text).not.toMatch(/\{[a-z]+\}/)
      const named = text.match(commandLike) ?? []
      expect(named.length, name).toBeGreaterThan(0)
      for (const command of named) expect(commands, `${name}: ${command}`).toContain(command)
      for (const tool of text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) expect(tools, `${name}: ${tool}`).toContain(tool)
      for (const [, token] of text.matchAll(/\bbrand:([a-z]+)\b/g))
        expect(BRAND_ROLE_TOKENS, `${name}: brand:${token}`).toContain(token)
    }
    const check = ends.map((text) => text.slice(text.lastIndexOf('\n\n')))
    expect(new Set(check).size).toBe(1)
    for (const step of ['read_frame', 'render_frame', 'check_frame', 'ids']) expect(check[0]).toContain(step)
  })

  it('refuses invalid prompt requests and interpolates arguments in a single pass', async () => {
    const missing = await promptError(sharedAgent, 'make_ad', { brand: 'Summer' })
    expect(missing.code).toBe(ErrorCode.InvalidParams)
    expect(missing.message).toContain('make_ad needs `message`')
    expect((await promptError(sharedAgent, 'add_sizes', { frame: '  ', sizes: '1080x1920' })).message).toContain(
      'add_sizes needs `frame`',
    )
    const unknown = await promptError(sharedAgent, 'review_frames', { pages: 'p1' })
    expect(unknown.code).toBe(ErrorCode.InvalidParams)
    expect(unknown.message).toContain('Unknown argument `pages` (review_frames takes page)')
    const none = await promptError(sharedAgent, 'make_logo', {})
    expect(none.code).toBe(ErrorCode.InvalidParams)
    expect(none.message).toContain('Prompt make_logo not found')

    const bomb = '{message}{sizes}{brand}'.repeat(1000)
    const text = await promptText(sharedAgent, 'make_ad', { brand: bomb, message: '{brand}' })
    expect(text).toContain(bomb)
    expect(text).toContain('{brand}')
    const plain = await promptText(sharedAgent, 'make_ad', { brand: 'B', message: 'M' })
    expect(text.length - plain.length).toBeLessThan(3 * bomb.length)
  })

  it('counts each prompt asked for against the access’s calls', async () => {
    const { agent } = await freshAgent({ limits: { callsBurst: 1 } })
    await promptText(agent, 'review_frames', {})
    const error = await promptError(agent, 'review_frames', {})
    expect(error.code).toBe(ErrorCode.InvalidRequest)
    expect(error.message).toContain('This agent is calling faster than Dazbee takes; try again in 1 second.')
  })
})

describe('resources', () => {
  it('lists resources and templates, and reads catalog, commands, design and frames without design.restore', async () => {
    const { resources } = await sharedAgent.client.listResources()
    expect(resources.map(({ uri, mimeType }) => [uri, mimeType])).toEqual([
      ['dazbee://commands', 'application/json'],
      ['dazbee://design', 'application/json'],
    ])
    for (const listed of resources) expect(listed.description?.length).toBeGreaterThan(40)

    const { resourceTemplates } = await sharedAgent.client.listResourceTemplates()
    expect(resourceTemplates.map(({ uriTemplate, mimeType }) => [uriTemplate, mimeType])).toEqual([
      ['dazbee://command/{name}', 'application/json'],
      ['dazbee://frame/{id}', 'application/json'],
    ])
    for (const listed of resourceTemplates) expect(listed.description?.length).toBeGreaterThan(40)

    const catalog = (await readJson(sharedAgent, 'dazbee://commands')) as { name: string }[]
    const names = commandCatalog()
      .map(({ name }) => name)
      .filter((name) => name !== 'design.restore')
    expect(catalog.map(({ name }) => name)).toEqual(names)
    expect(catalog[0]).toEqual(await sharedAgent.json('describe_command', { command: names[0] }))
    expect(await readJson(sharedAgent, 'dazbee://command/node.create')).toEqual(
      await sharedAgent.json('describe_command', { command: 'node.create' }),
    )

    const { agent } = await freshAgent()
    await agent.call('open_design', LAUNCH)
    expect(await readJson(agent, 'dazbee://design')).toEqual(await agent.json('read_design'))
    expect(await readJson(agent, 'dazbee://frame/sq')).toEqual(await agent.json('read_frame', { frame: 'sq' }))
  })

  it('answers not found for unopened design, unknown URIs, missing frame, design.restore and broken escapes', async () => {
    const { agent } = await freshAgent()
    for (const uri of ['dazbee://design', 'dazbee://frame/sq']) {
      const error = await readError(agent, uri)
      expect(error.code).toBe(ErrorCode.InvalidParams)
      expect(error.message.endsWith(`: Resource ${uri} not found: No design is open; call open_design first`)).toBe(
        true,
      )
    }
    for (const uri of ['dazbee://nothing', 'https://app.test/mcp']) {
      const error = await readError(agent, uri)
      expect(error.code).toBe(ErrorCode.InvalidParams)
      expect(error.message.endsWith(`: Resource ${uri} not found`)).toBe(true)
    }
    await agent.call('open_design', LAUNCH)
    for (const uri of ['dazbee://frame/nope', 'dazbee://command/design.restore', 'dazbee://command/%E0%A4%A']) {
      const error = await readError(agent, uri)
      expect(error.code).toBe(ErrorCode.InvalidParams)
      expect(error.message.endsWith(`: Resource ${uri} not found`)).toBe(true)
    }
  })

  it('answers not found for the design once it is closed for good, saying why', async () => {
    const { server, agent } = await freshAgent()
    await agent.call('open_design', LAUNCH)
    const sync = server.sync('design-launch')
    sync.sockets.at(-1)?.closeWith(SYNC_CLOSE.designDeleted)
    await sync.settle()
    const error = await readError(agent, 'dazbee://design')
    expect(error.code).toBe(ErrorCode.InvalidParams)
    expect(
      error.message.endsWith(
        ': Resource dazbee://design not found: The design was deleted, so it is closed; open another with open_design',
      ),
    ).toBe(true)
  })

  it('counts each read against the access’s calls', async () => {
    const { agent } = await freshAgent({ limits: { callsBurst: 1 } })
    await readJson(agent, 'dazbee://commands')
    const error = await readError(agent, 'dazbee://commands')
    expect(error.code).toBe(ErrorCode.InvalidRequest)
    expect(error.message).toContain('This agent is calling faster than Dazbee takes; try again in 1 second.')
  })
})
