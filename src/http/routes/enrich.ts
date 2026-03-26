import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { CompanyEnrichmentService } from '../../services/companyEnrichmentService.js'
import type { Logger } from '../../shared/logger.js'

const QuerySchema = z
  .object({
    domain: z.string().optional(),
    name: z.string().optional(),
  })
  .refine((d) => d.domain !== undefined || d.name !== undefined, {
    message: 'Provide "domain" or "name" — at least one is required',
  })
  .refine((d) => !(d.domain !== undefined && d.name !== undefined), {
    message: 'Provide either "domain" or "name", not both',
  })

// JSON Schema definitions for OpenAPI / Swagger UI
const ErrorResponseSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
  },
  required: ['error', 'message'],
} as const

const ProviderContributionSchema = {
  type: 'object',
  properties: {
    providerName: { type: 'string' },
    success: { type: 'boolean' },
    contributedFields: { type: 'array', items: { type: 'string' } },
  },
} as const

const CompanyProfileSchema = {
  type: 'object',
  properties: {
    name:        { type: 'string', nullable: true },
    domain:      { type: 'string', nullable: true },
    description: { type: 'string', nullable: true },
    logoUrl:     { type: 'string', nullable: true },
    industry:    { type: 'string', nullable: true },
    foundedYear: { type: 'number', nullable: true },
    location:    { type: 'string', nullable: true },
    sourceMetadata: {
      type: 'object',
      properties: {
        providers: { type: 'array', items: ProviderContributionSchema },
      },
    },
  },
} as const

type EnrichRouteOptions = {
  service: CompanyEnrichmentService
  logger: Logger
}

export const enrichRoute: FastifyPluginAsync<EnrichRouteOptions> = async (app, opts) => {
  app.get(
    '/companies/enrich',
    {
      schema: {
        summary: 'Enrich company data',
        description:
          'Assembles a `CompanyProfile` from Wikidata and Logo.dev given a domain or company name. ' +
          'Providers run in parallel; partial data is returned when one fails (see `sourceMetadata`).',
        tags: ['companies'],
        querystring: {
          type: 'object',
          description: 'Provide exactly one of `domain` or `name` — supplying both or neither returns 400.',
          properties: {
            domain: {
              type: 'string',
              description: 'Company domain — e.g. `stripe.com`. Takes precedence if both params are provided (rejected).',
            },
            name: {
              type: 'string',
              description: 'Company name — e.g. `Stripe`.',
            },
          },
        },
        response: {
          200: { description: 'Company profile assembled successfully', ...CompanyProfileSchema },
          400: { description: 'Missing or invalid query parameters', ...ErrorResponseSchema },
          404: { description: 'Company not found across all providers', ...ErrorResponseSchema },
          502: { description: 'Upstream provider failure (Wikidata or Logo.dev)', ...ErrorResponseSchema },
        },
      },
    },
    async (request, reply) => {
      const parsed = QuerySchema.safeParse(request.query)
      if (!parsed.success) {
        return reply.status(400).send({
          error: 'InvalidInputError',
          message: parsed.error.errors[0]?.message ?? 'Invalid query parameters',
        })
      }

      const { domain, name } = parsed.data
      const input = domain
        ? { kind: 'domain' as const, value: domain }
        : { kind: 'name' as const, value: name! }

      opts.logger.info('HTTP enrich request', { input })

      const result = await opts.service.enrich(input)

      if (result.ok) {
        return reply.status(200).send(result.value)
      }

      const { kind, message } = result.error

      switch (kind) {
        case 'InvalidInputError':
          return reply.status(400).send({ error: kind, message })
        case 'CompanyNotFoundError':
          return reply.status(404).send({ error: kind, message })
        case 'ExternalApiError':
        case 'ValidationError':
          return reply.status(502).send({ error: kind, message })
      }
    },
  )
}
