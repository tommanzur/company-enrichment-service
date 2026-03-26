import type { ZodIssue } from 'zod'

abstract class AppError extends Error {
  abstract readonly kind: string

  constructor(message: string, override readonly cause?: unknown) {
    super(message)
    this.name = this.constructor.name
  }
}

// --- Domain errors: expected business outcomes, part of normal flow ---

export class CompanyNotFoundError extends AppError {
  readonly kind = 'CompanyNotFoundError' as const

  constructor(readonly input: string) {
    super(`No company found for: "${input}"`)
  }
}

export class InvalidInputError extends AppError {
  readonly kind = 'InvalidInputError' as const

  constructor(
    readonly input: string,
    readonly reason: string,
  ) {
    super(`Invalid enrichment input "${input}": ${reason}`)
  }
}

// --- Infrastructure errors: unexpected failures, should be logged and surfaced ---

export class ExternalApiError extends AppError {
  readonly kind = 'ExternalApiError' as const

  constructor(
    readonly serviceName: string,
    readonly statusCode: number | null,
    message: string,
    cause?: unknown,
  ) {
    super(`[${serviceName}] ${message}${statusCode !== null ? ` (HTTP ${statusCode})` : ''}`, cause)
  }
}

export class ValidationError extends AppError {
  readonly kind = 'ValidationError' as const

  constructor(
    readonly serviceName: string,
    readonly issues: ZodIssue[],
    cause?: unknown,
  ) {
    super(`[${serviceName}] Response failed schema validation (${issues.length} issue(s))`, cause)
  }
}

// --- Union types used as Result error params ---

export type DomainError = CompanyNotFoundError | InvalidInputError
export type InfrastructureError = ExternalApiError | ValidationError
export type EnrichmentError = DomainError | InfrastructureError
