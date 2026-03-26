import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import type { CompanyEnrichmentService } from '../services/companyEnrichmentService.js'
import type { Logger } from '../shared/logger.js'

export function buildMcpServer(service: CompanyEnrichmentService, logger: Logger): McpServer {
  const server = new McpServer({ name: 'company-enrichment', version: '1.0.0' })

  server.tool(
    'enrich_company',
    'Enrich company data (name, domain, description, industry, logo) from a domain or company name.',
    {
      domain: z.string().optional().describe('Company domain, e.g. "stripe.com"'),
      name: z.string().optional().describe('Company name, e.g. "Stripe"'),
    },
    async ({ domain, name }) => {
      if (!domain && !name) {
        return {
          content: [{ type: 'text', text: 'Error: either domain or name is required' }],
          isError: true,
        }
      }
      if (domain && name) {
        return {
          content: [{ type: 'text', text: 'Error: provide either domain or name, not both' }],
          isError: true,
        }
      }

      const input = domain
        ? { kind: 'domain' as const, value: domain }
        : { kind: 'name' as const, value: name! }

      logger.info('MCP enrich_company called', { input })

      const result = await service.enrich(input)

      if (!result.ok) {
        return {
          content: [
            { type: 'text', text: `Error [${result.error.kind}]: ${result.error.message}` },
          ],
          isError: true,
        }
      }

      const p = result.value
      const lines: string[] = [
        `Company: ${p.name ?? 'Unknown'}`,
        `Domain: ${p.domain ?? '—'}`,
      ]
      if (p.description) lines.push(`Description: ${p.description}`)
      if (p.industry) lines.push(`Industry: ${p.industry}`)
      if (p.foundedYear) lines.push(`Founded: ${p.foundedYear}`)
      if (p.location) lines.push(`Location: ${p.location}`)
      if (p.logoUrl) lines.push(`Logo: ${p.logoUrl}`)

      return { content: [{ type: 'text', text: lines.join('\n') }] }
    },
  )

  return server
}

export async function startMcpServer(
  service: CompanyEnrichmentService,
  logger: Logger,
): Promise<void> {
  const server = buildMcpServer(service, logger)
  const transport = new StdioServerTransport()
  await server.connect(transport)
  logger.info('MCP server connected via stdio')
}
