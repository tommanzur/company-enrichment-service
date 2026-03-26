/**
 * Live demo — runs the Company Enrichment Service against real APIs.
 *
 * Usage:
 *   npm run demo                             # defaults to stripe.com (domain)
 *   npm run demo -- --domain stripe.com
 *   npm run demo -- --name "Stripe"
 *
 * Logo.dev API key (optional — domain input works without it):
 *   LOGODEV_API_KEY=pk_your_key npm run demo
 */

import { createEnrichmentService } from './src/bootstrap.js'
import type { Logger } from './src/shared/logger.js'
import type { EnrichmentInput } from './src/domain/company.js'

// --- Logger that prints to stdout with timestamps ---

const logger: Logger = {
  info: (msg, ctx) => console.log(`\x1b[36m[info]\x1b[0m  ${msg}`, ctx ? JSON.stringify(ctx) : ''),
  warn: (msg, ctx) => console.log(`\x1b[33m[warn]\x1b[0m  ${msg}`, ctx ? JSON.stringify(ctx) : ''),
  error: (msg, ctx) => console.log(`\x1b[31m[error]\x1b[0m ${msg}`, ctx ? JSON.stringify(ctx) : ''),
}

// --- Parse CLI args ---

function parseInput(): EnrichmentInput {
  const args = process.argv.slice(2)
  const domainFlag = args.indexOf('--domain')
  const nameFlag = args.indexOf('--name')

  if (domainFlag !== -1 && args[domainFlag + 1]) {
    return { kind: 'domain', value: args[domainFlag + 1] as string }
  }
  if (nameFlag !== -1 && args[nameFlag + 1]) {
    return { kind: 'name', value: args[nameFlag + 1] as string }
  }

  // Default
  return { kind: 'domain', value: 'stripe.com' }
}

// --- Wire up providers ---

let service
try {
  service = createEnrichmentService(logger)
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}

// --- Run ---

const input = parseInput()

console.log(`\n\x1b[1mCompany Enrichment Demo\x1b[0m`)
console.log(`Input: ${input.kind} = "${input.value}"\n`)

const result = await service.enrich(input)

if (!result.ok) {
  console.error(`\n\x1b[31mFailed:\x1b[0m [${result.error.kind}] ${result.error.message}`)
  process.exit(1)
}

const profile = result.value

console.log(`\n\x1b[1mResult:\x1b[0m`)
console.log(`  name:        ${profile.name ?? '—'}`)
console.log(`  domain:      ${profile.domain ?? '—'}`)
console.log(`  description: ${profile.description ? profile.description.slice(0, 80) + '…' : '—'}`)
console.log(`  industry:    ${profile.industry ?? '—'}`)
console.log(`  foundedYear: ${profile.foundedYear ?? '—'}`)
console.log(`  location:    ${profile.location ?? '—'}`)
console.log(`  logoUrl:     ${profile.logoUrl ?? '—'}`)

console.log(`\n\x1b[1mSources:\x1b[0m`)
for (const p of profile.sourceMetadata.providers) {
  const status = p.success ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'
  const fields = p.contributedFields.length > 0 ? p.contributedFields.join(', ') : 'no data'
  console.log(`  ${status} ${p.providerName.padEnd(12)} ${fields}`)
}

console.log()
