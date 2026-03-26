import { z } from 'zod'

// Represents a single value in a SPARQL result binding
const SPARQLValueSchema = z.object({
  type: z.string(),
  value: z.string(),
})

// Shape of a single row from our company enrichment SPARQL query.
// All fields except `item` are optional — providers may not have data for every field.
export const WikidataBindingSchema = z.object({
  item: SPARQLValueSchema,
  itemLabel: SPARQLValueSchema.optional(),
  description: SPARQLValueSchema.optional(),
  industryLabel: SPARQLValueSchema.optional(),
  foundedDate: SPARQLValueSchema.optional(),
  countryLabel: SPARQLValueSchema.optional(),
  officialWebsite: SPARQLValueSchema.optional(),
})

export const WikidataSPARQLResponseSchema = z.object({
  results: z.object({
    bindings: z.array(WikidataBindingSchema),
  }),
})

export type WikidataBinding = z.infer<typeof WikidataBindingSchema>
export type WikidataSPARQLResponse = z.infer<typeof WikidataSPARQLResponseSchema>

// --- wbsearchentities API response ---

export const WikidataSearchResultSchema = z.object({
  id: z.string(),           // e.g. "Q1281761"
  label: z.string().optional(),
  description: z.string().optional(),
})

export const WikidataSearchResponseSchema = z.object({
  search: z.array(WikidataSearchResultSchema),
})

export type WikidataSearchResult = z.infer<typeof WikidataSearchResultSchema>
export type WikidataSearchResponse = z.infer<typeof WikidataSearchResponseSchema>
