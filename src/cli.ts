import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { CommonsClient, FILES_PER_REQUEST, type FileResult } from './client.js';
import type { Credit } from './credit.js';
import { CommonsApiError, CreditError, InputError, NisbaError } from './errors.js';
import { creditLine, type CreditLanguage, type CreditLineOptions } from './format.js';
import { oneLine } from './html.js';
import { checkPage, findCommonsImages, type PageCheck } from './page.js';
import { VERSION } from './version.js';

export interface CliDeps {
  stdout(text: string): void;
  stderr(text: string): void;
  readFile(path: string): Promise<string>;
  readStdin(): Promise<string>;
  fetch: typeof fetch;
  /** The wait before a retry, in ms. */
  retryDelayMs?: number;
}

export const HELP_TEXT = `nisba - write and check the credits of images from Wikimedia Commons

Usage:
  nisba <file>... [options]            Write the credit of each file
  nisba check <page>... [options]      Check that web pages credit their images
  nisba --help | -h
  nisba --version | -v

<file> is the name of a file ("File:Example.jpg"), the address of its page on
Commons or on a Wikipedia, or the address of the image itself.
<page> is an HTML file, an http(s) address, or "-" for stdin.

Options of a credit:
  --format <name>      text (default), html, markdown or json
  --lang <code>        Language of the credit: en (default), ar or fr
  --no-title           Leave the title out where the licence allows it
  --changes <text>     What you changed, such as "cropped"
  --author <name>      The author, when Commons does not name one (for one file)

Options of check:
  --format <name>      text (default) or json
  --lang <code>        Language of the credits that it suggests
  --file <file>        A file that the page shows from another address, such as
                       a copy on your own server (repeatable)

Options of both:
  --user-agent <text>  Who is asking, with a way to reach you. Use your own when
                       you ask for many files
  --timeout <ms>       Timeout of each request (default: 30000)

Exit codes:
  0  every file has a credit
  1  a credit is missing or cannot be written
  2  wrong usage, or a page or Wikimedia could not be reached
`;

const DEFAULT_USER_AGENT = `nisba/${VERSION} (https://github.com/seifeddineamireche/nisba)`;
const LARGEST_PAGE = 20_000_000;

const OPTIONS = {
  format: { type: 'string' },
  lang: { type: 'string' },
  'no-title': { type: 'boolean' },
  changes: { type: 'string' },
  author: { type: 'string' },
  file: { type: 'string', multiple: true },
  'user-agent': { type: 'string' },
  timeout: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' }
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

const defaultDeps: CliDeps = {
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  readFile: (path) => readFile(path, 'utf8'),
  readStdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  },
  fetch: (input, init) => fetch(input, init)
};

export async function main(args: string[], given: Partial<CliDeps> = {}): Promise<number> {
  const deps: CliDeps = { ...defaultDeps, ...given };
  try {
    let parsed: { values: Values; positionals: string[] };
    try {
      parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true });
    } catch (error) {
      throw new InputError(error instanceof Error ? error.message : String(error));
    }
    const { values, positionals } = parsed;
    if (values.help) {
      deps.stdout(HELP_TEXT);
      return 0;
    }
    if (values.version) {
      deps.stdout(`${VERSION}\n`);
      return 0;
    }
    const isCheck = positionals[0] === 'check';
    const inputs = isCheck ? positionals.slice(1) : positionals;
    if (inputs.length === 0) {
      throw new InputError(isCheck ? 'Give a page to check. See nisba --help' : 'Give a file. See nisba --help');
    }
    const timeoutMs = values.timeout === undefined ? undefined : Number(values.timeout);
    const client = new CommonsClient({
      userAgent: values['user-agent'] ?? DEFAULT_USER_AGENT,
      fetch: deps.fetch,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(deps.retryDelayMs === undefined ? {} : { retryDelayMs: deps.retryDelayMs })
    });
    return isCheck
      ? await check(client, inputs, values, deps)
      : await write(client, inputs, values, deps);
  } catch (error) {
    if (!(error instanceof NisbaError)) throw error;
    deps.stderr(`nisba: ${oneLine(error.message)}\n`);
    return 2;
  }
}

