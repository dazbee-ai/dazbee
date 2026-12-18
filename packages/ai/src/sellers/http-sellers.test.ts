// Consolidated tests for HTTP AI seller adapters: OpenAI, Meta, OpenRouter, Pixazo, and ZenMux.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { type CallInput, readImageHeader } from '@dazbee/schema'

import { priceUsage } from '../price-list.ts'
import { db, pngOf } from '../test-ai.ts'
import { metaSeller } from './meta.ts'
import { openaiSeller } from './openai.ts'
import { aspectOf, openrouterSeller, resolutionOf } from './openrouter.ts'
import { pixazoSeller } from './pixazo.ts'
import { SellerCutOff, SellerError, sellerFailure, type SellerRequest } from './seller.ts'
import { expectDeclared, fakeFetch, fixture, referencesOf, testPicture } from './test-fetch.ts'
import { nearestAspect, zenmuxSeller } from './zenmux.ts'

const localFixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

const TEXT: CallInput = {
  kind: 'text',
  instructions: 'List ideas.',
  prompt: 'A coffee ad.',
  pictures: ['workspaces/w/originals/a'],
  schema: { type: 'object', properties: { ideas: { type: 'array', items: { type: 'string' } } } },
}
const PICTURE: CallInput = { kind: 'picture', prompt: 'A coffee cup.', pictures: [], width: 1024, height: 1024 }
const EDIT: CallInput = {
  kind: 'picture',
  prompt: 'Make it square.',
  pictures: ['workspaces/w/originals/a'],
  width: 1080,
  height: 1350,
}

function req(
  input: CallInput,
  model: string,
  options: Record<string, unknown> = {},
  extra: Partial<SellerRequest> = {},
): SellerRequest {
  return {
    call: { job: 'job', function: 'reading', preset: 'luna', index: 0 },
    model,
    input,
    options,
    signal: new AbortController().signal,
    readPicture: async () => testPicture(),
    references: referencesOf(input, () => testPicture()),
    keepRequestId: async () => undefined,
    ...extra,
  }
}

