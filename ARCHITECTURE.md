# Architecture

This document describes the full structure of the Company Enrichment Service: what every layer does, how data moves through the system, and how each external integration works.

---

## What This System Does

Given a company domain (`"stripe.com"`) or a company name (`"Stripe"`), the service assembles a structured `CompanyProfile` by calling multiple external data providers in parallel, merging the results, and returning a single consistent internal model regardless of which providers succeeded or failed.

The same core service is exposed over three surfaces: an HTTP API, an MCP tool (callable by Claude), and a CLI demo.

---

## Directory Structure

```
typexample/
├── src/
│   ├── shared/
│   │   ├── result.ts                   Result<T,E> type and helpers
│   │   └── logger.ts                   Logger interface
│   ├── domain/
│   │   ├── company.ts                  Core domain types
│   │   └── errors.ts                   Error hierarchy
│   ├── adapters/
│   │   ├── provider.ts                 Shared provider port interface
│   │   ├── wikidata/
│   │   │   ├── schemas.ts              Zod schemas for SPARQL and search responses
│   │   │   ├── mapper.ts               Pure fn: WikidataBinding → PartialCompanyProfile
│   │   │   ├── client.ts               HTTP client (SPARQL + wbsearchentities)
│   │   │   └── provider.ts             CompanyEnrichmentProvider implementation
│   │   └── logodev/
│   │       ├── schemas.ts              Zod schema for search API response
│   │       ├── mapper.ts               Pure fn: LogoDevResult → PartialCompanyProfile
│   │       ├── client.ts               HTTP client (search API)
│   │       └── provider.ts             CompanyEnrichmentProvider implementation
│   ├── services/
│   │   ├── companyEnrichmentService.ts Orchestration — fan-out, collect, decide
│   │   ├── inputValidation.ts          Pure fn: validates EnrichmentInput, returns error string or null
│   │   └── profileMerge.ts             Pure fns: mergeProfiles, hasSubstantiveData, assembleProfile
│   ├── bootstrap.ts                    Composition root — wires providers into service
│   ├── http/
│   │   ├── server.ts                   Fastify instance + plugin registration
│   │   ├── routes/
│   │   │   └── enrich.ts               GET /companies/enrich handler
│   │   └── index.ts                    HTTP entry point (reads PORT, starts server)
│   └── mcp/
│       ├── server.ts                   McpServer exposing enrich_company tool
│       └── index.ts                    MCP entry point (stdio transport)
├── tests/
│   ├── adapters/
│   │   ├── wikidata/
│   │   │   ├── client.test.ts            HTTP client (query + searchEntities, timeout/abort)
│   │   │   ├── mapper.test.ts            Pure mapping from Wikidata bindings
│   │   │   └── provider.test.ts          Provider strategy (domain + name paths)
│   │   └── logodev/
│   │       ├── client.test.ts            HTTP client (searchByName, auth errors, timeout)
│   │       ├── mapper.test.ts            Pure mapping from Logo.dev results
│   │       └── provider.test.ts          Provider strategy (domain shortcut + name search)
│   ├── bootstrap.test.ts                 Composition root, env var validation
│   ├── services/
│   │   └── companyEnrichmentService.test.ts  Orchestration, merge, error classification
│   ├── http/
│   │   ├── server.test.ts                Rate limit enforcement (429 shape)
│   │   └── routes/
│   │       └── enrich.test.ts            HTTP status mapping, request routing, error shapes
│   ├── mcp/
│   │   └── server.test.ts                MCP tool happy path, error path, null field omission
│   └── shared/
│       └── result.test.ts                ok/err/isOk/isErr helpers
├── demo.ts                             CLI script for live demo
├── .env                                Local secrets (gitignored)
├── .env.example                        Template for env setup
├── package.json
├── tsconfig.json
└── vitest.config.ts                    Coverage config (v8, excludes index.ts + interface-only files)
```

---

## Layers

The codebase is organized into four explicit layers. Each layer depends only on layers below it. No layer imports from a layer above it.

