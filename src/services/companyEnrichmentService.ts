import type { CompanyProfile, EnrichmentInput, ProviderContribution } from '../domain/company.js'
import { CompanyNotFoundError, InvalidInputError, type EnrichmentError } from '../domain/errors.js'
import type { CompanyEnrichmentProvider } from '../adapters/provider.js'
import type { Logger } from '../shared/logger.js'
import { ok, err, isErr, type Result } from '../shared/result.js'
import { validateInput } from './inputValidation.js'
import { getContributedFields, mergeProfiles, hasSubstantiveData, assembleProfile } from './profileMerge.js'

export type CompanyEnrichmentService = {
  enrich(input: EnrichmentInput): Promise<Result<CompanyProfile, EnrichmentError>>
}

type CompanyEnrichmentServiceDeps = {
  providers: readonly CompanyEnrichmentProvider[]
  logger: Logger
}

export function createCompanyEnrichmentService(
  deps: CompanyEnrichmentServiceDeps,
): CompanyEnrichmentService {
  return {
    async enrich(input: EnrichmentInput): Promise<Result<CompanyProfile, EnrichmentError>> {
      const validationError = validateInput(input)
      if (validationError !== null) {
        return err(new InvalidInputError(input.value, validationError))
      }

      deps.logger.info('Enriching company', { kind: input.kind, value: input.value })

      // Call all providers in parallel — a failure in one does not block others
      const settled = await Promise.allSettled(
        deps.providers.map(provider =>
          provider.enrich(input).then(result => ({ provider, result })),
        ),
      )

      const partialProfiles = []
      const contributions: ProviderContribution[] = []
      let firstInfraError: EnrichmentError | undefined

      for (const outcome of settled) {
        if (outcome.status === 'rejected') {
          // Defensive — providers should use the Result pattern; this is a programming error
          deps.logger.error('Provider threw unexpectedly', { reason: outcome.reason })
          continue
        }

        const { provider, result } = outcome.value

        if (isErr(result)) {
          deps.logger.warn('Provider returned an error', {
            provider: provider.name,
            error: result.error.message,
          })
          contributions.push({ providerName: provider.name, success: false, contributedFields: [] })
          firstInfraError ??= result.error
          continue
        }

        if (result.value === null) {
          contributions.push({ providerName: provider.name, success: true, contributedFields: [] })
          continue
        }

        const fields = getContributedFields(result.value)
        contributions.push({ providerName: provider.name, success: true, contributedFields: fields })
        partialProfiles.push(result.value)
      }

      if (partialProfiles.length === 0) {
        const allFailed = contributions.every(c => !c.success)
        if (allFailed && firstInfraError !== undefined) {
          return err(firstInfraError)
        }
        return err(new CompanyNotFoundError(input.value))
      }

      const merged = mergeProfiles(partialProfiles)

      if (!hasSubstantiveData(merged)) {
        return err(new CompanyNotFoundError(input.value))
      }

      const profile = assembleProfile(merged, { providers: contributions })

      deps.logger.info('Company enrichment succeeded', {
        value: input.value,
        sources: contributions.filter(c => c.contributedFields.length > 0).map(c => c.providerName),
      })

      return ok(profile)
    },
  }
}