describe('openaiSeller', () => {
  const answering = (status: number, body: string) => {
    const seen: { url: string; body: unknown }[] = []
    const fetch = (async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith('data:')) seen.push({ url: String(url), body: init?.body })
      return new Response(body, { status, headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' } })
    }) as typeof globalThis.fetch
    return { seller: openaiSeller('test-key', { fetch }), seen }
  }

  it('handles Responses text calls: cache breakpoints, token/tier usage, pricing, labels/views, and cut-offs', async () => {
    const recorded = JSON.parse(localFixture('openai-responses-text.json')) as Record<string, unknown>
    const usage = {
      input_tokens: 12_000,
      input_tokens_details: {
        cached_tokens: 4000,
        cache_write_tokens: 7000,
        cache_write_tokens_details: { ttl_30m_tokens: 7000, ttl_12h_tokens: 0 },
      },
      output_tokens: 109,
    }
    const { seller, seen } = answering(200, JSON.stringify({ ...recorded, usage, service_tier: 'fast' }))
    const answer = await seller.call(
      req({ ...TEXT, labels: ['Post 1'] }, 'gpt-6-luna', { effort: 'low', tier: 'fast' }),
    )
    const sent = JSON.parse(String(seen[0]?.body))
    expect(sent.prompt_cache_options).toEqual({ mode: 'explicit' })
    expect(sent.input[0]).toMatchObject({
      role: 'developer',
      content: [{ prompt_cache_breakpoint: { mode: 'explicit' } }],
    })
    expect((sent.input[1].content as { type: string; text?: string }[]).map((p) => p.text ?? p.type)).toEqual([
      TEXT.prompt,
      'Post 1',
      'input_image',
    ])
    expect(answer.usage).toEqual({
      'fast-input-token': 1000,
      'fast-cached-input-token': 4000,
      'fast-cache-write-input-token': 7000,
      'fast-output-token': 109,
    })
    expectDeclared('openai', 'text', 'gpt-6-luna', answer.usage, 'fast')
    expect((await priceUsage(db, 'openai', 'gpt-6-luna', answer.usage)).currency).toBe('USD')

    // Fast downgraded to default bills standard; standard answered as fast still bills standard.
    const downgraded = await answering(200, JSON.stringify({ ...recorded, service_tier: 'default' })).seller.call(
      req(TEXT, 'gpt-6-luna', { tier: 'fast' }),
    )
    expect(downgraded.usage).toMatchObject({ 'input-token': 69, 'output-token': 109 })

    const cut = JSON.stringify({
      ...recorded,
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [],
    })
    const err = await answering(200, cut)
      .seller.call(req({ ...TEXT, maxOutputTokens: 900 }, 'gpt-6-luna'))
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SellerCutOff)
    expect(sellerFailure(err)).toBe('fail')
  })

  it('handles image gen/edits, downscales >576-patch references, and maps HTTP errors to retry rules', async () => {
    const gen = answering(200, localFixture('openai-images.json'))
    const ans = await gen.seller.call(req(PICTURE, 'gpt-image-2.5-sunburst'))
    expect(gen.seen[0]?.url).toBe('https://api.openai.com/v1/images/generations')
    expect(ans.usage).toEqual({ 'input-token': 34, 'image-input-token': 0, 'image-output-token': 439 })
    expectDeclared('openai', 'picture', 'gpt-image-2.5-sunburst', ans.usage)

    const big = await pngOf(2400, 1344, [200, 120, 40, 255])
    const edit = answering(200, localFixture('openai-images.json'))
    await edit.seller.call({
      ...req(EDIT, 'gpt-image-2.5-sunburst', { quality: 'low' }),
      references: async () => [big],
    })
    const form = edit.seen[0]?.body as FormData
    const [file] = [...form.getAll('image[]'), ...form.getAll('image')]
    const header = readImageHeader(new Uint8Array(await (file as Blob).arrayBuffer()))
    expect([header?.width, header?.height]).toEqual([1024, 573])

    const failures = []
    for (const [status, type, code] of [
      [429, 'requests', 'rate_limit_exceeded'],
      [503, 'service_unavailable_error', 'server_is_overloaded'],
      [429, 'insufficient_quota', 'insufficient_quota'],
      [400, 'invalid_request_error', 'invalid_value'],
    ] as const) {
      const body = JSON.stringify({ error: { message: 'test', type, code, param: null } })
      failures.push(
        sellerFailure(
          await answering(status, body)
            .seller.call(req(TEXT, 'gpt-6-luna'))
            .catch((e: unknown) => e),
        ),
      )
    }
    expect(failures).toEqual(['retry', 'retry', 'next-seller', 'fail'])
  })
})