async function write(client: CommonsClient, files: string[], values: Values, deps: CliDeps): Promise<number> {
  if (values.file !== undefined) throw new InputError('--file is an option of "nisba check"');
  if (values.author !== undefined && files.length > 1) throw new InputError('--author works with one file only');
  const format = oneOf(values.format, ['text', 'html', 'markdown', 'json'] as const, '--format');
  const options: CreditLineOptions = {
    language: language(values),
    format: format === 'json' ? 'text' : format,
    ...(values['no-title'] ? { title: false } : {}),
    ...(values.changes === undefined ? {} : { changes: values.changes }),
    ...(values.author === undefined ? {} : { author: values.author })
  };

  let failed = false;
  const answers: unknown[] = [];
  for (const result of await client.getMany(files)) {
    const { line, error } = lineOf(result, options);
    if (error) failed = true;
    if (format === 'json') {
      answers.push({ input: result.input, line: line ?? null, error: error?.message ?? null, credit: result.credit ?? null });
      continue;
    }
    if (line !== undefined) deps.stdout(`${line}\n`);
    if (error) deps.stderr(`nisba: ${oneLine(error.message)}\n`);
    for (const { message } of result.credit?.warnings ?? []) {
      deps.stderr(`note: ${result.credit?.file ?? ''}: ${oneLine(message)}\n`);
    }
  }
  if (format === 'json') deps.stdout(`${json(answers)}\n`);
  return failed ? 1 : 0;
}

function lineOf(result: FileResult, options: CreditLineOptions): { line?: string; error?: NisbaError } {
  if (result.error) return { error: result.error };
  try {
    return { line: creditLine(result.credit, options) };
  } catch (error) {
    if (error instanceof CreditError) return { error };
    throw error;
  }
}

async function check(client: CommonsClient, pages: string[], values: Values, deps: CliDeps): Promise<number> {
  for (const name of ['no-title', 'changes', 'author'] as const) {
    if (values[name] !== undefined) throw new InputError(`--${name} is not an option of "nisba check"`);
  }
  const format = oneOf(values.format, ['text', 'json'] as const, '--format');
  const lang = language(values);
  const named = values.file ?? [];
  const read: { page: string; html: string | NisbaError }[] = [];
  for (const page of pages) {
    try {
      read.push({ page, html: await readPage(page, values['user-agent'] ?? DEFAULT_USER_AGENT, values.timeout, deps) });
    } catch (error) {
      if (!(error instanceof NisbaError)) throw error;
      read.push({ page, html: error });
    }
  }
  const shown = read.flatMap(({ html }) => (typeof html === 'string' ? findCommonsImages(html).files : []));
  const commons = await askForAll(client, [...shown, ...named]);

  let failed = false;
  let unchecked = false;
  const answers: unknown[] = [];
  for (const { page, html } of read) {
    try {
      if (typeof html !== 'string') throw html;
      const result = await checkPage(commons, html, { files: named });
      if (!result.ok) failed = true;
      if (format === 'text') deps.stdout(report(page, result, lang));
      const errors = result.errors.map(({ file, error }) => ({ file, error: error.message }));
      answers.push({ page, error: null, ...result, errors });
    } catch (error) {
      if (!(error instanceof NisbaError)) throw error;
      unchecked = true;
      const message = error === html ? error.message : `Could not check ${page}: ${error.message}`;
      deps.stderr(`nisba: ${oneLine(message)}\n`);
      answers.push({ page, error: message, ok: false, images: [], notOnCommons: [], errors: [] });
    }
  }
  if (format === 'json') deps.stdout(`${json(answers)}\n`);
  return unchecked ? 2 : failed ? 1 : 0;
}

/**
 * Asks for the files of all pages together, each one once, and answers for each page from that. When
 * Wikimedia does not answer, it asks no more, and only the pages that need the rest get the error.
 */
