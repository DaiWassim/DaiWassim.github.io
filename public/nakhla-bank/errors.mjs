export class ApiError extends Error {
    code;
    retryAfter;
    constructor(code, retryAfter) { super(code); this.code = code; this.retryAfter = retryAfter; }
}
