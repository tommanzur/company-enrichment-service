import type { Logger } from '../../shared/logger'
import { ok, err, type Result } from '../../shared/result'
import { ExternalApiError } from '../../domain/errors'

const SERVICE_NAME = 'logo.dev'
const DEFAULT_BASE_URL = 'https://api.logo.dev'
const DEFAULT_TIMEOUT_MS = 5_000

export type LogoDevClientConfig = {
  readonly apiKey: string
  readonly baseUrl?: string
  readonly timeoutMs?: number
}

export type LogoDevClient = {
  searchByName(name: string): Promise<Result<unknown, ExternalApiError>>
}

// Returns Result<unknown, ExternalApiError>.
// The client returns `unknown` — schema validation happens in the provider, not here.
export function createLogoDevClient(config: LogoDevClientConfig, logger: Logger): LogoDevClient {
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return {
    async searchByName(name: string): Promise<Result<unknown, ExternalApiError>> {
      const url = `${baseUrl}/search?q=${encodeURIComponent(name)}`

      logger.info('Searching Logo.dev by name', { name })

      let response: Response

      try {
        response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (cause) {
        logger.error('Logo.dev request failed (network or timeout)', { cause })
        return err(new ExternalApiError(SERVICE_NAME, null, 'Network failure', cause))
      }

      if (response.status === 401 || response.status === 403) {
        logger.error('Logo.dev authentication failed', { status: response.status })
        return err(new ExternalApiError(SERVICE_NAME, response.status, 'Authentication failed'))
      }

      if (!response.ok) {
        logger.error('Logo.dev returned error status', { status: response.status })
        return err(new ExternalApiError(SERVICE_NAME, response.status, 'Unexpected response status'))
      }

      const body: unknown = await response.json()
      return ok(body)
    },
  }
}
