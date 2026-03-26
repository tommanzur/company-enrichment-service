import type {
  CompanyProfile,
  PartialCompanyProfile,
  SourceMetadata,
} from '../domain/company.js'
import { PROFILE_FIELDS } from '../domain/company.js'

// Fields that confirm a company was actually found in a knowledge base.
// domain and logoUrl are excluded: Logo.dev constructs them from the input
// without verifying the company exists, so they don't count as evidence of a match.
const SUBSTANTIVE_FIELDS: ReadonlyArray<keyof PartialCompanyProfile> = [
  'name', 'description', 'industry', 'foundedYear', 'location',
]

export function getContributedFields(
  profile: PartialCompanyProfile,
): ReadonlyArray<keyof PartialCompanyProfile> {
  return PROFILE_FIELDS.filter(field => profile[field] !== undefined)
}

// Merges partial profiles from multiple providers into a single profile.
// Provider order determines priority: the first provider with a value for each field wins.
export function mergeProfiles(profiles: readonly PartialCompanyProfile[]): PartialCompanyProfile {
  const name = profiles.map(p => p.name).find(v => v !== undefined)
  const domain = profiles.map(p => p.domain).find(v => v !== undefined)
  const description = profiles.map(p => p.description).find(v => v !== undefined)
  const logoUrl = profiles.map(p => p.logoUrl).find(v => v !== undefined)
  const industry = profiles.map(p => p.industry).find(v => v !== undefined)
  const foundedYear = profiles.map(p => p.foundedYear).find(v => v !== undefined)
  const location = profiles.map(p => p.location).find(v => v !== undefined)

  return {
    ...(name !== undefined && { name }),
    ...(domain !== undefined && { domain }),
    ...(description !== undefined && { description }),
    ...(logoUrl !== undefined && { logoUrl }),
    ...(industry !== undefined && { industry }),
    ...(foundedYear !== undefined && { foundedYear }),
    ...(location !== undefined && { location }),
  }
}

// Returns true if the merged profile contains at least one substantive field —
// i.e. a field that requires an actual knowledge-base lookup to produce.
export function hasSubstantiveData(profile: PartialCompanyProfile): boolean {
  return SUBSTANTIVE_FIELDS.some(field => profile[field] !== undefined)
}

export function assembleProfile(
  partial: PartialCompanyProfile,
  sourceMetadata: SourceMetadata,
): CompanyProfile {
  return {
    name: partial.name ?? null,
    domain: partial.domain ?? null,
    description: partial.description ?? null,
    logoUrl: partial.logoUrl ?? null,
    industry: partial.industry ?? null,
    foundedYear: partial.foundedYear ?? null,
    location: partial.location ?? null,
    sourceMetadata,
  }
}
