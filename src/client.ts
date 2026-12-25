import { FIELDS, readCredit, type ApiPage, type Credit } from './credit.js';
import { CommonsApiError, FileNotFoundError, InputError, NisbaError } from './errors.js';
import { COMMONS, parseFile, shorten } from './title.js';

export interface ClientOptions {
  /**
   * Who is asking, with a way to reach you, as Wikimedia requires:
   * `my-site/1.0 (https://example.com/contact)`.
   */
  userAgent: string;
  /** Your own `fetch`, for a proxy or for tests. */
  fetch?: typeof fetch;
  /** How long one request can take. Default: 30,000 ms. */
  timeoutMs?: number;
  /** How many times a request is sent again when Wikimedia is busy. 0 to 5, default 2. */
  maxRetries?: number;
  /**
   * The wait before the first retry when Wikimedia does not name one. It doubles each time.
   * Default: 5,000 ms, which is what Wikimedia asks for.
   */
  retryDelayMs?: number;
}

export interface FileOptions {
  /** Also asks for a smaller copy that is at least this wide, in pixels (1 to 3840). */
  width?: number;
}

export interface SearchOptions extends FileOptions {
  /** How many files to return. 1 to 50, default 10. */
  limit?: number;
}

/** The answer for one of the inputs of `getMany()`: a credit or the reason why there is none. */
export type FileResult =
  | { input: string; credit: Credit; error?: undefined }
  | { input: string; credit?: undefined; error: NisbaError };

interface ApiAnswer {
  error?: { code?: string; info?: string };
  continue?: Record<string, string>;
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: ApiPage[];
  };
}

/** The metadata is slow to make for Wikimedia, so it asks for a few files at a time. */
export const FILES_PER_REQUEST = 20;
const LONGEST_TITLES = 4_000;
const REQUESTS_AT_ONCE = 3;
const LONGEST_WAIT_MS = 60_000;
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRY_CODES = new Set(['maxlag', 'ratelimited', 'readonly', 'cirrussearch-too-busy-error']);

export class CommonsClient {
  readonly #userAgent: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #retryDelayMs: number;
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(options: ClientOptions) {
    if (typeof options !== 'object' || options === null) {
      throw new InputError('CommonsClient needs options with a "userAgent"');
    }
    this.#userAgent = checkUserAgent(options.userAgent);
    if (options.fetch !== undefined && typeof options.fetch !== 'function') {
      throw new InputError('"fetch" must be a function');
    }
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#timeoutMs = checkNumber(options.timeoutMs, 'timeoutMs', 30_000, 1, 600_000);
    this.#maxRetries = checkNumber(options.maxRetries, 'maxRetries', 2, 0, 5);
    this.#retryDelayMs = checkNumber(options.retryDelayMs, 'retryDelayMs', 5_000, 0, LONGEST_WAIT_MS);
  }

  /**
   * The credit of one file. `file` is its name, the address of its page on Commons or on a
   * Wikipedia, or the address of the image itself, in any size.
   */
  async get(file: string, options: FileOptions = {}): Promise<Credit> {
    const [result] = await this.getMany([file], options);
    if (!result) throw new InputError('Give the name or the address of a file');
    if (result.error) throw result.error;
    return result.credit;
  }