```
┌──────────────────────────────────────────────────────────────┐
│                       entry points                           │
│                                                              │
│   src/http/          src/mcp/           demo.ts              │
│   Fastify server     MCP stdio tool     CLI script           │
│                                                              │
│   All three use bootstrap.ts to create the service           │
├──────────────────────────────────────────────────────────────┤
│                       services/                              │
│            companyEnrichmentService.ts                       │
│                                                              │
│  Owns: input validation, parallel dispatch,                  │
│        profile merge, error classification                   │
│  Knows about: EnrichmentInput, CompanyProfile,               │
│               CompanyEnrichmentProvider (interface only)     │
├──────────────────────┬───────────────────────────────────────┤
│  adapters/wikidata/  │      adapters/logodev/                │
│                      │                                       │
│  Owns: SPARQL query  │  Owns: Logo.dev search API            │
│        building,     │        and domain→logo URL            │
│        entity search,│        construction                   │
│        response      │                                       │
│        validation,   │                                       │
│        DTO→domain    │                                       │
│        mapping       │                                       │
│                      │                                       │
│  Both implement: CompanyEnrichmentProvider                   │
├──────────────────────┴───────────────────────────────────────┤
│                        domain/                               │
│                                                              │
│  Owns: CompanyProfile, PartialCompanyProfile,                │
│        EnrichmentInput, error classes                        │
│  Has no external dependencies                                │
├──────────────────────────────────────────────────────────────┤
│                        shared/                               │
│                                                              │
│  Owns: Result<T,E>, Logger interface                         │
│  Has no external dependencies                                │
└──────────────────────────────────────────────────────────────┘
```

---

## File Reference

### `src/shared/result.ts`

The foundation of error handling across the system. Defines a discriminated union:

```ts
type Ok<T>  = { readonly ok: true;  readonly value: T }
type Err<E> = { readonly ok: false; readonly error: E }
type Result<T, E> = Ok<T> | Err<E>
```

Exports `ok()`, `err()`, `isOk()`, `isErr()`. No classes, no overhead. Every function that can fail returns a `Result` — nothing throws for expected error conditions.

---

### `src/shared/logger.ts`

A minimal interface:

```ts
interface Logger {
  info(message: string, context?: Record<string, unknown>): void
  warn(message: string, context?: Record<string, unknown>): void
  error(message: string, context?: Record<string, unknown>): void
}
```

No concrete implementation is provided. Every component receives a logger via injection. In `demo.ts` and `src/http/index.ts`, a colored console logger writes to stdout. In `src/mcp/index.ts`, the logger writes to stderr — stdout is the JSON-RPC channel and must not contain non-protocol bytes.

---

### `src/domain/company.ts`

All core domain types live here.

**`EnrichmentInput`** — a discriminated union that represents what the caller provides:
```ts
type EnrichmentInput =
  | { readonly kind: 'domain'; readonly value: string }
  | { readonly kind: 'name';   readonly value: string }
```

**`PartialCompanyProfile`** — what each provider returns. Every field is optional (absent, not undefined) because no single provider covers all fields:
```ts
type PartialCompanyProfile = {
  readonly name?:        string
  readonly domain?:      string
  readonly description?: string
  readonly logoUrl?:     string
  readonly industry?:    string
  readonly foundedYear?: number
  readonly location?:    string
}
```

**`CompanyProfile`** — the fully assembled output. All fields are present as `T | null`. The caller always gets a consistent shape:
```ts
type CompanyProfile = {
  readonly name:           string | null
  readonly domain:         string | null
  // ... all fields ...
  readonly sourceMetadata: SourceMetadata
}
```

**`SourceMetadata`** — records which providers ran, whether they succeeded, and which fields they contributed. Useful for observability, debugging, and alerting:
```ts
type SourceMetadata = {
  readonly providers: ReadonlyArray<{
    providerName: string
    success: boolean
    contributedFields: ReadonlyArray<keyof PartialCompanyProfile>
  }>
}
```

