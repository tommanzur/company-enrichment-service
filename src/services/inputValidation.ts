import type { EnrichmentInput } from '../domain/company.js'

const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i
const NAME_MAX_LENGTH = 200

// Returns an error message string if input is invalid, null if valid.
export function validateInput(input: EnrichmentInput): string | null {
  if (input.kind === 'domain') {
    return DOMAIN_PATTERN.test(input.value) ? null : 'Expected format: hostname.tld'
  }
  if (input.value.trim().length === 0) return 'Company name cannot be empty'
  if (input.value.length > NAME_MAX_LENGTH) return `Company name exceeds ${NAME_MAX_LENGTH} characters`
  return null
}
