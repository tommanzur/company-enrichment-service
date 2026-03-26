import { describe, it, expect } from 'vitest'
import { mapLogoDevResultToProfile } from '../../../src/adapters/logodev/mapper'
import type { LogoDevResult } from '../../../src/adapters/logodev/schemas'

const CDN_TOKEN = 'pk_test_key'

const fullResult: LogoDevResult = {
  name: 'Stripe, Inc.',
  domain: 'stripe.com',
  logo_url: 'https://img.logo.dev/stripe.com?token=pk_real_token',
}

describe('mapLogoDevResultToProfile', () => {
  it('maps name, domain, and logo_url from a full result', () => {
    const profile = mapLogoDevResultToProfile(fullResult, CDN_TOKEN)

    expect(profile.name).toBe('Stripe, Inc.')
    expect(profile.domain).toBe('stripe.com')
    expect(profile.logoUrl).toBe('https://img.logo.dev/stripe.com?token=pk_real_token')
  })

  it('uses logo_url when present rather than constructing one', () => {
    const profile = mapLogoDevResultToProfile(fullResult, CDN_TOKEN)
    expect(profile.logoUrl).toBe(fullResult.logo_url)
  })

  it('falls back to a constructed logo URL when logo_url is null', () => {
    const result: LogoDevResult = { ...fullResult, logo_url: null }
    const profile = mapLogoDevResultToProfile(result, CDN_TOKEN)
    expect(profile.logoUrl).toBe(`https://img.logo.dev/stripe.com?token=${CDN_TOKEN}`)
  })

  it('falls back to a constructed logo URL when logo_url is absent', () => {
    const result: LogoDevResult = { name: 'Stripe, Inc.', domain: 'stripe.com' }
    const profile = mapLogoDevResultToProfile(result, CDN_TOKEN)
    expect(profile.logoUrl).toBe(`https://img.logo.dev/stripe.com?token=${CDN_TOKEN}`)
  })

  it('includes the API key in the fallback logo URL', () => {
    const result: LogoDevResult = { ...fullResult, logo_url: null }
    const profile = mapLogoDevResultToProfile(result, 'pk_custom')
    expect(profile.logoUrl).toContain('pk_custom')
  })
})
