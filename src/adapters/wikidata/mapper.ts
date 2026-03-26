import type { PartialCompanyProfile } from '../../domain/company'
import type { WikidataBinding } from './schemas'

// Parses the year from a Wikidata date literal (e.g. "2010-01-01T00:00:00Z")
function extractYear(dateValue: string): number | undefined {
  const year = parseInt(dateValue.slice(0, 4), 10)
  return isNaN(year) ? undefined : year
}

// Extracts a clean domain from an official website URL, stripping the www. prefix
function extractDomain(websiteUrl: string): string | undefined {
  try {
    const { hostname } = new URL(websiteUrl)
    return hostname.replace(/^www\./, '')
  } catch {
    return undefined
  }
}

// Pure function — no side effects, no dependencies.
// Translates a Wikidata SPARQL result binding into a partial domain profile.
// Only fields with actual values are included (absent keys, not undefined).
export function mapWikidataBindingToProfile(binding: WikidataBinding): PartialCompanyProfile {
  const rawName = binding.itemLabel?.value
  // SERVICE wikibase:label falls back to the QID (e.g. "Q364") when no label is found.
  // Treat QID-shaped values as absent rather than surfacing them as company names.
  const name = rawName !== undefined && /^Q\d+$/.test(rawName) ? undefined : rawName
  const description = binding.description?.value
  const industry = binding.industryLabel?.value
  const rawFoundedDate = binding.foundedDate?.value
  const foundedYear = rawFoundedDate !== undefined ? extractYear(rawFoundedDate) : undefined
  const location = binding.countryLabel?.value
  const rawWebsite = binding.officialWebsite?.value
  const domain = rawWebsite !== undefined ? extractDomain(rawWebsite) : undefined

  return {
    ...(name !== undefined && { name }),
    ...(description !== undefined && { description }),
    ...(industry !== undefined && { industry }),
    ...(foundedYear !== undefined && { foundedYear }),
    ...(location !== undefined && { location }),
    ...(domain !== undefined && { domain }),
  }
}
