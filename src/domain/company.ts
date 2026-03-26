// Input to the enrichment service — either a known domain or a company name
export type EnrichmentInput =
  | { readonly kind: 'domain'; readonly value: string }
  | { readonly kind: 'name'; readonly value: string }

// What each provider returns — a best-effort partial profile.
// Keys are absent (not undefined) when a provider has no data for that field.
export type PartialCompanyProfile = {
  readonly name?: string
  readonly domain?: string
  readonly description?: string
  readonly logoUrl?: string
  readonly industry?: string
  readonly foundedYear?: number
  readonly location?: string
}

export const PROFILE_FIELDS: ReadonlyArray<keyof PartialCompanyProfile> = [
  'name',
  'domain',
  'description',
  'logoUrl',
  'industry',
  'foundedYear',
  'location',
]

export type ProviderContribution = {
  readonly providerName: string
  readonly success: boolean
  readonly contributedFields: ReadonlyArray<keyof PartialCompanyProfile>
}

export type SourceMetadata = {
  readonly providers: ReadonlyArray<ProviderContribution>
}

// The fully assembled internal model — all fields present, null when unavailable.
// The rest of the application always works with this type, never with PartialCompanyProfile.
export type CompanyProfile = {
  readonly name: string | null
  readonly domain: string | null
  readonly description: string | null
  readonly logoUrl: string | null
  readonly industry: string | null
  readonly foundedYear: number | null
  readonly location: string | null
  readonly sourceMetadata: SourceMetadata
}