  /**
   * The credits of many files with few requests, in the order of the input. A file that is wrong or
   * missing gets an `error` and does not stop the others. When Wikimedia cannot be reached, it throws.
   */
  async getMany(files: readonly string[], options: FileOptions = {}): Promise<FileResult[]> {
    if (!Array.isArray(files)) throw new InputError('getMany() needs an array of files');
    const width = checkWidth(options);
    const titles: (string | NisbaError)[] = [];
    const elsewhere = new Map<string, Map<string, number[]>>();
    files.forEach((file, i) => {
      try {
        const { wiki, title } = parseFile(file);
        titles.push(title);
        if (wiki !== COMMONS) {
          const ofWiki = elsewhere.get(wiki) ?? new Map<string, number[]>();
          elsewhere.set(wiki, ofWiki);
          ofWiki.set(title, [...(ofWiki.get(title) ?? []), i]);
        }
      } catch (error) {
        if (!(error instanceof NisbaError)) throw error;
        titles.push(error);
      }
    });
    // A Wikipedia can have a file of its own with the name of another one on Commons.
    for (const [wiki, ofWiki] of elsewhere) {
      const found = await this.#findOnCommons(wiki, [...ofWiki.keys()]);
      for (const [title, places] of ofWiki) for (const i of places) titles[i] = found.get(title) ?? titles[i] ?? title;
    }

    const wanted = [...new Set(titles.filter((t): t is string => typeof t === 'string'))];
    const pages = await this.#query(COMMONS, wanted, {
      iiprop: 'url|size|mime|extmetadata',
      iiextmetadatafilter: FIELDS.join('|'),
      iiextmetadatalanguage: 'en',
      ...(width === undefined ? {} : { iiurlwidth: String(width) })
    });
    return files.map((input, i): FileResult => {
      const title = titles[i];
      if (title === undefined || typeof title !== 'string') {
        return { input, error: title ?? new InputError('Give the name or the address of a file') };
      }
      const page = pages.get(title);
      if (!page?.imageinfo?.length) return { input, error: new FileNotFoundError(title) };
      return { input, credit: readCredit(page) };
    });
  }

  /**
   * Searches the files of Commons. Look at `problems` of each result before you use it. The words
   * of the search box work here too, such as `filetype:bitmap` for photos.
   */
  async search(query: string, options: SearchOptions = {}): Promise<Credit[]> {
    if (typeof query !== 'string' || query.trim() === '') throw new InputError('Give the words to search for');
    const limit = checkNumber(options.limit, 'limit', 10, 1, 50);
    const width = checkWidth(options);
    const answer = await this.#request(COMMONS, {
      generator: 'search',
      gsrsearch: query.trim(),
      gsrnamespace: '6',
      gsrlimit: String(limit),
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiextmetadatafilter: FIELDS.join('|'),
      iiextmetadatalanguage: 'en',
      ...(width === undefined ? {} : { iiurlwidth: String(width) })
    });
    return [...answer.pages.values()]
      .filter((page) => page.imageinfo?.length)
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map(readCredit);
  }

  /** What another wiki shows under these names: the name on Commons, or an error for its own files. */
  async #findOnCommons(wiki: string, titles: string[]): Promise<Map<string, string | NisbaError>> {
    const pages = await this.#query(wiki, titles, { iiprop: 'url' });
    const found = new Map<string, string | NisbaError>();
    for (const title of titles) {
      const page = pages.get(title);
      const url = page?.imageinfo?.[0]?.url;
      if (!page || url === undefined) {
        found.set(title, new InputError(`${wiki} has no file named "${shorten(title)}"`));
      } else if (page.imagerepository === 'local') {
        found.set(
          title,
          new InputError(`"${shorten(title)}" is a file of ${wiki} and not of Wikimedia Commons. Such files are often not free`)
        );
      } else {
        try {
          found.set(title, parseFile(url).title);
        } catch (error) {
          if (!(error instanceof NisbaError)) throw error;
          found.set(title, error);
        }
      }
    }
    return found;
  }

  /** Asks for the files by name. The keys of the answer are the names that were asked for. */
  async #query(wiki: string, titles: string[], params: Record<string, string>): Promise<Map<string, ApiPage>> {
    const found = new Map<string, ApiPage>();
    for (const group of inGroups(titles)) {
      const answer = await this.#request(wiki, {
        titles: group.join('|'),
        redirects: '1',
        prop: 'imageinfo',
        ...params
      });
      for (const title of group) {
        let name = title;
        for (let i = 0; i < 5; i++) name = answer.renamed.get(name) ?? name;
        const page = answer.pages.get(name);
        if (page) found.set(title, page);
      }
    }
    return found;
  }

  async #request(
    wiki: string,
    params: Record<string, string>
  ): Promise<{ pages: Map<string, ApiPage>; renamed: Map<string, string> }> {
    const pages = new Map<string, ApiPage>();
    const renamed = new Map<string, string>();
    let more: Record<string, string> = {};
    // An answer that is too long comes in parts, and each part has the details of other files.
    for (let part = 0; part < 60; part++) {
      const answer = await this.#fetchJson(wiki, { ...params, ...more });
      for (const { from, to } of [...(answer.query?.normalized ?? []), ...(answer.query?.redirects ?? [])]) {
        renamed.set(from, to);
      }
      for (const page of answer.query?.pages ?? []) {
        if (page.imageinfo || !pages.has(page.title)) pages.set(page.title, { ...pages.get(page.title), ...page });
      }
      // Only the search has more results than were asked for. The rest of them is not needed.
      if (!answer.continue || !('iicontinue' in answer.continue || 'iistart' in answer.continue)) break;
      more = answer.continue;
    }
    return { pages, renamed };
  }

  async #fetchJson(wiki: string, params: Record<string, string>): Promise<ApiAnswer> {
    const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
    const url = `https://${wiki}/w/api.php?${query.toString()}`;
    for (let attempt = 0; ; attempt++) {
      const result = await this.#inTurn(() => this.#fetchOnce(url, wiki));
      if (!(result instanceof CommonsApiError)) return result;
      const wait = result.retryAfterMs ?? this.#retryDelayMs * 2 ** attempt;
      if (!isTemporary(result) || attempt >= this.#maxRetries || wait > LONGEST_WAIT_MS) throw result;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  async #fetchOnce(url: string, wiki: string): Promise<ApiAnswer | CommonsApiError> {
    let status: number;
    let retryAfterMs: number | undefined;
    let body: string;
    try {
      const response = await this.#fetch(url, {
        headers: { 'User-Agent': this.#userAgent, 'Api-User-Agent': this.#userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.#timeoutMs)
      });
      status = response.status;
      retryAfterMs = readRetryAfter(response.headers.get('retry-after'));
      body = await response.text();
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === 'TimeoutError';
      const reason = timedOut ? `no answer after ${this.#timeoutMs} ms` : reasonOf(cause);
      return new CommonsApiError(`Could not reach ${wiki}: ${reason}`, { cause });
    }
    const details = { status, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) };
    let answer: ApiAnswer | undefined;
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null) answer = parsed as ApiAnswer;
    } catch {
      // An error page is HTML. The status says what is needed.
    }
    if (answer?.error) {
      const { code = 'unknown', info = '' } = answer.error;
      return new CommonsApiError(`${wiki} answered with the error "${code}": ${shorten(String(info))}`, { ...details, code });
    }
    if (status < 200 || status > 299) {
      const hint = status === 403 ? '. Wikimedia refuses requests without a way to reach you: check "userAgent"' : '';
      return new CommonsApiError(`${wiki} answered with HTTP ${status}${hint}`, details);
    }
    if (!answer) return new CommonsApiError(`${wiki} did not answer with JSON`, details);
    return answer;
  }

  /** Wikimedia asks for no more than 3 requests at a time. */
  async #inTurn<T>(task: () => Promise<T>): Promise<T> {
    if (this.#running >= REQUESTS_AT_ONCE) await new Promise<void>((resolve) => this.#waiting.push(resolve));
    else this.#running++;
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#running--;
    }
  }
}