describe('metaSeller & openrouterSeller', () => {
  it('handles Meta generations, indexed image[N] edits, INR pricing, and retry rules', async () => {
    const answering = (status: number, body: string) => {
      const seen: { url: string; body: unknown }[] = []
      const fetch = (async (url: string, init?: RequestInit) => {
        if (!String(url).startsWith('data:')) seen.push({ url: String(url), body: init?.body })
        return new Response(body, {
          status,
          headers: { 'content-type': 'application/json', 'x-request-id': 'meta-test' },
        })
      }) as typeof globalThis.fetch
      return { seller: metaSeller('test-key', { fetch }), seen }
    }
    const gen = answering(200, localFixture('meta-images.json'))
    const ans = await gen.seller.call(req(PICTURE, 'muse-image-1.0'))
    expect(ans.usage).toEqual({ picture: 1 })
    expectDeclared('meta', 'picture', 'muse-image-1.0', ans.usage)
    expect(await priceUsage(db, 'meta', 'muse-image-1.0', ans.usage)).toEqual({
      currency: 'INR',
      sellerCost: 930_000n,
      realCost: 1_097_400n,
    })

    const edit = answering(200, localFixture('meta-images.json'))
    await edit.seller.call(req({ ...EDIT, pictures: ['a', 'b'] }, 'muse-image-1.0'))
    expect([...(edit.seen[0]?.body as FormData).keys()].filter((k) => k.startsWith('image'))).toEqual([
      'image[0]',
      'image[1]',
    ])

    const failures = []
    for (const status of [429, 500, 402, 400]) {
      failures.push(
        sellerFailure(
          await answering(status, JSON.stringify({ error: { message: 'x', type: 'error', code: null } }))
            .seller.call(req(PICTURE, 'muse-image-1.0'))
            .catch((e: unknown) => e),
        ),
      )
    }
    expect(failures).toEqual(['retry', 'retry', 'next-seller', 'fail'])
  })

  it('handles OpenRouter image edits/marks/pricing, text cut-offs without service_tier, and 402 failover', async () => {
    const imagesBody = JSON.stringify({
      id: 'gen-test',
      data: [{ b64_json: fixture('picture.png.b64').trim() }],
      usage: { cost: 0.028 },
    })
    const { fetch, sent } = fakeFetch([['/images', { body: imagesBody }]])
    const ans = await openrouterSeller('test-key', { fetch }).call(
      req({ ...EDIT, marks: 'm' } as CallInput, 'bytedance-seed/seedream-5-5'),
    )
    expect(JSON.parse(String(sent[0]?.body))).toMatchObject({ resolution: '1.5K', aspect_ratio: '4:5' })
    expect(ans).toMatchObject({ usage: { picture: 1, 'reference-picture': 2 }, reportedCost: 0.028 })
    expectDeclared('openrouter', 'picture', 'bytedance-seed/seedream-5-5', ans.usage)
    expect([resolutionOf(1024, 1024), resolutionOf(2048, 2048), aspectOf(1200, 628)]).toEqual(['1K', '2K', '16:9'])

    const cut = JSON.stringify({
      id: 'c',
      object: 'response',
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [],
      usage: { input_tokens: 50, input_tokens_details: { cached_tokens: 0 }, output_tokens: 900, cost: 0.001 },
    })
    const orCut = fakeFetch([['/responses', { body: cut }]])
    const err = await openrouterSeller('test-key', { fetch: orCut.fetch })
      .call(req({ ...TEXT, maxOutputTokens: 900 }, 'openai/gpt-6-luna', { effort: 'low', tier: 'fast' }))
      .catch((e: unknown) => e)
    expect(JSON.parse(String(orCut.sent[0]?.body)).service_tier).toBeUndefined()
    expect(err).toBeInstanceOf(SellerCutOff)

    const out402 = fakeFetch([['/images', { status: 402, body: fixture('openrouter-402.json') }]])
    const e402 = await openrouterSeller('test-key', { fetch: out402.fetch })
      .call(req(EDIT, 'bytedance-seed/seedream-5-5'))
      .catch((e: unknown) => e)
    expect(e402).toBeInstanceOf(SellerError)
    expect(sellerFailure(e402)).toBe('next-seller')
  })
})

