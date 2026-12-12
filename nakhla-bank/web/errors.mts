export class ApiError extends Error {
  readonly code: string;
  readonly retryAfter: number | undefined;
  constructor(code: string, retryAfter?: number) { super(code); this.code = code; this.retryAfter = retryAfter; }
}
