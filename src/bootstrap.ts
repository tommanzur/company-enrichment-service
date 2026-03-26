import { createWikidataClient } from './adapters/wikidata/client.js'
import { createWikidataProvider } from './adapters/wikidata/provider.js'
import { createLogoDevProvider } from './adapters/logodev/provider.js'
import { createCompanyEnrichmentService } from './services/companyEnrichmentService.js'
import type { CompanyEnrichmentService } from './services/companyEnrichmentService.js'
import type { Logger } from './shared/logger.js'

// Creates the enrichment service wired with all available providers.
// Logo.dev is optional — if LOGODEV_API_KEY or LOGODEV_CDN_TOKEN are absent,
// the service starts with Wikidata only and logs a warning.
export function createEnrichmentService(logger: Logger): CompanyEnrichmentService {
  const providers = [
    createWikidataProvider({ client: createWikidataClient(logger), logger }),
  ]

  const apiKey = process.env['LOGODEV_API_KEY']
  const cdnToken = process.env['LOGODEV_CDN_TOKEN']

  if (apiKey && cdnToken) {
    providers.push(createLogoDevProvider({ apiKey, cdnToken }, logger))
  } else {
    logger.warn(
      'Logo.dev provider disabled — set LOGODEV_API_KEY and LOGODEV_CDN_TOKEN to enable logo and brand data',
    )
  }

  return createCompanyEnrichmentService({ providers, logger })
}
