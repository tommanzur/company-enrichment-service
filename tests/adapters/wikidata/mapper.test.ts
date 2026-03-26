import { describe, it, expect } from 'vitest'
import { mapWikidataBindingToProfile } from '../../../src/adapters/wikidata/mapper'
import type { WikidataBinding } from '../../../src/adapters/wikidata/schemas'

const val = (value: string) => ({ type: 'literal', value })
const uri = (value: string) => ({ type: 'uri', value })

const fullBinding: WikidataBinding = {
  item: uri('http://www.wikidata.org/entity/Q1281761'),
  itemLabel: val('Stripe'),
  description: val('Online payment processing for internet businesses'),
  industryLabel: val('financial technology'),
  foundedDate: val('2010-01-01T00:00:00Z'),
  countryLabel: val('United States of America'),
  officialWebsite: uri('https://stripe.com'),
}

describe('mapWikidataBindingToProfile', () => {
  it('maps all fields from a fully populated binding', () => {
    const profile = mapWikidataBindingToProfile(fullBinding)

    expect(profile.name).toBe('Stripe')
    expect(profile.description).toBe('Online payment processing for internet businesses')
    expect(profile.industry).toBe('financial technology')
    expect(profile.foundedYear).toBe(2010)
    expect(profile.location).toBe('United States of America')
    expect(profile.domain).toBe('stripe.com')
  })

  it('extracts year from ISO date string', () => {
    const binding: WikidataBinding = {
      ...fullBinding,
      foundedDate: val('1998-09-04T00:00:00Z'),
    }
    expect(mapWikidataBindingToProfile(binding).foundedYear).toBe(1998)
  })

  it('strips www. prefix from official website', () => {
    const binding: WikidataBinding = {
      ...fullBinding,
      officialWebsite: uri('https://www.stripe.com'),
    }
    expect(mapWikidataBindingToProfile(binding).domain).toBe('stripe.com')
  })

  it('returns undefined foundedYear for an unparseable date', () => {
    const binding: WikidataBinding = {
      ...fullBinding,
      foundedDate: val('not-a-date'),
    }
    expect(mapWikidataBindingToProfile(binding).foundedYear).toBeUndefined()
  })

  it('returns a profile with only defined fields when binding has no optional values', () => {
    const sparseBinding: WikidataBinding = {
      item: uri('http://www.wikidata.org/entity/Q999'),
    }
    const profile = mapWikidataBindingToProfile(sparseBinding)

    expect(Object.keys(profile)).toHaveLength(0)
    expect(profile.name).toBeUndefined()
    expect(profile.domain).toBeUndefined()
  })

  it('handles official website without a trailing path', () => {
    const binding: WikidataBinding = {
      ...fullBinding,
      officialWebsite: uri('http://example.com'),
    }
    expect(mapWikidataBindingToProfile(binding).domain).toBe('example.com')
  })

  it('returns undefined domain for a malformed website URL', () => {
    const binding: WikidataBinding = {
      ...fullBinding,
      officialWebsite: val('not-a-url'),
    }
    expect(mapWikidataBindingToProfile(binding).domain).toBeUndefined()
  })
})
