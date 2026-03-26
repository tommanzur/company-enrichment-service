import { describe, it, expect, vi } from 'vitest'
import { createCompanyEnrichmentService } from '../../src/services/companyEnrichmentService'
import type { CompanyEnrichmentProvider } from '../../src/adapters/provider'
import type { PartialCompanyProfile } from '../../src/domain/company'
import { ExternalApiError } from '../../src/domain/errors'
import { ok, err } from '../../src/shared/result'
import type { Logger } from '../../src/shared/logger'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

function makeProvider(
  name: string,
  result: Awaited<ReturnType<CompanyEnrichmentProvider['enrich']>>,
): CompanyEnrichmentProvider {
  return { name, enrich: vi.fn().mockResolvedValue(result) }
}

const wikidataProfile: PartialCompanyProfile = {
  name: 'Stripe',
  description: 'Online payment processing for internet businesses.',
  industry: 'Financial technology',
  foundedYear: 2010,
  location: 'United States of America',
  domain: 'stripe.com',
}

const logoDevProfile: PartialCompanyProfile = {
  name: 'Stripe, Inc.',
  domain: 'stripe.com',
  logoUrl: 'https://img.logo.dev/stripe.com?token=pk_test',
}

describe('CompanyEnrichmentService.enrich', () => {
  describe('success cases', () => {
    it('returns ok(profile) when a single provider returns data', async () => {
      const provider = makeProvider('wikidata', ok(wikidataProfile))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value.name).toBe('Stripe')
        expect(result.value.description).toBe(wikidataProfile.description)
        expect(result.value.logoUrl).toBeNull()
      }
    })

    it('merges fields from two providers — first provider wins per field', async () => {
      // Wikidata provides name, description, industry, etc.
      // LogoDev provides logoUrl (and a different name — should be ignored)
      const wikidata = makeProvider('wikidata', ok(wikidataProfile))
      const logoDev = makeProvider('logo.dev', ok(logoDevProfile))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        // Wikidata name takes priority over Logo.dev name
        expect(result.value.name).toBe('Stripe')
        // Logo.dev's logoUrl fills in what Wikidata doesn't have
        expect(result.value.logoUrl).toBe(logoDevProfile.logoUrl)
        expect(result.value.description).toBe(wikidataProfile.description)
        expect(result.value.foundedYear).toBe(2010)
      }
    })

    it('includes sourceMetadata reflecting contributions from all providers', async () => {
      const wikidata = makeProvider('wikidata', ok(wikidataProfile))
      const logoDev = makeProvider('logo.dev', ok(logoDevProfile))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        const { providers } = result.value.sourceMetadata
        expect(providers).toHaveLength(2)
        expect(providers[0]?.providerName).toBe('wikidata')
        expect(providers[0]?.success).toBe(true)
        expect(providers[1]?.providerName).toBe('logo.dev')
        expect(providers[1]?.success).toBe(true)
      }
    })

    it('returns a partial profile when one provider fails and the other succeeds', async () => {
      const apiError = new ExternalApiError('wikidata', 503, 'Service unavailable')
      const wikidata = makeProvider('wikidata', err(apiError))
      const logoDev = makeProvider('logo.dev', ok(logoDevProfile))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'domain', value: 'stripe.com' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value.logoUrl).toBe(logoDevProfile.logoUrl)
        // Wikidata fields are null since it failed
        expect(result.value.description).toBeNull()
        // sourceMetadata reflects the failure
        const wikidataContribution = result.value.sourceMetadata.providers.find(
          p => p.providerName === 'wikidata',
        )
        expect(wikidataContribution?.success).toBe(false)
      }
    })
  })

  describe('not found cases', () => {
    it('returns err(CompanyNotFoundError) when all providers return null', async () => {
      const wikidata = makeProvider('wikidata', ok(null))
      const logoDev = makeProvider('logo.dev', ok(null))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'NonExistentCo' })

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.kind).toBe('CompanyNotFoundError')
      }
    })

    it('returns err(CompanyNotFoundError) when providers only return domain and logoUrl (no substantive data)', async () => {
      // Logo.dev domain shortcut always contributes domain+logoUrl for any domain,
      // even ones that don't exist. Substantive data (name, description, etc.) must
      // come from a real knowledge base lookup to confirm the company was found.
      const domainOnlyProfile: PartialCompanyProfile = {
        domain: 'notarealcompany404.xyz',
        logoUrl: 'https://img.logo.dev/notarealcompany404.xyz?token=pk_test',
      }
      const logoDev = makeProvider('logo.dev', ok(domainOnlyProfile))
      const wikidata = makeProvider('wikidata', ok(null))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'domain', value: 'notarealcompany404.xyz' })

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.kind).toBe('CompanyNotFoundError')
      }
    })
  })

  describe('infrastructure error cases', () => {
    it('returns err(ExternalApiError) when all providers fail with errors', async () => {
      const apiError = new ExternalApiError('wikidata', 503, 'Upstream error')
      const wikidata = makeProvider('wikidata', err(apiError))
      const logoDev = makeProvider('logo.dev', err(new ExternalApiError('logo.dev', 500, 'Server error')))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.kind).toBe('ExternalApiError')
      }
    })
  })

  describe('invalid input cases', () => {
    it('returns err(InvalidInputError) for a domain with no dot', async () => {
      const provider = makeProvider('wikidata', ok(null))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      const result = await service.enrich({ kind: 'domain', value: 'nodot' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('InvalidInputError')
    })

    it('returns err(InvalidInputError) for an empty company name', async () => {
      const provider = makeProvider('wikidata', ok(null))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: '' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('InvalidInputError')
    })

    it('does not call any provider when input is invalid', async () => {
      const provider = makeProvider('wikidata', ok(null))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      await service.enrich({ kind: 'domain', value: '' })

      expect(provider.enrich).not.toHaveBeenCalled()
    })

    it('returns err(InvalidInputError) for a name exceeding 200 characters', async () => {
      const provider = makeProvider('wikidata', ok(null))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'A'.repeat(201) })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('InvalidInputError')
    })

    it('calls all providers with the exact input value', async () => {
      const wikidata = makeProvider('wikidata', ok(null))
      const logoDev = makeProvider('logo.dev', ok(null))
      const service = createCompanyEnrichmentService({ providers: [wikidata, logoDev], logger: noopLogger })

      const input = { kind: 'name' as const, value: 'Stripe' }
      await service.enrich(input)

      expect(wikidata.enrich).toHaveBeenCalledWith(input)
      expect(logoDev.enrich).toHaveBeenCalledWith(input)
    })
  })

  describe('profile assembly', () => {
    it('sets name and domain to null when providers return no value for those fields', async () => {
      // Covers the `?? null` fallback branches in assembleProfile
      const partialProfile: PartialCompanyProfile = { industry: 'Technology', description: 'A tech company' }
      const provider = makeProvider('test', ok(partialProfile))
      const service = createCompanyEnrichmentService({ providers: [provider], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'TechCo' })

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value.name).toBeNull()
        expect(result.value.domain).toBeNull()
        expect(result.value.logoUrl).toBeNull()
        expect(result.value.industry).toBe('Technology')
      }
    })
  })

  describe('defensive error handling', () => {
    it('does not crash when a provider throws unexpectedly', async () => {
      const throwing = { name: 'throwing', enrich: vi.fn().mockRejectedValue(new Error('unexpected')) }
      const wikidata = makeProvider('wikidata', ok(wikidataProfile))
      const service = createCompanyEnrichmentService({ providers: [throwing, wikidata], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'Stripe' })

      // The throwing provider is skipped; the service succeeds with data from wikidata
      expect(result.ok).toBe(true)
    })

    it('returns err(CompanyNotFoundError) when all providers throw unexpectedly', async () => {
      const throwing = { name: 'throwing', enrich: vi.fn().mockRejectedValue(new Error('unexpected')) }
      const service = createCompanyEnrichmentService({ providers: [throwing], logger: noopLogger })

      const result = await service.enrich({ kind: 'name', value: 'Stripe' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('CompanyNotFoundError')
    })
  })
})
