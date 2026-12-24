import type { Credit, Notice } from './credit.js';

/** Every error that nisba throws on purpose extends this class. */
export class NisbaError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** An argument is wrong, or it does not name a file on Wikimedia Commons. */
export class InputError extends NisbaError {}

/** Commons has no file with this name. */
export class FileNotFoundError extends NisbaError {
  readonly file: string;

  constructor(file: string) {
    super(`Wikimedia Commons has no file named "${file}"`);
    this.file = file;
  }
}

/** A correct credit line cannot be written for this file. `problems` says why. */
export class CreditError extends NisbaError {
  readonly credit: Credit;
  readonly problems: readonly Notice[];

  constructor(credit: Credit, problems: readonly Notice[]) {
    super(`No credit line for "${credit.file}": ${problems.map((p) => p.message).join(' ')}`);
    this.credit = credit;
    this.problems = problems;
  }
}

/** Wikimedia could not be reached, or it answered with an error. */
export class CommonsApiError extends NisbaError {
  /** The HTTP status, when there was an answer. */
  readonly status: number | undefined;
  /** The error code of the MediaWiki API, such as `ratelimited`. */
  readonly code: string | undefined;
  /** How long Wikimedia asks you to wait before the next request. */
  readonly retryAfterMs: number | undefined;

  constructor(
    message: string,
    details: { status?: number; code?: string; retryAfterMs?: number; cause?: unknown } = {}
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.status = details.status;
    this.code = details.code;
    this.retryAfterMs = details.retryAfterMs;
  }
}