async function askForAll(client: CommonsClient, files: string[]): Promise<Pick<CommonsClient, 'getMany'>> {
  const known = new Map<string, FileResult>();
  const names = [...new Set(files)];
  // Addresses can be of another wiki. They come last, so that Commons has answered when one fails.
  const isAddress = (file: string): boolean => file.includes('//');
  let refusal: CommonsApiError | undefined;
  for (const list of [names.filter((file) => !isAddress(file)), names.filter(isAddress)]) {
    for (let i = 0; i < list.length && !refusal; i += FILES_PER_REQUEST) {
      try {
        for (const result of await client.getMany(list.slice(i, i + FILES_PER_REQUEST))) known.set(result.input, result);
      } catch (error) {
        if (!(error instanceof CommonsApiError)) throw error;
        refusal = error;
      }
    }
  }
  return {
    getMany: async (wanted) => {
      const found = wanted.flatMap((file) => known.get(file) ?? []);
      if (refusal && found.length < wanted.length) throw refusal;
      return found;
    }
  };
}

const MISSING = {
  author: 'the author',
  license: 'the licence',
  'license-link': 'a link to the licence',
  'source-link': 'a link to the file on Commons'
} as const;

function report(page: string, result: PageCheck, lang: CreditLanguage): string {
  const lines = [oneLine(page)];
  const total = result.images.length + result.errors.length + result.notOnCommons.length;
  if (total === 0) lines.push('  No image from Wikimedia Commons found.');
  for (const image of result.images) {
    if (image.ok) {
      lines.push(`  ok       ${image.file}${image.credit.creditRequired ? '' : ' (needs no credit)'}`);
    } else {
      lines.push(`  MISSING  ${image.file}`);
      if (image.missing.length > 0) lines.push(`           missing: ${image.missing.map((part) => MISSING[part]).join(', ')}`);
      lines.push(...suggestion(image.credit, lang).map((text) => `           ${text}`));
    }
    lines.push(...image.credit.warnings.map(({ message }) => `           note: ${oneLine(message)}`));
  }
  for (const address of result.notOnCommons) {
    lines.push(`  CHECK    ${oneLine(address)}`, '           not a file of Wikimedia Commons, so it is often not free');
  }
  for (const { file, error } of result.errors) lines.push(`  ERROR    ${oneLine(file)}`, `           ${oneLine(error.message)}`);
  return `${lines.join('\n')}\n`;
}

function suggestion(credit: Credit, language: CreditLanguage): string[] {
  try {
    return [`add: ${creditLine(credit, { format: 'html', language })}`];
  } catch (error) {
    if (error instanceof CreditError) return error.problems.map((problem) => problem.message);
    throw error;
  }
}

async function readPage(page: string, userAgent: string, timeout: string | undefined, deps: CliDeps): Promise<string> {
  if (page === '-') return deps.readStdin();
  if (!/^https?:\/\//i.test(page)) {
    try {
      return await deps.readFile(page);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new InputError(`Could not read ${page}: ${reason}`, { cause });
    }
  }
  try {
    const response = await deps.fetch(page, {
      headers: { 'User-Agent': userAgent, Accept: 'text/html' },
      signal: AbortSignal.timeout(Number(timeout ?? 30_000))
    });
    if (!response.ok) throw new InputError(`${page} answered with HTTP ${response.status}`);
    return await readBody(response, page);
  } catch (cause) {
    if (cause instanceof NisbaError) throw cause;
    const reason = cause instanceof Error ? (cause.cause instanceof Error ? cause.cause.message : cause.message) : String(cause);
    throw new CommonsApiError(`Could not read ${page}: ${reason}`, { cause });
  }
}

async function readBody(response: Response, page: string): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > LARGEST_PAGE) throw new InputError(`${page} is larger than ${LARGEST_PAGE} bytes`);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(response.headers.get('content-type') ?? '')?.[1] ??
    /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

function language(values: Values): CreditLanguage {
  return oneOf(values.lang, ['en', 'ar', 'fr'] as const, '--lang');
}

function oneOf<const T extends readonly [string, ...string[]]>(value: string | undefined, allowed: T, name: string): T[number] {
  if (value === undefined) return allowed[0];
  if (!allowed.includes(value)) throw new InputError(`${name} must be one of ${allowed.join(', ')}, not "${value}"`);
  return value;
}

/** JSON with control and bidi characters as escapes, so that it is safe to print. The value is the same. */
function json(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(
    /[\u007F-\u009F\u2028-\u202E\u2066-\u2069]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

