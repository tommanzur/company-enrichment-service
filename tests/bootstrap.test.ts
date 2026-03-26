import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createEnrichmentService } from '../src/bootstrap.js'
import type { Logger } from '../src/shared/logger.js'

const noopLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

describe('createEnrichmentService', () => {
  let savedApiKey: string | undefined
  let savedCdnToken: string | undefined

  beforeEach(() => {
    savedApiKey = process.env['LOGODEV_API_KEY']
    savedCdnToken = process.env['LOGODEV_CDN_TOKEN']
    process.env['LOGODEV_API_KEY'] = 'sk_test'
    process.env['LOGODEV_CDN_TOKEN'] = 'pk_test'
  })

  afterEach(() => {
    if (savedApiKey === undefined) delete process.env['LOGODEV_API_KEY']
    else process.env['LOGODEV_API_KEY'] = savedApiKey

    if (savedCdnToken === undefined) delete process.env['LOGODEV_CDN_TOKEN']
    else process.env['LOGODEV_CDN_TOKEN'] = savedCdnToken
  })

  it('returns a service with an enrich function when both Logo.dev env vars are present', () => {
    const service = createEnrichmentService(noopLogger)
    expect(typeof service.enrich).toBe('function')
  })

  it('still returns a service when LOGODEV_API_KEY is missing (Logo.dev disabled)', () => {
    delete process.env['LOGODEV_API_KEY']
    expect(() => createEnrichmentService(noopLogger)).not.toThrow()
    const service = createEnrichmentService(noopLogger)
    expect(typeof service.enrich).toBe('function')
  })

  it('still returns a service when LOGODEV_CDN_TOKEN is missing (Logo.dev disabled)', () => {
    delete process.env['LOGODEV_CDN_TOKEN']
    expect(() => createEnrichmentService(noopLogger)).not.toThrow()
  })

  it('logs a warning when Logo.dev env vars are absent', () => {
    delete process.env['LOGODEV_API_KEY']
    const warnSpy = vi.fn()
    const logger: Logger = { ...noopLogger, warn: warnSpy }
    createEnrichmentService(logger)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Logo.dev'))
  })
})