**`PROFILE_FIELDS`** — a const array of all `PartialCompanyProfile` keys, exported so the service can iterate over them without hardcoding field names in multiple places.

---

### `src/domain/errors.ts`

A two-level error hierarchy built on a common `AppError` base class.

**Domain errors** — expected business outcomes, handled as normal flow:
- `CompanyNotFoundError` — no provider found the company
- `InvalidInputError` — malformed domain or empty name

**Infrastructure errors** — unexpected failures, should be logged and surfaced:
- `ExternalApiError` — HTTP errors, network failures, timeouts
- `ValidationError` — provider returned a response that doesn't match the expected schema

Each error class carries a `readonly kind` literal string (e.g. `'CompanyNotFoundError'`). This allows type-safe discrimination via `switch (error.kind)` without relying on `instanceof`, which breaks across module boundaries and serialization.

Union types exported for use as `Result` error parameters:
```ts
type DomainError         = CompanyNotFoundError | InvalidInputError
type InfrastructureError = ExternalApiError | ValidationError
type EnrichmentError     = DomainError | InfrastructureError
```

---

### `src/adapters/provider.ts`

The port interface that every data provider must implement:

```ts
interface CompanyEnrichmentProvider {
  readonly name: string
  enrich(input: EnrichmentInput): Promise<Result<PartialCompanyProfile | null, InfrastructureError>>
}
```

`null` means "I searched but found nothing". An `Err` means "I couldn't complete the search due to an infrastructure failure". These are intentionally different outcomes.

The service layer depends only on this interface. Concrete providers (Wikidata, Logo.dev) are injected at construction time. Adding a new provider means implementing this interface — nothing else changes.

---

### `src/adapters/wikidata/`

