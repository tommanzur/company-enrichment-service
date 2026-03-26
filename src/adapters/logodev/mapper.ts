import type { PartialCompanyProfile } from '../../domain/company'
import type { LogoDevResult } from './schemas'

// Pure function — maps a Logo.dev search result to a partial company profile.
// Falls back to constructing the logo URL from the domain when logo_url is absent,
// since img.logo.dev serves logos by domain without requiring a search API call.
export function mapLogoDevResultToProfile(result: LogoDevResult, cdnToken: string): PartialCompanyProfile {
  const logoUrl = result.logo_url ?? `https://img.logo.dev/${result.domain}?token=${cdnToken}`

  return {
    name: result.name,
    domain: result.domain,
    logoUrl,
  }
}
