import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createWikidataProvider } from '../../../src/adapters/wikidata/provider.js'
import { ExternalApiError } from '../../../src/domain/errors.js'
import { ok, err } from '../../../src/shared/result.js'
import type { Logger } from '../../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

const { mockQuery, mockSearchEntities } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockSearchEntities: vi.fn(),
}))

vi.mock('../../../src/adapters/wikidata/client.js', () => ({
  createWikidataClient: () => ({ query: mockQuery, searchEntities: mockSearchEntities }),
}))

// Helpers for building valid SPARQL response shapes
function sparqlResponse(bindings: object[]) {
  return { results: { bindings } }
}

function binding(overrides: object = {}) {
  return {
    item: { type: 'uri', value: 'http://www.wikidata.org/entity/Q1281761' },
    itemLabel: { type: 'literal', value: 'Stripe' },
    description: { type: 'literal', value: 'financial services company' },
    industryLabel: { type: 'literal', value: 'financial technology' },
    foundedDate: { type: 'literal', value: '2010-01-01T00:00:00Z' },
    countryLabel: { type: 'literal', value: 'United States of America' },
    ...overrides,
  }
}

function searchResponse(results: object[]) {
  return { search: results }
}

describe('WikidataProvider', () => {
  beforeEach(() => {
    mockQuery.mockReset()
    mockSearchEntities.mockReset()
  })

  function makeProvider() {
    return createWikidataProvider({ client: { query: mockQuery, searchEntities: mockSearchEntities }, logger: noopLogger })
  }

  describe('domain input', () => {
    it('returns a mapped profile when binding is found', async () => {
      mockQuery.mockResolvedValue(ok(sparqlResponse([binding()])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value?.name).toBe('Stripe')
        expect(result.value?.industry).toBe('financial technology')
        expect(result.value?.foundedYear).toBe(2010)
      }
    })

    it('returns ok(null) when no bindings are returned', async () => {
      mockQuery.mockResolvedValue(ok(sparqlResponse([])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'domain', value: 'unknown.com' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toBeNull()
    })

    it('propagates ExternalApiError from the client', async () => {
      mockQuery.mockResolvedValue(err(new ExternalApiError('wikidata', 503, 'Unavailable')))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ExternalApiError')
    })

    it('returns err(ValidationError) when the SPARQL response fails schema validation', async () => {
      mockQuery.mockResolvedValue(ok({ not: 'valid' }))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ValidationError')
    })
  })

  describe('name input', () => {
    it('returns ok(null) when the entity search returns no results', async () => {
      mockSearchEntities.mockResolvedValue(ok(searchResponse([])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'UnknownCo' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toBeNull()
    })

    it('finds exact label match and fetches entity details', async () => {
      mockSearchEntities.mockResolvedValue(
        ok(searchResponse([
          { id: 'Q999', label: 'Not Stripe' },
          { id: 'Q1281761', label: 'Stripe' },
        ])),
      )
      mockQuery.mockResolvedValue(ok(sparqlResponse([binding()])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value?.name).toBe('Stripe')
      // Should have queried for Q1281761 (the exact label match)
      const querySparql = mockQuery.mock.calls[0]?.[0] as string
      expect(querySparql).toContain('Q1281761')
    })

    it('falls back to the first result when no exact label match', async () => {
      mockSearchEntities.mockResolvedValue(
        ok(searchResponse([{ id: 'Q777', label: 'Stripe Inc.' }])),
      )
      mockQuery.mockResolvedValue(ok(sparqlResponse([binding({ itemLabel: { type: 'literal', value: 'Stripe Inc.' } })])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      const querySparql = mockQuery.mock.calls[0]?.[0] as string
      expect(querySparql).toContain('Q777')
    })

    it('returns ok(null) when entity query returns no bindings', async () => {
      mockSearchEntities.mockResolvedValue(ok(searchResponse([{ id: 'Q1281761', label: 'Stripe' }])))
      mockQuery.mockResolvedValue(ok(sparqlResponse([])))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.value).toBeNull()
    })

    it('propagates ExternalApiError from searchEntities', async () => {
      mockSearchEntities.mockResolvedValue(err(new ExternalApiError('wikidata', 503, 'Unavailable')))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ExternalApiError')
    })

    it('propagates ExternalApiError from the entity query', async () => {
      mockSearchEntities.mockResolvedValue(ok(searchResponse([{ id: 'Q1281761', label: 'Stripe' }])))
      mockQuery.mockResolvedValue(err(new ExternalApiError('wikidata', 504, 'Timeout')))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ExternalApiError')
    })

    it('returns err(ValidationError) when search response fails schema validation', async () => {
      mockSearchEntities.mockResolvedValue(ok({ wrong: 'shape' }))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ValidationError')
    })

    it('returns err(ValidationError) when entity query response fails schema validation', async () => {
      mockSearchEntities.mockResolvedValue(ok(searchResponse([{ id: 'Q1281761', label: 'Stripe' }])))
      mockQuery.mockResolvedValue(ok({ wrong: 'shape' }))
      const provider = makeProvider()
      const result = await provider.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('ValidationError')
    })
  })
})
