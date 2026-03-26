import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createWikidataClient } from '../../../src/adapters/wikidata/client.js'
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

describe('WikidataClient', () => {
  beforeEach(() => mockFetch.mockReset())

  describe('query', () => {
    it('returns ok(body) on a successful 200 response', async () => {
      const body = { results: { bindings: [] } }
      mockFetch.mockResolvedValue(mockResponse(200, body))

      const client = createWikidataClient(noopLogger)
      const result = await client.query('SELECT * WHERE { ?s ?p ?o } LIMIT 1')

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toEqual(body)
    })

    it('returns err(ExternalApiError) with null statusCode on timeout/abort', async () => {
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

      const client = createWikidataClient(noopLogger)
      const result = await client.query('SELECT * WHERE { ?s ?p ?o }')

      vi.restoreAllMocks()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.kind).toBe('ExternalApiError')
        expect(result.error.statusCode).toBeNull()
      }
    })

    it('returns err(ExternalApiError) on non-ok status', async () => {
      mockFetch.mockResolvedValue(mockResponse(500, {}))

      const client = createWikidataClient(noopLogger)
      const result = await client.query('SELECT * WHERE { ?s ?p ?o }')

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.kind).toBe('ExternalApiError')
        expect(result.error.statusCode).toBe(500)
      }
    })
  })

  describe('searchEntities', () => {
    it('returns ok(body) on a successful 200 response', async () => {
      const body = { search: [{ id: 'Q1281761', label: 'Stripe' }] }
      mockFetch.mockResolvedValue(mockResponse(200, body))

      const client = createWikidataClient(noopLogger)
      const result = await client.searchEntities('Stripe')

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toEqual(body)
    })

    it('returns err(ExternalApiError) on network failure', async () => {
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

      const client = createWikidataClient(noopLogger)
      const result = await client.searchEntities('Stripe')

      vi.restoreAllMocks()
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ExternalApiError')
    })

    it('includes the search term in the request URL', async () => {
      mockFetch.mockResolvedValue(mockResponse(200, { search: [] }))

      const client = createWikidataClient(noopLogger)
      await client.searchEntities('Stripe Inc')

      const calledUrl = mockFetch.mock.calls[0]?.[0] as string
      expect(calledUrl).toContain('Stripe')
    })
  })
})
