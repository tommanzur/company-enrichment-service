import { describe, it, expect, vi } from 'vitest'
import { buildServer } from '../../../src/http/server.js'
import type { CompanyEnrichmentService } from '../../../src/services/companyEnrichmentService.js'
import type { CompanyProfile } from '../../../src/domain/company.js'
import {
  CompanyNotFoundError,
  ExternalApiError,
  InvalidInputError,
  ValidationError,
} from '../../../src/domain/errors.js'
import { ok, err } from '../../../src/shared/result.js'
import type { Logger } from '../../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

const stripeProfile: CompanyProfile = {
  name: 'Stripe',
  domain: 'stripe.com',
  description: 'Online payment processing for internet businesses.',
  logoUrl: 'https://img.logo.dev/stripe.com?token=pk_test',
  industry: 'Financial technology',
  foundedYear: 2010,
  location: 'United States',
  sourceMetadata: { providers: [] },
}

function makeService(
  result: Awaited<ReturnType<CompanyEnrichmentService['enrich']>>,
): CompanyEnrichmentService {
  return { enrich: vi.fn().mockResolvedValue(result) }
}

describe('GET /companies/enrich', () => {
  describe('2xx — success', () => {
    it('returns 200 with CompanyProfile for ?domain= query param', async () => {
      const app = buildServer(makeService(ok(stripeProfile)), noopLogger)
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
      await app.close()

      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.body) as CompanyProfile
      expect(body.name).toBe('Stripe')
      expect(body.domain).toBe('stripe.com')
      expect(body.foundedYear).toBe(2010)
    })

    it('returns 200 with CompanyProfile for ?name= query param', async () => {
      const app = buildServer(makeService(ok(stripeProfile)), noopLogger)
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?name=Stripe' })
      await app.close()

      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.body) as CompanyProfile
      expect(body.name).toBe('Stripe')
    })

    it('passes domain input to the service when ?domain= is provided', async () => {
      const service = makeService(ok(stripeProfile))
      const app = buildServer(service, noopLogger)
      await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
      await app.close()

      expect(service.enrich).toHaveBeenCalledWith({ kind: 'domain', value: 'stripe.com' })
    })

    it('passes name input to the service when ?name= is provided', async () => {
      const service = makeService(ok(stripeProfile))
      const app = buildServer(service, noopLogger)
      await app.inject({ method: 'GET', url: '/companies/enrich?name=Stripe' })
      await app.close()

      expect(service.enrich).toHaveBeenCalledWith({ kind: 'name', value: 'Stripe' })
    })
  })

  describe('4xx — client errors', () => {
    it('returns 400 when neither domain nor name is provided', async () => {
      const app = buildServer(makeService(ok(stripeProfile)), noopLogger)
      const res = await app.inject({ method: 'GET', url: '/companies/enrich' })
      await app.close()

      expect(res.statusCode).toBe(400)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('InvalidInputError')
      expect(typeof body.message).toBe('string')
    })

    it('returns 400 when both domain and name are provided', async () => {
      const app = buildServer(makeService(ok(stripeProfile)), noopLogger)
      const res = await app.inject({
        method: 'GET',
        url: '/companies/enrich?domain=stripe.com&name=Stripe',
      })
      await app.close()

      expect(res.statusCode).toBe(400)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('InvalidInputError')
      expect(body.message).toContain('not both')
    })

    it('does not call the service when query params are missing', async () => {
      const service = makeService(ok(stripeProfile))
      const app = buildServer(service, noopLogger)
      await app.inject({ method: 'GET', url: '/companies/enrich' })
      await app.close()

      expect(service.enrich).not.toHaveBeenCalled()
    })

    it('returns 400 for InvalidInputError from the service', async () => {
      const app = buildServer(
        makeService(err(new InvalidInputError('bad', 'Expected format: hostname.tld'))),
        noopLogger,
      )
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=bad' })
      await app.close()

      expect(res.statusCode).toBe(400)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('InvalidInputError')
    })

    it('returns 404 for CompanyNotFoundError', async () => {
      const app = buildServer(makeService(err(new CompanyNotFoundError('unknown.xyz'))), noopLogger)
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=unknown.xyz' })
      await app.close()

      expect(res.statusCode).toBe(404)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('CompanyNotFoundError')
    })
  })

  describe('5xx — upstream errors', () => {
    it('returns 502 for ExternalApiError', async () => {
      const app = buildServer(
        makeService(err(new ExternalApiError('wikidata', 503, 'Service unavailable'))),
        noopLogger,
      )
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
      await app.close()

      expect(res.statusCode).toBe(502)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('ExternalApiError')
    })

    it('returns 502 for ValidationError', async () => {
      const app = buildServer(
        makeService(err(new ValidationError('wikidata', []))),
        noopLogger,
      )
      const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
      await app.close()

      expect(res.statusCode).toBe(502)
      const body = JSON.parse(res.body) as { error: string; message: string }
      expect(body.error).toBe('ValidationError')
    })
  })

  describe('error response shape', () => {
    it('all error responses have consistent { error, message } shape', async () => {
      const errorCases = [
        new InvalidInputError('x', 'bad format'),
        new CompanyNotFoundError('x'),
        new ExternalApiError('svc', 500, 'upstream error'),
        new ValidationError('svc', []),
      ]

      for (const e of errorCases) {
        const app = buildServer(makeService(err(e)), noopLogger)
        const res = await app.inject({ method: 'GET', url: '/companies/enrich?domain=stripe.com' })
        await app.close()

        const body = JSON.parse(res.body) as Record<string, unknown>
        expect(typeof body['error']).toBe('string')
        expect(typeof body['message']).toBe('string')
      }
    })
  })
})
