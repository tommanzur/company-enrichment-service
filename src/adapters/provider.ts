import type { EnrichmentInput, PartialCompanyProfile } from '../domain/company'
import type { InfrastructureError } from '../domain/errors'
import type { Result } from '../shared/result'

// The port interface that every data provider must implement.
// The service layer depends only on this abstraction — it has zero knowledge
// of Wikidata, Logo.dev, or any other concrete provider.
export interface CompanyEnrichmentProvider {
  readonly name: string
  enrich(input: EnrichmentInput): Promise<Result<PartialCompanyProfile | null, InfrastructureError>>
}