function isTemporary(error: CommonsApiError): boolean {
  if (error.code !== undefined) return RETRY_CODES.has(error.code);
  return error.status === undefined || RETRY_STATUS.has(error.status);
}

function* inGroups(titles: string[]): Generator<string[]> {
  let group: string[] = [];
  let length = 0;
  for (const title of titles) {
    const size = encodeURIComponent(title).length + 3;
    if (group.length > 0 && (group.length >= FILES_PER_REQUEST || length + size > LONGEST_TITLES)) {
      yield group;
      group = [];
      length = 0;
    }
    group.push(title);
    length += size;
  }
  if (group.length > 0) yield group;
}

function readRetryAfter(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

function reasonOf(cause: unknown): string {
  if (!(cause instanceof Error)) return shorten(String(cause));
  const inner = cause.cause;
  const text = inner instanceof Error && inner.message !== '' ? inner.message : cause.message;
  return shorten(text === '' ? cause.name : text);
}

function checkUserAgent(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/https?:\/\/|\S@\S|User:/i.test(text)) {
    throw new InputError(
      '"userAgent" must name your program and a way to reach you, as Wikimedia requires, such as "my-site/1.0 (https://example.com/contact)"'
    );
  }
  if (!/^[\x20-\x7E]+$/.test(text)) throw new InputError('"userAgent" can only have ASCII characters');
  return text;
}

function checkWidth(options: FileOptions): number | undefined {
  if (typeof options !== 'object' || options === null) throw new InputError('The options must be an object');
  return options.width === undefined ? undefined : checkNumber(options.width, 'width', 0, 1, 3840);
}

function checkNumber(value: number | undefined, name: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new InputError(`"${name}" must be a whole number from ${min} to ${max}`);
  }
  return value;
}
