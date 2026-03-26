import { z } from 'zod'

export const LogoDevResultSchema = z.object({
  name: z.string(),
  domain: z.string(),
  // logo_url may be absent or null for some entries
  logo_url: z.string().url().nullable().optional(),
})

export const LogoDevSearchResponseSchema = z.array(LogoDevResultSchema)

export type LogoDevResult = z.infer<typeof LogoDevResultSchema>
export type LogoDevSearchResponse = z.infer<typeof LogoDevSearchResponseSchema>
