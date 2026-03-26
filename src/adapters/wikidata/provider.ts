import type { CompanyEnrichmentProvider } from '../provider'
import type { EnrichmentInput, PartialCompanyProfile } from '../../domain/company'
import type { InfrastructureError } from '../../domain/errors'
import { ValidationError } from '../../domain/errors'
import type { Logger } from '../../shared/logger'
import { ok, err, isErr, type Result } from '../../shared/result'
import type { WikidataClient } from './client'
import {
  WikidataSPARQLResponseSchema,
  WikidataSearchResponseSchema,
} from './schemas'
import { mapWikidataBindingToProfile } from './mapper'

const SERVICE_NAME = 'wikidata'

// Searches for a company entity by its official website (P856).
// Uses VALUES with concrete URIs instead of FILTER — Wikidata can perform an indexed
// lookup on P856 values directly, making this ~40x faster than a FILTER/CONTAINS scan.
function buildDomainQuery(domain: string): string {
  const d = domain.toLowerCase()
  const uris = [
    `<https://${d}>`,
    `<https://${d}/>`,
    `<http://${d}>`,
    `<http://${d}/>`,
    `<https://www.${d}>`,
    `<https://www.${d}/>`,
    `<http://www.${d}>`,
    `<http://www.${d}/>`,
  ].join(' ')
  return `
SELECT ?item ?itemLabel ?description ?industryLabel ?foundedDate ?countryLabel WHERE {
  VALUES ?website { ${uris} }
  ?item wdt:P856 ?website .
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") BIND(?desc AS ?description) }
  OPTIONAL { ?item wdt:P452 ?industry }
  OPTIONAL { ?item wdt:P571 ?foundedDate }
  OPTIONAL { ?item wdt:P17 ?country }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "[AUTO_LANGUAGE],en". }
}
LIMIT 1`.trim()
}

// Fetches company details for a known Wikidata entity ID.
// Using VALUES with a specific QID allows an indexed lookup — fast regardless of database size.
function buildEntityQuery(entityId: string): string {
  return `
SELECT ?item ?itemLabel ?description ?industryLabel ?foundedDate ?countryLabel ?officialWebsite WHERE {
  VALUES ?item { wd:${entityId} }
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") BIND(?desc AS ?description) }
  OPTIONAL { ?item wdt:P452 ?industry }
  OPTIONAL { ?item wdt:P571 ?foundedDate }
  OPTIONAL { ?item wdt:P17 ?country }
  OPTIONAL { ?item wdt:P856 ?officialWebsite }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "[AUTO_LANGUAGE],en". }
}
LIMIT 1`.trim()
}

type WikidataProviderDeps = {
  client: WikidataClient
  logger: Logger
}

export function createWikidataProvider(deps: WikidataProviderDeps): CompanyEnrichmentProvider {
  // For name input: use wbsearchentities (fast text index) to find the QID,
  // then fetch entity details via SPARQL with a VALUES lookup.
  // This two-step approach avoids slow full-text SPARQL label scans.
  async function enrichByName(name: string): Promise<Result<PartialCompanyProfile | null, InfrastructureError>> {
    const searchResult = await deps.client.searchEntities(name)
    if (isErr(searchResult)) return searchResult

    const parsedSearch = WikidataSearchResponseSchema.safeParse(searchResult.value)
    if (!parsedSearch.success) {
      deps.logger.error('Wikidata search response failed validation', { issues: parsedSearch.error.issues })
      return err(new ValidationError(SERVICE_NAME, parsedSearch.error.issues, parsedSearch.error))
    }

    // Find the first result whose label matches the query (case-insensitive)
    const match = parsedSearch.data.search.find(
      r => r.label?.toLowerCase() === name.toLowerCase(),
    ) ?? parsedSearch.data.search.at(0)

    if (match === undefined) {
      return ok(null)
    }

    const entityResult = await deps.client.query(buildEntityQuery(match.id))
    if (isErr(entityResult)) return entityResult

    const parsedEntity = WikidataSPARQLResponseSchema.safeParse(entityResult.value)
    if (!parsedEntity.success) {
      deps.logger.error('Wikidata entity query failed validation', { issues: parsedEntity.error.issues })
      return err(new ValidationError(SERVICE_NAME, parsedEntity.error.issues, parsedEntity.error))
    }

    const binding = parsedEntity.data.results.bindings.at(0)
    return ok(binding !== undefined ? mapWikidataBindingToProfile(binding) : null)
  }

  return {
    name: SERVICE_NAME,

    async enrich(input: EnrichmentInput): Promise<Result<PartialCompanyProfile | null, InfrastructureError>> {
      if (input.kind === 'name') {
        return enrichByName(input.value)
      }

      const httpResult = await deps.client.query(buildDomainQuery(input.value))
      if (isErr(httpResult)) return httpResult

      const parsed = WikidataSPARQLResponseSchema.safeParse(httpResult.value)
      if (!parsed.success) {
        deps.logger.error('Wikidata response failed schema validation', { issues: parsed.error.issues })
        return err(new ValidationError(SERVICE_NAME, parsed.error.issues, parsed.error))
      }

      const binding = parsed.data.results.bindings.at(0)
      return ok(binding !== undefined ? mapWikidataBindingToProfile(binding) : null)
    },
  }
}
