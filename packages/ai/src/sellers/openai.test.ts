// OpenAI's adapter on recorded answers (fixtures/), priced from the migration's price list, and its error
// answers read as the retry rules say. No call leaves the machine.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { type CallInput, readImageHeader } from '@dazbee/schema'

import { priceUsage } from '../price-list.ts'
import { db, pngOf } from '../test-ai.ts'
import { openaiSeller } from './openai.ts'
import { SellerCutOff, SellerError, sellerFailure, type SellerRequest } from './seller.ts'
import { expectDeclared, referencesOf } from './test-fetch.ts'

/** A request a fake fetch saw: its URL and body. */
interface Seen {
  url: string
  body: unknown
}

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

const TEXT: CallInput = {
  kind: 'text',
  instructions: 'List three short layout ideas for the ad.',
  prompt: 'A spring sale for a coffee shop.',
  pictures: ['workspaces/w/originals/a'],
  schema: { type: 'object', properties: { ideas: { type: 'array', items: { type: 'string' } } } },
}
const PICTURE: CallInput = { kind: 'picture', prompt: 'A coffee cup.', pictures: [], width: 1024, height: 1024 }
const EDIT: CallInput = {
  kind: 'picture',
  prompt: 'Make it square.',
  pictures: ['workspaces/w/originals/a'],
  width: 1080,
  height: 1080,
}

