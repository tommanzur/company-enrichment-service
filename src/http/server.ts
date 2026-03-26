import Fastify from 'fastify'
import type { FastifyInstance } from 'fastify'
import fastifySwagger from '@fastify/swagger'
import fastifySwaggerUi from '@fastify/swagger-ui'
import fastifyRateLimit from '@fastify/rate-limit'
import type { CompanyEnrichmentService } from '../services/companyEnrichmentService.js'
import type { Logger } from '../shared/logger.js'
import { enrichRoute } from './routes/enrich.js'

export function buildServer(
  service: CompanyEnrichmentService,
  logger: Logger,
): FastifyInstance {
  const app = Fastify({ logger: false })

  app.register(fastifyRateLimit, {
    max: 60,
    timeWindow: '1 minute',
    errorResponseBuilder: () => ({
      statusCode: 429,
      error: 'TooManyRequests',
      message: 'Rate limit exceeded. Maximum 60 requests per minute.',
    }),
  })

  app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'Company Enrichment Service',
        description:
          'Assembles a structured company profile from multiple external providers ' +
          '(Wikidata, Logo.dev) given a domain or company name. ' +
          'Providers run in parallel; partial results are returned when one fails.',
        version: '1.0.0',
      },
      tags: [{ name: 'companies', description: 'Company enrichment operations' }],
    },
  })

  app.register(fastifySwaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'full' },
  })

  app.register(enrichRoute, { service, logger })

  return app
}