**Integration target:** [Wikidata Query Service](https://query.wikidata.org/) (SPARQL) and [Wikidata Action API](https://www.wikidata.org/w/api.php) (entity search).

**Authentication:** None. A `User-Agent` header is required per Wikidata's usage policy.

#### `schemas.ts`

Two sets of Zod schemas corresponding to the two APIs used:

1. **`WikidataSPARQLResponseSchema`** — validates the standard SPARQL 1.1 JSON results format. Bindings are structured as `{ varName: { type, value } }`. All fields except `item` are optional since OPTIONAL clauses in SPARQL produce absent keys, not nulls.

2. **`WikidataSearchResponseSchema`** — validates the `wbsearchentities` response. Expects `{ search: [{ id, label?, description? }] }`.

Zod types are exported alongside schemas so downstream code can use `z.infer<typeof Schema>` rather than maintaining parallel type definitions.

#### `mapper.ts`

A pure function with no side effects or dependencies:

```ts
function mapWikidataBindingToProfile(binding: WikidataBinding): PartialCompanyProfile
```

Transformations:
- `foundedDate.value` (`"2010-01-01T00:00:00Z"`) → `foundedYear: 2010` via `parseInt(value.slice(0, 4))`
- `officialWebsite.value` (`"https://www.stripe.com"`) → `domain: "stripe.com"` via `new URL().hostname.replace(/^www\./, '')`
- `itemLabel.value` — filtered: values matching `/^Q\d+$/` are treated as absent. Wikidata's label service falls back to the entity QID when no English label is found; surfacing "Q364" as a company name would be incorrect.
- All fields use the `...(value !== undefined && { key: value })` spread pattern. This satisfies TypeScript's `exactOptionalPropertyTypes` setting, which distinguishes between a key set to `undefined` and a key that is absent.

#### `client.ts`

Wraps two HTTP endpoints, both returning `Result<unknown, ExternalApiError>`:

1. **`query(sparql)`** — `GET https://query.wikidata.org/sparql?query=...&format=json` with `Accept: application/sparql-results+json`.

2. **`searchEntities(search)`** — `GET https://www.wikidata.org/w/api.php?action=wbsearchentities&...` with `language=en&type=item&limit=5`.

Both use `AbortSignal.timeout(20_000)` (20 seconds). SPARQL queries with complex patterns can be slow; 20s reflects observed real-world latency on the public endpoint.

The client returns `unknown` intentionally — it is responsible for HTTP concerns only. Schema validation is the provider's responsibility.

#### `provider.ts`

Implements `CompanyEnrichmentProvider`. Two distinct internal strategies based on input type:

**Domain input (`kind: 'domain'`):**
1. Build a SPARQL query using `VALUES ?website { <https://domain> <https://www.domain> ... }` with 8 URI variants (http/https × www/no-www × trailing-slash/no-trailing-slash).
2. Call `client.query()`.
3. Validate response with `WikidataSPARQLResponseSchema`.
4. Map first binding with `mapWikidataBindingToProfile`.

**Name input (`kind: 'name'`):** Two-step process:
1. Call `client.searchEntities(name)` — fast text-index lookup via `wbsearchentities`.
2. Validate search response with `WikidataSearchResponseSchema`.
3. Find the entity ID: prefer exact label match (case-insensitive), fall back to first result.
4. Build a SPARQL query using `VALUES ?item { wd:Q1234567 }` with the known QID.
5. Call `client.query()`, validate, and map.

The reason for two steps: SPARQL label-based search (`rdfs:label` scan or `P31/P279*` traversal) takes 10–35 seconds on the public endpoint. `wbsearchentities` uses a text index and responds in under 1 second. The SPARQL query with a known QID is also instant because it's a point lookup.

---

### `src/adapters/logodev/`

**Integration target:** [Logo.dev](https://logo.dev) — brand data and logo CDN.

**Authentication:** Two separate credentials are used:
- `apiKey` (`sk_...`) — secret key, sent as `Authorization: Bearer` header in API calls. Never appears in responses.
- `cdnToken` (`pk_...`) — publishable key, embedded in `img.logo.dev` CDN URLs returned to clients. Safe to expose.

#### `schemas.ts`

Single schema for the search response:
```ts
z.array(z.object({
  name:     z.string(),
  domain:   z.string(),
  logo_url: z.string().url().nullable().optional(),
}))
```

`logo_url` is nullable and optional — the API sometimes omits it or returns null for entries without a brand asset.

#### `mapper.ts`

Pure function:
```ts
function mapLogoDevResultToProfile(result: LogoDevResult, cdnToken: string): PartialCompanyProfile
```

Returns `{ name, domain, logoUrl }`. If `logo_url` is absent or null, constructs the fallback: `https://img.logo.dev/{domain}?token={cdnToken}`. The parameter is `cdnToken` (not `apiKey`) to make explicit that only the publishable key is safe to use here.

#### `client.ts`

Wraps `GET https://api.logo.dev/search?q={name}`. Returns `Result<unknown, ExternalApiError>`. Handles 401/403 explicitly (auth failures) separately from generic non-200 responses.

#### `provider.ts`

`LogoDevProviderConfig` extends `LogoDevClientConfig` with a separate `cdnToken: string` field:
```ts
type LogoDevProviderConfig = LogoDevClientConfig & {
  readonly cdnToken: string  // pk_... — safe to embed in URLs returned to clients
}
```

Implements `CompanyEnrichmentProvider`. Two operating modes:

**Domain input:** No HTTP call. Returns immediately:
```ts
return ok({
  domain: input.value,
  logoUrl: `https://img.logo.dev/${input.value}?token=${config.cdnToken}`,
})
```
The CDN serves logos by domain without requiring a search query. This makes domain-based enrichment fully synchronous from Logo.dev's perspective — the only latency is from Wikidata.

**Name input:** Calls `client.searchByName(name)`, validates with Zod, maps the first result.

---

### `src/services/`

Three focused modules — the service file itself is pure orchestration; the two helper modules are independently testable pure functions.

#### `inputValidation.ts`

Exports `validateInput(input: EnrichmentInput): string | null`. Returns an error message string on failure, `null` on success. No side effects, no dependencies beyond the domain type.

Validation rules:
- `domain`: must match `/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i`
- `name`: non-empty after trim, max 200 characters

#### `profileMerge.ts`

Exports three pure functions:

**`mergeProfiles(profiles)`** — for each field in `PartialCompanyProfile`, takes the first non-undefined value across providers in order. Provider order is the merge priority.

**`hasSubstantiveData(profile)`** — returns `true` if the merged profile contains at least one field from `SUBSTANTIVE_FIELDS = [name, description, industry, foundedYear, location]`. This is the "found" criterion: `domain` and `logoUrl` are excluded because Logo.dev constructs them from the input without verifying the company exists in any knowledge base.

**`assembleProfile(partial, sourceMetadata)`** — maps `undefined` → `null` for every field and attaches `sourceMetadata`. Produces the final `CompanyProfile`.

#### `companyEnrichmentService.ts`

The application service. Owns orchestration only. Has no knowledge of Wikidata, Logo.dev, HTTP, or Zod.

**`enrich(input)`** flow:

```
1. validateInput(input)          → err(InvalidInputError) if invalid

