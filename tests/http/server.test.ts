import { describe, it, expect, vi } from 'vitest'
import { buildServer } from '../../src/http/server.js'
import type { CompanyEnrichmentService } from '../../src/services/companyEnrichmentService.js'
import type { CompanyProfile } from '../../src/domain/company.js'
import { ok } from '../../src/shared/result.js'
import type { Logger } from '../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

const mockProfile: CompanyProfile = {
  name: 'Stripe',
  domain: 'stripe.com',
  description: null,
  logoUrl: null,
  industry: null,
  foundedYear: null,
  location: null,
  sourceMetadata: { providers: [] },
}

function makeService(): CompanyEnrichmentService {
  return { enrich: vi.fn().mockResolvedValue(ok(mockProfile)) }
}

describe('buildServer — rate limiting', () => {
  it('returns 429 with consistent error shape after exceeding 60 requests per minute', async () => {
    const app = buildServer(makeService(), noopLogger)

    // Exhaust the 60-request limit
    for (let i = 0; i < 60; i++) {
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
      expect(res.statusCode).toBe(200)
    }

    // 61st request should be rate limited
    const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
    await app.close()

    expect(res.statusCode).toBe(429)
    const body = JSON.parse(res.body) as { statusCode: number; error: string; message: string }
    expect(body.statusCode).toBe(429)
    expect(body.error).toBe('TooManyRequests')
    expect(body.message).toContain('60')
  })
})
