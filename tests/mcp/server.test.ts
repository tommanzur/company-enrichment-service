import { describe, it, expect, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { buildMcpServer, startMcpServer } from '../../src/mcp/server.js'
import type { CompanyEnrichmentService } from '../../src/services/companyEnrichmentService.js'
import type { CompanyProfile } from '../../src/domain/company.js'
import { CompanyNotFoundError, ExternalApiError } from '../../src/domain/errors.js'
import { ok, err } from '../../src/shared/result.js'
import type { Logger } from '../../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

const stripeProfile: CompanyProfile = {
  name: 'Stripe',
  domain: 'stripe.com',
  description: 'Online payment processing for internet businesses.',
  logoUrl: 'https://img.logo.dev/stripe.com?token=pk_test',
  industry: 'Financial technology',
  foundedYear: 2010,
  location: 'United States',
  sourceMetadata: { providers: [] },
}

function makeService(
  result: Awaited<ReturnType<CompanyEnrichmentService['enrich']>>,
): CompanyEnrichmentService {
  return { enrich: vi.fn().mockResolvedValue(result) }
}

async function connectClient(service: CompanyEnrichmentService) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = buildMcpServer(service, noopLogger)
  await server.connect(serverTransport)
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  await client.connect(clientTransport)
  return client
}

function textOf(result: Awaited<ReturnType<Client['callTool']>>): string {
  const first = result.content[0]
  if (!first || first.type !== 'text') throw new Error('Expected text content')
  return first.text
}

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: vi.fn().mockImplementation(() => ({
    start: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    send: vi.fn().mockResolvedValue(undefined),
    onmessage: null,
    onerror: null,
    onclose: null,
  })),
}))

describe('startMcpServer', () => {
  it('connects to the stdio transport and resolves', async () => {
    const service = makeService(ok(stripeProfile))
    await expect(startMcpServer(service, noopLogger)).resolves.toBeUndefined()
  })
})

describe('MCP enrich_company tool', () => {
  describe('happy path', () => {
    it('returns formatted text with all profile fields present', async () => {
      const client = await connectClient(makeService(ok(stripeProfile)))
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { domain: 'stripe.com' },
      })

      expect(result.isError).toBeUndefined()
      const text = textOf(result)
      expect(text).toContain('Company: Stripe')
      expect(text).toContain('Domain: stripe.com')
      expect(text).toContain('Industry: Financial technology')
      expect(text).toContain('Founded: 2010')
      expect(text).toContain('Location: United States')
      expect(text).toContain('Logo: https://img.logo.dev/stripe.com?token=pk_test')
    })

    it('accepts name as input', async () => {
      const client = await connectClient(makeService(ok(stripeProfile)))
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { name: 'Stripe' },
      })

      expect(result.isError).toBeUndefined()
      expect(textOf(result)).toContain('Stripe')
    })

    it('omits lines for null fields', async () => {
      const partialProfile: CompanyProfile = {
        ...stripeProfile,
        description: null,
        industry: null,
        foundedYear: null,
        location: null,
        logoUrl: null,
      }
      const client = await connectClient(makeService(ok(partialProfile)))
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { domain: 'stripe.com' },
      })

      const text = textOf(result)
      expect(text).toContain('Company: Stripe')
      expect(text).not.toContain('Description:')
      expect(text).not.toContain('Industry:')
      expect(text).not.toContain('Founded:')
      expect(text).not.toContain('Logo:')
    })
  })

  describe('error path', () => {
    it('returns isError: true when neither domain nor name is provided', async () => {
      const client = await connectClient(makeService(ok(stripeProfile)))
      const result = await client.callTool({ name: 'enrich_company', arguments: {} })

      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain('required')
    })

    it('returns isError: true when both domain and name are provided', async () => {
      const client = await connectClient(makeService(ok(stripeProfile)))
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { domain: 'stripe.com', name: 'Stripe' },
      })

      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain('not both')
    })

    it('returns isError: true for CompanyNotFoundError', async () => {
      const client = await connectClient(
        makeService(err(new CompanyNotFoundError('unknown.xyz'))),
      )
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { domain: 'unknown.xyz' },
      })

      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain('CompanyNotFoundError')
    })

    it('returns isError: true for ExternalApiError', async () => {
      const client = await connectClient(
        makeService(err(new ExternalApiError('wikidata', 503, 'Service unavailable'))),
      )
      const result = await client.callTool({
        name: 'enrich_company',
        arguments: { domain: 'stripe.com' },
      })

      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain('ExternalApiError')
    })
  })
})
