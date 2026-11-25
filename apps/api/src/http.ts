/** Typed API error: rendered as `{ error: code, ...details }` with the given HTTP status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** BigInt-safe number for JSON (Toman amounts stay far below 2^53). */
export const n = (v: bigint | number | null | undefined): number | null => (v == null ? null : Number(v));