describe('pixazoSeller & zenmuxSeller', () => {
  it('handles Pixazo submit/poll/download, resume without resubmit, status lookup, and retry rules', async () => {
    const routes: Parameters<typeof fakeFetch>[0] = [
      ['/v1/edit-image', { status: 202, body: fixture('pixazo-submit.json') }],
      [
        '/v2/requests/status/',
        { body: fixture('pixazo-status-queued.json') },
        { body: fixture('pixazo-status-completed.json') },
      ],
      ['pictures.example.test', { body: testPicture(), headers: { 'content-type': 'image/png' } }],
    ]
    const kept: string[] = []
    const { fetch } = fakeFetch(routes)
    const ans = await pixazoSeller('test-key', { fetch, pollMs: 1 }).call(
      req(
        { ...EDIT, width: 1024, height: 1024 },
        'seedream-5-5',
        {},
        { keepRequestId: async (id) => void kept.push(id) },
      ),
    )
    expect(kept).toEqual([JSON.parse(fixture('pixazo-submit.json')).request_id])
    expect(ans.usage).toEqual({ picture: 1, 'reference-picture': 1 })
    expectDeclared('pixazo', 'picture', 'seedream-5-5', ans.usage)
    expect(await priceUsage(db, 'pixazo', 'seedream-5.5', ans.usage)).toMatchObject({ sellerCost: 28_000n })

    const resumed = fakeFetch(routes)
    await pixazoSeller('test-key', { fetch: resumed.fetch, pollMs: 1 }).call(
      req(EDIT, 'seedream-5-5', {}, { resumeId: 'seedream-5-5_earlier' }),
    )
    expect(resumed.sent[0]?.url).toContain('/v2/requests/status/seedream-5-5_earlier')

    const st = fakeFetch([['/v2/requests/status/', { body: JSON.stringify({ status: 'ERROR', error: 'x' }) }]])
    expect(await pixazoSeller('k', { fetch: st.fetch }).status?.('id', EDIT)).toEqual({ state: 'failed' })

    const err402 = fakeFetch([['/v1/edit-image', { status: 402, body: JSON.stringify({ error: 'x' }) }]])
    expect(
      sellerFailure(
        await pixazoSeller('k', { fetch: err402.fetch })
          .call(req(EDIT, 'seedream-5-5'))
          .catch((e: unknown) => e),
      ),
    ).toBe('next-seller')
  })

  it('handles ZenMux Vertex Seedream, chat completions/cut-off, Muse/GPT-Image, and Vertex errors', async () => {
    const vtx = fakeFetch([
      [':predict', { body: fixture('zenmux-seedream.json'), headers: { 'X-ZenMux-RequestId': 'zm-1' } }],
    ])
    const ans = await zenmuxSeller('test-key', { fetch: vtx.fetch }).call(
      req({ ...EDIT, height: 1920, marks: 'm' } as CallInput, 'bytedance/doubao-seedream-5.5'),
    )
    expect(ans).toMatchObject({ usage: { picture: 1, 'reference-picture': 2 }, requestId: 'zm-1' })
    expectDeclared('zenmux', 'picture', 'bytedance/doubao-seedream-5.5', ans.usage)
    expect([nearestAspect(1080, 1350), nearestAspect(1200, 628)]).toEqual(['3:4', '16:9'])

    const chatBody = JSON.stringify({
      id: 'c1',
      choices: [{ index: 0, message: { role: 'assistant', content: '{"ideas":["Bold"]}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 20 } },
    })
    const chat = fakeFetch([['/chat/completions', { body: chatBody }]])
    const textAns = await zenmuxSeller('test-key', { fetch: chat.fetch }).call(
      req({ ...TEXT, labels: ['L1'] }, 'openai/gpt-6-luna', { effort: 'none', tier: 'fast' }),
    )
    expect(JSON.parse(String(chat.sent[0]?.body))).toMatchObject({ reasoning_effort: 'none' })
    expect(JSON.parse(String(chat.sent[0]?.body)).service_tier).toBeUndefined()
    expect(textAns.usage).toEqual({ 'input-token': 100, 'cached-input-token': 20, 'output-token': 40 })

    const cut = fakeFetch([
      [
        '/chat/completions',
        {
          body: JSON.stringify({
            id: 'c2',
            choices: [{ index: 0, message: { role: 'assistant', content: '{' }, finish_reason: 'length' }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
        },
      ],
    ])
    expect(
      await zenmuxSeller('test-key', { fetch: cut.fetch })
        .call(req({ ...TEXT, maxOutputTokens: 50 }, 'openai/gpt-6-luna'))
        .catch((e: unknown) => e),
    ).toBeInstanceOf(SellerCutOff)

    const muse = fakeFetch([['/images/edits', { body: fixture('meta-images.json') }]])
    expect(
      (await zenmuxSeller('test-key', { fetch: muse.fetch }).call(req(EDIT, 'meta/muse-image-1.0'))).usage,
    ).toEqual({ picture: 1 })

    const fail402 = fakeFetch([
      [':predict', { status: 402, body: JSON.stringify({ error: { message: 'no', code: 402 } }) }],
    ])
    expect(
      sellerFailure(
        await zenmuxSeller('test-key', { fetch: fail402.fetch })
          .call(req(EDIT, 'bytedance/doubao-seedream-5.5'))
          .catch((e: unknown) => e),
      ),
    ).toBe('next-seller')
  })
})
