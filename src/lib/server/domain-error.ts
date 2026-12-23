import "server-only";

// A business-rule violation raised inside the engine or a transaction. It is
// an EXPECTED error (PATTERNS §4): public services catch it at the boundary
// and return `{ ok: false, message }`; it never reaches an error boundary and
// the message is written for the person who caused it. Unknown failures
// (connection loss, bugs) are ordinary throws and stay unexpected.
export type DomainErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "UNKNOWN_ACCOUNT"
  | "INACTIVE_ACCOUNT"
  | "CONTROL_ACCOUNT"
  | "REASON_REQUIRED"
  | "PERIOD_CLOSED"
  | "PERIOD_ORDER"
  | "ALREADY_CLOSED"
  | "ALREADY_REVERSED"
  | "IDEMPOTENCY_CONFLICT"
  | "INSUFFICIENT_FUNDS"
  | "INSUFFICIENT_STOCK"
  | "STALE_QUOTE"
  | "FORBIDDEN";

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
