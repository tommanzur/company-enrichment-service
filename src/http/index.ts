import { createEnrichmentService } from '../bootstrap.js'
import { buildServer } from './server.js'
import type { Logger } from '../shared/logger.js'

const logger: Logger = {
  info: (msg, ctx) => console.log(`[info]  ${msg}`, ctx ? JSON.stringify(ctx) : ''),
  warn: (msg, ctx) => console.log(`[warn]  ${msg}`, ctx ? JSON.stringify(ctx) : ''),
  error: (msg, ctx) => console.error(`[error] ${msg}`, ctx ? JSON.stringify(ctx) : ''),
}

const port = Number(process.env['PORT'] ?? 3000)

let service
try {
  service = createEnrichmentService(logger)
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}

const app = buildServer(service, logger)

try {
  await app.listen({ port, host: '0.0.0.0' })
  logger.info(`Server listening on http://localhost:${port}`)
} catch (e) {
  logger.error('Failed to start server', { error: String(e) })
  process.exit(1)
}