/** An adapter whose fetch answers `status` with `body`, and the requests it was sent. */
function answering(status: number, body: string) {
  const seen: Seen[] = []
  const fetch = (async (url: string, init?: RequestInit) => {
    // The SDK probes fetch with a data: URL before it sends a form; only calls to the seller are kept.
    if (!String(url).startsWith('data:')) seen.push({ url: String(url), body: init?.body })
    return new Response(body, { status, headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' } })
  }) as typeof globalThis.fetch
  return { seller: openaiSeller('test-key', { fetch }), seen }
}

function requestOf(input: CallInput, options: Record<string, unknown> = {}): SellerRequest {
  return {
    call: { job: 'job', function: 'reading', preset: 'luna', index: 0 },
    model: input.kind === 'text' ? 'gpt-6-luna' : 'gpt-image-2.5-sunburst',
    input,
    options,
    signal: new AbortController().signal,
    readPicture: async () =>
      new Uint8Array(Buffer.from(JSON.parse(fixture('openai-images.json')).data[0].b64_json, 'base64')),
    references: referencesOf(
      input,
      () => new Uint8Array(Buffer.from(JSON.parse(fixture('openai-images.json')).data[0].b64_json, 'base64')),
    ),
    keepRequestId: async () => undefined,
  }
}

const errorBody = (type: string, code: string | null) =>
  JSON.stringify({ error: { message: `test ${type}`, type, code, param: null } })

describe('openaiSeller', () => {
  it('reads a text answer: its JSON, its usage by kind of token and its request id, at its real cost', async () => {
    const { seller, seen } = answering(200, fixture('openai-responses-text.json'))
    const answer = await seller.call(requestOf(TEXT))
    expect(seen[0]?.url).toBe('https://api.openai.com/v1/responses')
    const sent = JSON.parse(String(seen[0]?.body))
    expect(sent.text.format).toMatchObject({ type: 'json_schema', name: 'answer', strict: true })
    expect(sent.input[1].content[1].image_url).toMatch(/^data:image\/png;base64,/)
    expect(answer.output).toMatchObject({ kind: 'text', json: { ideas: expect.any(Array) } })
    expect(answer.usage).toEqual({
      'input-token': 69,
      'cached-input-token': 0,
      'cache-write-input-token': 0,
      'output-token': 109,
    })
    expectDeclared('openai', 'text', 'gpt-6-luna', answer.usage)
    expect(answer.requestId).toBe('req_test')
    // 69 tokens at US$0.10 and 109 at US$0.50 a million, with 18% GST at ₹96.31.
    expect(await priceUsage(db, 'openai', 'gpt-6-luna', answer.usage)).toEqual({
      currency: 'USD',
      sellerCost: 61n,
      realCost: 6_978n,
    })
  })

  it('sends the instructions first, as a developer message ending in the call’s one cache breakpoint, and counts the tokens written to the cache apart', async () => {
    const recorded = JSON.parse(fixture('openai-responses-text.json')) as Record<string, unknown>
    // A call that read 4,000 of its 12,000 input tokens from the cache and wrote 7,000 to it.
    const usage = {
      input_tokens: 12_000,
      input_tokens_details: {
        cached_tokens: 4000,
        cache_write_tokens: 7000,
        cache_write_tokens_details: { ttl_30m_tokens: 7000, ttl_12h_tokens: 0 },
      },
      output_tokens: 109,
    }
    const { seller, seen } = answering(200, JSON.stringify({ ...recorded, usage }))
    const answer = await seller.call(requestOf(TEXT))
    const sent = JSON.parse(String(seen[0]?.body))
    expect(sent.instructions).toBeUndefined()
    expect(sent.prompt_cache_options).toEqual({ mode: 'explicit' })
    expect(sent.input[0]).toEqual({
      role: 'developer',
      content: [{ type: 'input_text', text: TEXT.instructions, prompt_cache_breakpoint: { mode: 'explicit' } }],
    })
    // What differs from call to call comes after the breakpoint, and carries none.
    expect(sent.input[1].role).toBe('user')
    expect(sent.input[1].content[0]).toEqual({ type: 'input_text', text: TEXT.prompt })
    expect(JSON.stringify(sent.input[1])).not.toContain('prompt_cache_breakpoint')
    expect(sent.input).toHaveLength(2)
    expect(answer.usage).toEqual({
      'input-token': 1000,
      'cached-input-token': 4000,
      'cache-write-input-token': 7000,
      'output-token': 109,
    })
    expectDeclared('openai', 'text', 'gpt-6-luna', answer.usage)
    // 1,000 tokens at US$0.10, 4,000 at US$0.01, 7,000 at US$0.125 and 109 at US$0.50 a million, with 18% GST at
    // ₹96.31.
    expect(await priceUsage(db, 'openai', 'gpt-6-luna', answer.usage)).toEqual({
      currency: 'USD',
      sellerCost: 1070n,
      realCost: 121_544n,
    })
  })

  it('sends each picture after the prompt, just after its label when the call labels them', async () => {
    const { seller, seen } = answering(200, fixture('openai-responses-text.json'))
    const pictures = ['workspaces/w/originals/a', 'workspaces/w/originals/b']
    await seller.call(requestOf({ ...TEXT, pictures, labels: ['Post 1', 'Post 2'] }))
    const content = JSON.parse(String(seen[0]?.body)).input[1].content as { type: string; text?: string }[]
    expect(content.map((part) => part.text ?? part.type)).toEqual([
      TEXT.prompt,
      'Post 1',
      'input_image',
      'Post 2',
      'input_image',
    ])
  })

  it('sends each picture shrunk to its view’s side and read at its detail', async () => {
    const { seller, seen } = answering(200, fixture('openai-responses-text.json'))
    const big = await pngOf(2048, 1024, [200, 120, 40, 255])
    const pictures = ['workspaces/w/originals/a', 'workspaces/w/originals/b']
    const views = [
      { side: 512, detail: 'low' as const },
      { side: 1024, detail: 'high' as const },
    ]
    await seller.call({ ...requestOf({ ...TEXT, pictures, views }), readPicture: async () => big })
    const content = JSON.parse(String(seen[0]?.body)).input[1].content as {
      type: string
      detail?: string
      image_url?: string
    }[]
    const sent = content.filter((part) => part.type === 'input_image')
    expect(sent.map((part) => part.detail)).toEqual(['low', 'high'])
    const sizes = sent.map((part) => {
      const bytes = new Uint8Array(Buffer.from(String(part.image_url).split(',')[1] ?? '', 'base64'))
      const header = readImageHeader(bytes)
      return header && { type: header.contentType, width: header.width, height: header.height }
    })
    expect(sizes).toEqual([
      { type: 'image/jpeg', width: 512, height: 256 },
      { type: 'image/jpeg', width: 1024, height: 512 },
    ])
  })

  it('sends a picture with no view as its stored bytes, read at auto', async () => {
    const { seller, seen } = answering(200, fixture('openai-responses-text.json'))
    const big = await pngOf(2048, 1024, [200, 120, 40, 255])
    await seller.call({ ...requestOf(TEXT), readPicture: async () => big })
    const content = JSON.parse(String(seen[0]?.body)).input[1].content as {
      type: string
      detail?: string
      image_url?: string
    }[]
    const picture = content.find((part) => part.type === 'input_image')
    expect(picture?.detail).toBe('auto')
    expect(picture?.image_url).toBe(`data:image/png;base64,${Buffer.from(big).toString('base64')}`)
  })

  it('sends a call with no instructions as its message alone, with nothing for the cache to keep', async () => {
    const { seller, seen } = answering(200, fixture('openai-responses-text.json'))
    await seller.call(requestOf({ ...TEXT, instructions: '' } as CallInput))
    const sent = JSON.parse(String(seen[0]?.body))
    expect(sent.input).toHaveLength(1)
    expect(sent.input[0].role).toBe('user')
    expect(sent.prompt_cache_options).toEqual({ mode: 'explicit' })
    expect(JSON.stringify(sent)).not.toContain('prompt_cache_breakpoint')
  })

  it('sends the call’s output limit, and reads an answer cut off at it, with or without a schema, as cut off with its usage', async () => {
    const recorded = JSON.parse(fixture('openai-responses-text.json')) as Record<string, unknown>
    // The same answer, stopped at its output limit partway through its JSON.
    const cut = JSON.stringify({
      ...recorded,
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [
        {
          id: 'msg_cut',
          type: 'message',
          role: 'assistant',
          status: 'incomplete',
          content: [{ type: 'output_text', text: '{"ideas":["Bo', annotations: [] }],
        },
      ],
    })
    for (const input of [
      { ...TEXT, maxOutputTokens: 900 },
      { ...TEXT, schema: undefined, maxOutputTokens: 900 },
    ]) {
      const { seller, seen } = answering(200, cut)
      const error = await seller.call(requestOf(input as CallInput)).catch((e: unknown) => e)
      expect(JSON.parse(String(seen[0]?.body)).max_output_tokens).toBe(900)
      expect(error).toBeInstanceOf(SellerCutOff)
      expect((error as SellerCutOff).usage).toEqual({
        'input-token': 69,
        'cached-input-token': 0,
        'cache-write-input-token': 0,
        'output-token': 109,
      })
      expect(sellerFailure(error)).toBe('fail')
    }
  })

  it('sends the step’s reasoning effort and speed tier, and counts an answer at the tier it says it ran on', async () => {
    const recorded = JSON.parse(fixture('openai-responses-text.json')) as Record<string, unknown>
    const ranOn = (tier?: string) => answering(200, JSON.stringify({ ...recorded, service_tier: tier }))
    const standard = { 'input-token': 69, 'cached-input-token': 0, 'cache-write-input-token': 0, 'output-token': 109 }
    const fast = {
      'fast-input-token': 69,
      'fast-cached-input-token': 0,
      'fast-cache-write-input-token': 0,
      'fast-output-token': 109,
    }

    const onFast = ranOn('fast')
    const answer = await onFast.seller.call(requestOf(TEXT, { effort: 'low', tier: 'fast' }))
    expect(JSON.parse(String(onFast.seen[0]?.body))).toMatchObject({
      reasoning: { effort: 'low' },
      service_tier: 'fast',
    })
    expect(answer.usage).toEqual(fast)
    expectDeclared('openai', 'text', 'gpt-6-luna', answer.usage, 'fast')
    // Twice the standard rates: 69 tokens at US$0.20 and 109 at US$1 a million, with 18% GST at ₹96.31.
    expect(await priceUsage(db, 'openai', 'gpt-6-luna', answer.usage)).toEqual({
      currency: 'USD',
      sellerCost: 123n,
      realCost: 13_956n,
    })

    // A fast call moved to standard speed says so, and is counted, and priced, at the standard tier.
    const moved = await ranOn('default').seller.call(requestOf(TEXT, { effort: 'low', tier: 'fast' }))
    expect(moved.usage).toEqual(standard)
    expect(await priceUsage(db, 'openai', 'gpt-6-luna', moved.usage)).toMatchObject({ realCost: 6_978n })
    // Fast's former name counts as fast, and an answer that names no tier, or one never asked for, as the tier asked for.
    expect((await ranOn('priority').seller.call(requestOf(TEXT, { tier: 'fast' }))).usage).toEqual(fast)
    expect((await ranOn(undefined).seller.call(requestOf(TEXT, { tier: 'fast' }))).usage).toEqual(fast)
    expect((await ranOn('ultrafast').seller.call(requestOf(TEXT, { tier: 'fast' }))).usage).toEqual(fast)

    // A step that asks for no tier asks for the standard one, which a project set to Fast would not use unasked.
    const plain = ranOn('default')
    expect((await plain.seller.call(requestOf(TEXT, { effort: 'none' }))).usage).toEqual(standard)
    const sent = JSON.parse(String(plain.seen[0]?.body))
    expect(sent).toMatchObject({ reasoning: { effort: 'none' }, service_tier: 'default' })
    // An answer that says fast to a call that asked for standard is counted at standard, the tier asked for.
    expect((await ranOn('fast').seller.call(requestOf(TEXT))).usage).toEqual(standard)
    const bare = ranOn('default')
    await bare.seller.call(requestOf(TEXT))
    expect(JSON.parse(String(bare.seen[0]?.body)).reasoning).toBeUndefined()
  })

  it('reads a picture answer: its picture at its own size, and its text and picture tokens, at its real cost', async () => {
    const { seller, seen } = answering(200, fixture('openai-images.json'))
    const answer = await seller.call(requestOf(PICTURE))
    expect(seen[0]?.url).toBe('https://api.openai.com/v1/images/generations')
    expect(JSON.parse(String(seen[0]?.body))).toMatchObject({
      size: '1024x1024',
      quality: 'medium',
      output_format: 'png',
    })
    expect(answer.output).toMatchObject({ kind: 'pictures', pictures: [{ type: 'image/png', width: 16, height: 16 }] })
    expect(answer.usage).toEqual({ 'input-token': 34, 'image-input-token': 0, 'image-output-token': 439 })
    expectDeclared('openai', 'picture', 'gpt-image-2.5-sunburst', answer.usage)
    // 34 text tokens at US$5 and 439 picture tokens at US$30 a million: US$0.01334, as the bill check's call log shows.
    expect(await priceUsage(db, 'openai', 'gpt-image-2.5-sunburst', answer.usage)).toMatchObject({
      sellerCost: 13_340n,
    })
  })

  it('sends an edit’s reference pictures as files, at the step’s quality', async () => {
    const { seller, seen } = answering(200, fixture('openai-images.json'))
    await seller.call(requestOf(EDIT, { quality: 'low' }))
    expect(seen[0]?.url).toBe('https://api.openai.com/v1/images/edits')
    const form = seen[0]?.body
    if (!(form instanceof FormData)) throw new Error('the edit was not sent as a form')
    expect(form.get('quality')).toBe('low')
    expect(form.get('size')).toBe('1088x1088')
    expect(form.getAll('image[]').length + form.getAll('image').length).toBe(1)
  })

  it('sends a reference bigger than 576 patches as a smaller copy, and a small one as it is', async () => {
    const big = await pngOf(2400, 1344, [200, 120, 40, 255])
    const small = await pngOf(640, 360, [200, 120, 40, 255])
    const sizes: (number | undefined)[][] = []
    for (const picture of [big, small]) {
      const { seller, seen } = answering(200, fixture('openai-images.json'))
      await seller.call({ ...requestOf(EDIT), references: async () => [picture] })
      const form = seen[0]?.body
      if (!(form instanceof FormData)) throw new Error('the edit was not sent as a form')
      const [file] = [...form.getAll('image[]'), ...form.getAll('image')]
      if (!(file instanceof Blob)) throw new Error('the reference was not sent as a file')
      const header = readImageHeader(new Uint8Array(await file.arrayBuffer()))
      sizes.push([header?.width, header?.height])
    }
    expect(sizes).toEqual([
      [1024, 573],
      [640, 360],
    ])
  })

  it('reads error answers as the retry rules say', async () => {
    const failures = []
    for (const [status, body] of [
      [429, errorBody('requests', 'rate_limit_exceeded')],
      [503, errorBody('service_unavailable_error', 'server_is_overloaded')],
      [429, errorBody('insufficient_quota', 'insufficient_quota')],
      [400, errorBody('invalid_request_error', 'invalid_value')],
    ] as const) {
      const error = await answering(status, body)
        .seller.call(requestOf(TEXT))
        .catch((e: unknown) => e)
      expect(error).toBeInstanceOf(SellerError)
      failures.push(sellerFailure(error))
    }
    expect(failures).toEqual(['retry', 'retry', 'next-seller', 'fail'])
  })
})
