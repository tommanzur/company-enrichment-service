import { createEnrichmentService } from '../bootstrap.js'
import { startMcpServer } from './server.js'
import type { Logger } from '../shared/logger.js'

// MCP uses stdio for JSON-RPC — log to stderr to avoid polluting stdout
const logger: Logger = {
  info: (msg, ctx) => process.stderr.write(`[info]  ${msg} ${ctx ? JSON.stringify(ctx) : ''}\n`),
  warn: (msg, ctx) => process.stderr.write(`[warn]  ${msg} ${ctx ? JSON.stringify(ctx) : ''}\n`),
  error: (msg, ctx) => process.stderr.write(`[error] ${msg} ${ctx ? JSON.stringify(ctx) : ''}\n`),
}

let service
try {
  service = createEnrichmentService(logger)
} catch (e) {
  process.stderr.write(`Failed to initialize service: ${(e as Error).message}\n`)
  process.exit(1)
}

await startMcpServer(service, logger)
