import type { CompanyEnrichmentProvider } from '../provider'
import type { EnrichmentInput, PartialCompanyProfile } from '../../domain/company'
import type { InfrastructureError } from '../../domain/errors'
import { ValidationError } from '../../domain/errors'
import type { Logger } from '../../shared/logger'
import { ok, err, isErr, type Result } from '../../shared/result'
import type { LogoDevClientConfig } from './client'
import { createLogoDevClient } from './client'
import { LogoDevSearchResponseSchema } from './schemas'
import { mapLogoDevResultToProfile } from './mapper'

const SERVICE_NAME = 'logo.dev'

type LogoDevProviderConfig = LogoDevClientConfig & {
  // Publishable key (pk_...) — safe to embed in CDN URLs returned to clients.
  // Separate from apiKey (sk_...) which must never leave the server.
  readonly cdnToken: string
}

// Logo.dev has two operating modes depending on input type:
//
//   domain → No API call needed. Construct the logo URL directly from img.logo.dev,
//            which serves logos by domain without requiring authentication.
//
//   name   → Call the search API to find the best domain match, then map the result.
//            Requires an API key.
export function createLogoDevProvider(
  config: LogoDevProviderConfig,
  logger: Logger,
): CompanyEnrichmentProvider {
  const client = createLogoDevClient(config, logger)

  return {
    name: SERVICE_NAME,

    async enrich(input: EnrichmentInput): Promise<Result<PartialCompanyProfile | null, InfrastructureError>> {
      if (input.kind === 'domain') {
        return ok({
          domain: input.value,
          logoUrl: `https://img.logo.dev/${input.value}?token=${config.cdnToken}`,
        })
      }

      const httpResult = await client.searchByName(input.value)
      if (isErr(httpResult)) return httpResult

      const parsed = LogoDevSearchResponseSchema.safeParse(httpResult.value)
      if (!parsed.success) {
        logger.error('Logo.dev response failed schema validation', { issues: parsed.error.issues })
        return err(new ValidationError(SERVICE_NAME, parsed.error.issues, parsed.error))
      }

      const firstResult = parsed.data.at(0)
      if (firstResult === undefined) {
        return ok(null)
      }

      return ok(mapLogoDevResultToProfile(firstResult, config.cdnToken))
    },
  }
}