2. Promise.allSettled(providers) → parallel fan-out, waits for all

3. Collect outcomes:
   ├── rejected Promise          → log error, skip (programming error in provider)
   ├── isErr(result)             → log warn, record failure, save firstInfraError
   ├── result.value === null     → record { success: true, contributedFields: [] }
   └── result.value !== null     → record success, push to partialProfiles

4. partialProfiles.length === 0:
   ├── all failed                → err(firstInfraError)
   └── some searched, found nothing → err(CompanyNotFoundError)

5. mergeProfiles(partialProfiles)

6. hasSubstantiveData(merged)   → err(CompanyNotFoundError) if only domain/logo present

7. assembleProfile(merged, sourceMetadata) → ok(CompanyProfile)
```

---

### `src/bootstrap.ts`

The composition root. The single place in the codebase that is allowed to know about both concrete provider implementations and the service factory.

```ts
export function createEnrichmentService(logger: Logger): CompanyEnrichmentService
```

Wikidata is always included. Logo.dev is optional: if `LOGODEV_API_KEY` or `LOGODEV_CDN_TOKEN` are absent, the function logs a warning and starts with Wikidata only — it does not throw. This allows the service to run in environments where only Wikidata is available (e.g. CI, restricted networks, or when the Logo.dev subscription is inactive).

All three entry points (`demo.ts`, `src/http/index.ts`, `src/mcp/index.ts`) call this function. Each supplies its own logger — the HTTP entry point logs to stdout, the MCP entry point logs to stderr.

---

### `src/http/server.ts` and `src/http/routes/enrich.ts`

A Fastify v5 server exposing a single endpoint, with OpenAPI documentation served at `/docs`.

```
GET /companies/enrich?domain=stripe.com
GET /companies/enrich?name=Stripe
```

**Rate limiting** — `@fastify/rate-limit` enforces 60 requests per minute per IP. Requests over the limit receive a consistent `429` response:
```json
{ "statusCode": 429, "error": "TooManyRequests", "message": "Rate limit exceeded. Maximum 60 requests per minute." }
```

**Query param validation** (Zod, before the service is called):
- At least one of `domain` or `name` must be present.
- Returns 400 immediately if neither is present — no service call.

**Result → HTTP status mapping:**

| Result | Status | Body |
|---|---|---|
| `ok(profile)` | 200 | `CompanyProfile` as JSON |
| `err(InvalidInputError)` | 400 | `{ error, message }` |
| `err(CompanyNotFoundError)` | 404 | `{ error, message }` |
| `err(ExternalApiError)` | 502 | `{ error, message }` |
| `err(ValidationError)` | 502 | `{ error, message }` |

Error bodies always have shape `{ error: string, message: string }`. Clients can always switch on `error` without guarding against different body shapes.

The `buildServer(service, logger)` factory returns a `FastifyInstance`. The logger is injected (Fastify's internal logger is disabled) so log output is consistent with the rest of the system.

**OpenAPI / Swagger UI** — `@fastify/swagger` generates an OpenAPI 3.0 spec from the route schema; `@fastify/swagger-ui` serves it at `GET /docs`. The route schema defines query param descriptions and all four response shapes (200 / 400 / 404 / 502), making the contract explorable without reading the source.

---

### `src/mcp/server.ts` and `src/mcp/index.ts`

An MCP server exposing one tool: `enrich_company`.

**Tool definition:**
```ts
server.tool(
  'enrich_company',
  'Enrich company data (name, domain, description, industry, logo) from a domain or company name.',
  {
    domain: z.string().optional().describe('Company domain, e.g. "stripe.com"'),
    name:   z.string().optional().describe('Company name, e.g. "Stripe"'),
  },
  async ({ domain, name }) => { ... }
)
```

**Response format:** The tool returns a human-readable text summary of the `CompanyProfile` (not raw JSON), since MCP tool results are consumed by language models:

```
Company: Stripe
Domain: stripe.com
Description: Irish-American payment processing company
Industry: financial services
Founded: 2010
Location: Ireland
Logo: https://img.logo.dev/stripe.com?token=...
```

On error, the tool returns `{ content: [{ type: 'text', text: '...' }], isError: true }`.

The MCP entry point uses `StdioServerTransport` — Claude Desktop launches the server as a subprocess and communicates over stdin/stdout. All logging goes to stderr so stdout remains a clean JSON-RPC channel.

---

## Data Flows

### Domain input: `{ kind: 'domain', value: 'stripe.com' }`

```
service.enrich({ kind: 'domain', value: 'stripe.com' })
│
├── validate domain format ✓
│
├── [parallel]
│   ├── wikidataProvider.enrich({ kind: 'domain', value: 'stripe.com' })
│   │   └── buildDomainQuery('stripe.com')
│   │       └── SPARQL: VALUES ?website { <https://stripe.com> <https://stripe.com/> ... }
│   │           └── GET query.wikidata.org/sparql?query=...
│   │               └── ok({ results: { bindings: [{ item, itemLabel, description, ... }] } })
│   │                   └── WikidataSPARQLResponseSchema.safeParse() ✓
│   │                       └── mapWikidataBindingToProfile(binding)
│   │                           └── ok({ name, description, industry, foundedYear, location })
│   │
│   └── logoDevProvider.enrich({ kind: 'domain', value: 'stripe.com' })
│       └── [no HTTP call — domain input shortcut]
│           └── ok({ domain: 'stripe.com', logoUrl: 'https://img.logo.dev/stripe.com?token=...' })
│
├── mergeProfiles([wikidataPartial, logoDevPartial])
│   └── name:        wikidata wins  → 'Stripe'
│       domain:      logodev wins   → 'stripe.com'
│       description: wikidata wins  → 'Irish-American payment...'
│       logoUrl:     logodev wins   → 'https://img.logo.dev/...'
│       industry:    wikidata wins  → 'financial services'
│       foundedYear: wikidata wins  → 2010
│       location:    wikidata wins  → 'Ireland'
│
└── ok(CompanyProfile { ..., sourceMetadata: {
      providers: [
        { providerName: 'wikidata', success: true, contributedFields: [name, description, industry, foundedYear, location] },
        { providerName: 'logo.dev', success: true, contributedFields: [domain, logoUrl] }
      ]
    }})
```

### Name input: `{ kind: 'name', value: 'Stripe' }`

```
service.enrich({ kind: 'name', value: 'Stripe' })
│
├── validate name (non-empty, ≤200 chars) ✓
│
├── [parallel]
│   ├── wikidataProvider.enrich({ kind: 'name', value: 'Stripe' })
│   │   │
│   │   ├── Step 1: client.searchEntities('Stripe')
│   │   │   └── GET wikidata.org/w/api.php?action=wbsearchentities&search=Stripe&...
│   │   │       └── ok({ search: [{ id: 'Q1281761', label: 'Stripe', description: '...' }] })
│   │   │           └── WikidataSearchResponseSchema.safeParse() ✓
│   │   │               └── match = first result with label 'Stripe' → Q1281761
│   │   │
│   │   └── Step 2: client.query(buildEntityQuery('Q1281761'))
│   │       └── SPARQL: VALUES ?item { wd:Q1281761 }
│   │           └── GET query.wikidata.org/sparql?query=...
│   │               └── ok({ results: { bindings: [{ item, itemLabel, description, ... }] } })
│   │                   └── WikidataSPARQLResponseSchema.safeParse() ✓
│   │                       └── mapWikidataBindingToProfile(binding)
│   │                           └── ok({ name, domain, description, industry, foundedYear, location })
│   │
│   └── logoDevProvider.enrich({ kind: 'name', value: 'Stripe' })
│       └── client.searchByName('Stripe')
│           └── GET api.logo.dev/search?q=Stripe
│               └── ok([{ name: 'Stripe, Inc.', domain: 'stripe.com', logo_url: '...' }])
│                   └── LogoDevSearchResponseSchema.safeParse() ✓
│                       └── mapLogoDevResultToProfile(firstResult, apiKey)
│                           └── ok({ name: 'Stripe, Inc.', domain: 'stripe.com', logoUrl: '...' })
│
├── mergeProfiles([wikidataPartial, logoDevPartial])
│   └── name:        wikidata → 'Stripe'  (Logo.dev had 'Stripe, Inc.' but wikidata is first)
│       domain:      wikidata → 'stripe.com'
│       description: wikidata (Logo.dev has none)
│       logoUrl:     logodev  (Wikidata has none)
│       ...
│
└── ok(CompanyProfile { ... })
```

### Partial failure: one provider fails

```
service.enrich({ kind: 'domain', value: 'stripe.com' })
│
├── [parallel]
│   ├── wikidataProvider.enrich(...)
│   │   └── ExternalApiError (network timeout)
│   │       └── isErr → contributions.push({ success: false, contributedFields: [] })
│   │                    firstInfraError = ExternalApiError
│   │
│   └── logoDevProvider.enrich(...)
│       └── ok({ domain, logoUrl })
│           └── contributions.push({ success: true, contributedFields: [domain, logoUrl] })
│               partialProfiles = [{ domain, logoUrl }]
│
├── partialProfiles.length === 1 (not 0) → proceed with merge
│
└── ok(CompanyProfile {
      name: null, description: null, industry: null, foundedYear: null, location: null,
      domain: 'stripe.com', logoUrl: '...',
      sourceMetadata: {
        providers: [
          { providerName: 'wikidata', success: false, contributedFields: [] },
          { providerName: 'logo.dev', success: true,  contributedFields: [domain, logoUrl] }
        ]
      }
    })
```

The caller receives `ok(profile)` with partial data and can inspect `sourceMetadata` to understand what failed.

---

## External APIs

### Wikidata SPARQL Query Service

- **Endpoint:** `https://query.wikidata.org/sparql`
- **Method:** `GET` with `?query=<url-encoded-sparql>&format=json`
- **Auth:** None. `User-Agent` header required.
- **Response format:** SPARQL 1.1 JSON Results (`application/sparql-results+json`)
- **Rate limits:** No hard rate limit, but the public endpoint is shared. Heavy queries may be throttled.
- **Timeout used:** 20 seconds (SPARQL with `VALUES` resolves in <2s; complex `FILTER` scans can take 30–60s and are avoided).

**Wikidata properties used:**

| Property | Code  | Meaning |
|---|---|---|
| Instance of | P31   | Entity classification |
| Industry    | P452  | Industry sector |
| Inception   | P571  | Founding date |
| Country     | P17   | Country of origin |
| Website     | P856  | Official website |

### Wikidata Action API (Entity Search)

- **Endpoint:** `https://www.wikidata.org/w/api.php`
- **Method:** `GET` with `action=wbsearchentities&search=...&language=en&type=item&format=json`
- **Auth:** None.
- **Response time:** ~200–500ms (text index, not a full scan).
- **Used for:** Name-based search — finding the QID for a given company name before doing a targeted SPARQL query.

### Logo.dev Search API

- **Endpoint:** `https://api.logo.dev/search?q={name}`
- **Method:** `GET`
- **Auth:** `Authorization: Bearer {apiKey}`
- **Response:** Array of `{ name, domain, logo_url }` objects, ordered by relevance.
- **Used for:** Name-based enrichment — finding the domain and logo URL for a company name.

### Logo.dev CDN

- **Endpoint:** `https://img.logo.dev/{domain}?token={cdnToken}`
- **Method:** `GET` (image, not API)
- **Auth:** API key as query param.
- **Used for:** Domain-based enrichment — logo URL is constructed directly, no API call needed.

---

## Configuration

The service has no global configuration. All dependencies are injected at construction time.

| Parameter | Where injected | Type |
|---|---|---|
| Logo.dev secret key (`apiKey`) | `createLogoDevProvider(config, logger)` | `string` (from env via bootstrap) |
| Logo.dev CDN token (`cdnToken`) | `createLogoDevProvider(config, logger)` | `string` (from env via bootstrap) |
| Wikidata timeout | `createWikidataClient(logger, timeoutMs?)` | `number` (default 20000ms) |
| Logo.dev timeout | `createLogoDevClient(config, logger)` | `number` (default 5000ms) |
| Provider order | `createCompanyEnrichmentService({ providers: [...] })` | Array ordering |
| Logger | Every factory function | `Logger` interface |

**Environment variables** (loaded via `node --env-file=.env`, no dotenv dependency):

| Variable | Required | Used by | Purpose |
|---|---|---|---|
| `LOGODEV_API_KEY` | Yes | `bootstrap.ts` | Secret key (`sk_...`) — `Authorization: Bearer` header only, never in responses |
| `LOGODEV_CDN_TOKEN` | Yes | `bootstrap.ts` | Publishable key (`pk_...`) — embedded in `img.logo.dev` URLs returned to clients |
| `PORT` | No (default: 3000) | `src/http/index.ts` | HTTP server listen port |

---

## Running

```bash
npm install

# Type check (strict — should report zero errors)
npm run typecheck

# Tests (no network, no env needed)
npm test

# Coverage report (v8)
# Tracked: src/ minus entry-point scripts and interface-only files
npm run coverage

# Live CLI demo
cp .env.example .env   # add your Logo.dev key
npm run demo
npm run demo -- --domain github.com
npm run demo -- --name "Airbnb"

# HTTP server
npm run serve
open http://localhost:3000/docs                                               # Swagger UI
curl "http://localhost:3000/companies/enrich?domain=stripe.com"
curl "http://localhost:3000/companies/enrich?name=Airbnb"
curl "http://localhost:3000/companies/enrich?domain=notarealcompany404.xyz"  # 404
curl "http://localhost:3000/companies/enrich"                                 # 400

# MCP server (stdio, for Claude Desktop or direct testing)
echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"enrich_company","arguments":{"domain":"stripe.com"}}}' \
  | npm run mcp
```

---

## Extending

**Add a new data provider:**
1. Implement `CompanyEnrichmentProvider` from `src/adapters/provider.ts`
2. Add it to the `providers` array in `src/bootstrap.ts`
3. No other changes needed.

Examples of providers that could be added: OpenCorporates (registry data), Companies House (UK filings), Apollo.io (firmographics), Brandfetch (brand assets).

**Change merge priority:**
Reorder providers in `src/bootstrap.ts`. The first provider in the array wins for each field.

**Add caching:**
Wrap any `CompanyEnrichmentProvider` in a caching decorator that implements the same interface. The service is unaware of the cache.

**Add a new transport:**
Call `createEnrichmentService(logger)` from `src/bootstrap.ts`, then map `Result` errors to whatever the transport expects — HTTP status codes, gRPC status codes, queue message attributes, etc.
