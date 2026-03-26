import type { Logger } from '../../shared/logger'
import { ok, err, type Result } from '../../shared/result'
import { ExternalApiError } from '../../domain/errors'

const SERVICE_NAME = 'wikidata'
const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql'
const API_ENDPOINT = 'https://www.wikidata.org/w/api.php'
const DEFAULT_TIMEOUT_MS = 20_000

// Wikidata requires a descriptive User-Agent for all API requests per their usage policy.
// See: https://www.mediawiki.org/wiki/Wikimedia_REST_API#Terms_and_conditions
const USER_AGENT = 'CompanyEnrichmentService/1.0 (https://github.com/tommanzur/company-enrichment-service)'

export type WikidataClient = {
  // Runs a SPARQL query against the Wikidata query service
  query(sparql: string): Promise<Result<unknown, ExternalApiError>>
  // Searches for Wikidata entities by label using the MediaWiki Action API (fast text index)
  searchEntities(search: string): Promise<Result<unknown, ExternalApiError>>
}

// Both methods return Result<unknown, ExternalApiError>.
// The client returns `unknown` — schema validation happens in the provider, not here.
export function createWikidataClient(logger: Logger, timeoutMs = DEFAULT_TIMEOUT_MS): WikidataClient {
  async function fetchJson(url: string, description: string): Promise<Result<unknown, ExternalApiError>> {
    logger.info(`Wikidata: ${description}`, { url: url.slice(0, 100) })

    let response: Response
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (cause) {
      logger.error(`Wikidata request failed (network or timeout): ${description}`, { cause })
      return err(new ExternalApiError(SERVICE_NAME, null, 'Network failure', cause))
    }

    if (!response.ok) {
      logger.error('Wikidata returned error status', { status: response.status })
      return err(new ExternalApiError(SERVICE_NAME, response.status, 'Unexpected response status'))
    }

    const body: unknown = await response.json()
    return ok(body)
  }

  return {
    query(sparql: string): Promise<Result<unknown, ExternalApiError>> {
      const url = `${SPARQL_ENDPOINT}?query=${encodeURIComponent(sparql)}&format=json`
      return fetchJson(url, `SPARQL query (${sparql.trim().slice(0, 60)}…)`)
    },

    searchEntities(search: string): Promise<Result<unknown, ExternalApiError>> {
      const params = new URLSearchParams({
        action: 'wbsearchentities',
        search,
        language: 'en',
        type: 'item',
        format: 'json',
        limit: '5',
        origin: '*',
      })
      return fetchJson(`${API_ENDPOINT}?${params.toString()}`, `entity search for "${search}"`)
    },
  }
}
