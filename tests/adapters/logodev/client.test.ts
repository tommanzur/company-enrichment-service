import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createLogoDevClient } from '../../../src/adapters/logodev/client.js'
import type { Logger } from '../../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

describe('LogoDevClient.searchByName', () => {
  beforeEach(() => mockFetch.mockReset())

  it('returns ok(body) on a successful 200 response', async () => {
    const body = [{ name: 'Stripe', domain: 'stripe.com' }]
    mockFetch.mockResolvedValue(mockResponse(200, body))

    const client = createLogoDevClient({ apiKey: 'sk_test' }, noopLogger)
    const result = await client.searchByName('Stripe')

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value).toEqual(body)
  })

  it('returns err(ExternalApiError) with null statusCode on timeout/abort', async () => {
    // Spy on AbortSignal.timeout and return an already-aborted signal so the
    // mock fetch can reject synchronously — avoids relying on the timer firing
    // inside a vitest worker (which is unreliable due to WeakRef / GC behaviour).
    const controller = new AbortController()
    controller.abort(new DOMException('The operation timed out', 'TimeoutError'))
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(controller.signal)

    mockFetch.mockImplementation((_url: string, opts: { signal?: AbortSignal }) =>
      new Promise<Response>((_, reject) => {
        const sig = opts?.signal
        if (sig?.aborted) { reject(sig.reason); return }
        sig?.addEventListener('abort', () => reject(sig.reason))
      }),
    )

    const client = createLogoDevClient({ apiKey: 'sk_test' }, noopLogger)
    const result = await client.searchByName('Stripe')

    vi.restoreAllMocks()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('ExternalApiError')
      expect(result.error.statusCode).toBeNull()
    }
  })

  it('returns err(ExternalApiError) on 401', async () => {
    mockFetch.mockResolvedValue(mockResponse(401, {}))

    const client = createLogoDevClient({ apiKey: 'sk_test' }, noopLogger)
    const result = await client.searchByName('Stripe')

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('ExternalApiError')
      expect(result.error.statusCode).toBe(401)
    }
  })

  it('returns err(ExternalApiError) on 403', async () => {
    mockFetch.mockResolvedValue(mockResponse(403, {}))

    const client = createLogoDevClient({ apiKey: 'sk_test' }, noopLogger)
    const result = await client.searchByName('Stripe')

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.statusCode).toBe(403)
  })

  it('returns err(ExternalApiError) on non-auth error status (500)', async () => {
    mockFetch.mockResolvedValue(mockResponse(500, {}))

    const client = createLogoDevClient({ apiKey: 'sk_test' }, noopLogger)
    const result = await client.searchByName('Stripe')

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('ExternalApiError')
      expect(result.error.statusCode).toBe(500)
    }
  })

  it('uses the provided baseUrl', async () => {
    mockFetch.mockResolvedValue(mockResponse(200, []))

    const client = createLogoDevClient({ apiKey: 'sk_test', baseUrl: 'https://custom.api' }, noopLogger)
    await client.searchByName('Stripe')

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('https://custom.api'),
      expect.any(Object),
    )
  })
})
