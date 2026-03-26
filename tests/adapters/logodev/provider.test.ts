import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createLogoDevProvider } from '../../../src/adapters/logodev/provider.js'
import { ExternalApiError } from '../../../src/domain/errors.js'
import { ok, err } from '../../../src/shared/result.js'
import type { Logger } from '../../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }
const CDN_TOKEN = 'pk_test'
const API_KEY = 'sk_test'

const { mockSearchByName } = vi.hoisted(() => ({
  mockSearchByName: vi.fn(),
}))

vi.mock('../../../src/adapters/logodev/client.js', () => ({
  createLogoDevClient: () => ({ searchByName: mockSearchByName }),
}))

describe('LogoDevProvider', () => {
  beforeEach(() => mockSearchByName.mockReset())

  function makeProvider() {
    return createLogoDevProvider({ apiKey: API_KEY, cdnToken: CDN_TOKEN }, noopLogger)
  }

  describe('domain input — shortcut (no API call)', () => {
    it('returns logo URL constructed from domain and cdnToken', async () => {
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value?.domain).toBe('stripe.com')
        expect(result.value?.logoUrl).toBe(`https://img.logo.dev/stripe.com?token=${CDN_TOKEN}`)
      }
      expect(mockSearchByName).not.toHaveBeenCalled()
    })
  })

  describe('name input — API search', () => {
    it('returns a mapped profile for the first search result', async () => {
      mockSearchByName.mockResolvedValue(
        ok([{ name: 'Stripe, Inc.', domain: 'stripe.com', logo_url: null }]),
      )
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value?.name).toBe('Stripe, Inc.')
        expect(result.value?.domain).toBe('stripe.com')
        expect(result.value?.logoUrl).toContain(CDN_TOKEN)
      }
    })

    it('uses the provided logo_url when present', async () => {
      mockSearchByName.mockResolvedValue(
        ok([{ name: 'Stripe', domain: 'stripe.com', logo_url: 'https://cdn.example.com/stripe.png' }]),
      )
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value?.logoUrl).toBe('https://cdn.example.com/stripe.png')
    })

    it('returns ok(null) when the search returns an empty array', async () => {
      mockSearchByName.mockResolvedValue(ok([]))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'UnknownCo' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toBeNull()
    })

    it('propagates ExternalApiError from the client', async () => {
      mockSearchByName.mockResolvedValue(
        err(new ExternalApiError('logo.dev', 503, 'Service unavailable')),
      )
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ExternalApiError')
    })

    it('returns err(ValidationError) when the response fails schema validation', async () => {
      mockSearchByName.mockResolvedValue(ok({ not: 'an array' }))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ValidationError')
    })
  })
})
