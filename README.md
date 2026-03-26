# Company Enrichment Service

## The Problem

Building products that need company data — CRM enrichment, lead qualification, onboarding flows — means stitching together multiple external APIs that each return partial, inconsistent results. When one fails, you don't want the whole request to fail. When a new data source appears, you don't want to rewrite the orchestration logic. And when an AI agent needs to look up a company, it should be able to call a single tool and get a clean, structured result.

This service solves that: given a domain or company name, it fans out to multiple providers in parallel, merges the results, and returns a single `CompanyProfile` — over HTTP, as an MCP tool callable by Claude, or from the CLI.

---

## Approach

```
┌──────────────────────────────────────────────────────────────┐
│                       entry points                           │
│   HTTP (Fastify)    MCP (stdio)    CLI (demo.ts)             │
├──────────────────────────────────────────────────────────────┤
│                   CompanyEnrichmentService                   │
│    validate → Promise.allSettled → merge → assemble          │
├────────────────────────┬─────────────────────────────────────┤
│   adapters/wikidata/   │        adapters/logodev/            │
│   SPARQL endpoint      │        brand data API               │
│   no auth              │        free tier                    │
├──────────────────────────────────────────────────────────────┤
│   domain/  company.ts · errors.ts                            │
│   shared/  result.ts · logger.ts                             │
└──────────────────────────────────────────────────────────────┘
```

**Four patterns that do the work:**

- **`Result<T, E>` over thrown exceptions** — errors are values; the compiler forces callers to handle both paths
- **Provider abstraction** — `CompanyEnrichmentProvider` interface means new data sources (OpenCorporates, Apollo.io) plug in with zero changes to the service
- **Graceful degradation** — `Promise.allSettled` means one provider failing never blocks the other; `sourceMetadata` records each provider's outcome
- **Zod at the boundary** — external responses are `unknown` until validated; inside the boundary everything is type-safe

---

## Demo

### Setup

```bash
cp .env.example .env
# Two Logo.dev keys with different roles:
#   LOGODEV_API_KEY=sk_...       — used only in Authorization: Bearer header, never in responses
#   LOGODEV_CDN_TOKEN=pk_...     — publishable key, safe to embed in img.logo.dev URLs returned to clients
```

Get both at [logo.dev](https://logo.dev) → Dashboard → your project. Wikidata requires no authentication.

### HTTP

```bash
npm run serve
# Server listening on http://localhost:3000

# Interactive API docs
open http://localhost:3000/docs

# Success
curl "http://localhost:3000/companies/enrich?domain=stripe.com"
# {
#   "name": "Stripe",
#   "domain": "stripe.com",
#   "description": "American financial services company",
#   "industry": "financial services",
#   "foundedYear": 2010,
#   "location": "United States of America",
#   "logoUrl": "https://img.logo.dev/stripe.com?token=pk_...",
#   "sourceMetadata": { "providers": [...] }
# }

# By name
curl "http://localhost:3000/companies/enrich?name=Airbnb"

# Not found
curl "http://localhost:3000/companies/enrich?domain=notarealcompany404.xyz"
# HTTP 404 — { "error": "CompanyNotFoundError", "message": "..." }

# Missing param
curl "http://localhost:3000/companies/enrich"
# HTTP 400 — { "error": "InvalidInputError", "message": "Either \"domain\" or \"name\" query param is required" }
```

### MCP

Add to your Claude Desktop `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "company-enrichment": {
      "command": "node",
      "args": ["--env-file=.env", "--import", "tsx/esm", "/path/to/typexample/src/mcp/index.ts"]
    }
  }
}
```

Claude can then call the `enrich_company` tool:

> "What industry is Stripe in?"
> → calls `enrich_company({ domain: "stripe.com" })`
> → returns: `Company: Stripe\nDomain: stripe.com\nIndustry: financial services\n...`

Or invoke directly via stdin/stdout (JSON-RPC 2.0):

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"enrich_company","arguments":{"domain":"stripe.com"}}}' \
  | npm run mcp
```

### CLI

```bash
npm run demo                          # defaults to stripe.com
npm run demo -- --domain stripe.com
npm run demo -- --name "Airbnb"
```

### Tests

```bash
npm test            # 83 tests, no network, no env vars required
npm run coverage    # v8 coverage report
npm run typecheck   # strict TypeScript — zero errors
```

The test suite covers every layer in isolation: HTTP clients via stubbed `fetch`; providers via injected mock clients; the service via mock providers; the HTTP and MCP surfaces via real Fastify/MCP instances with a mock service.

Coverage is measured only on files that contain executable logic — entry-point scripts (`src/**/index.ts`) and interface-only files (`provider.ts`, `logger.ts`) are excluded. The remaining ~2% branch gap is in unreachable defensive arms: type-exhaustive `switch` fallthrough and null-guards on values the type system guarantees are present.

---

## Security

This sample includes transport-level protections:

- **Input validation** — query params are parsed with Zod before reaching the service; malformed input is rejected at 400 before any external call is made
- **Rate limiting** — `@fastify/rate-limit` caps requests at 60/min per IP, protecting upstream quotas (Wikidata, Logo.dev)
- **Secret handling** — Logo.dev's secret key (`sk_`) never appears in responses; only the publishable CDN token (`pk_`) is embedded in returned URLs

Authentication and authorization are intentionally omitted to keep the example focused on integration design. The natural next step would be API key auth or OAuth at the HTTP layer — the service itself would need no changes, only the route handler.

---

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the layered design and data flow.
