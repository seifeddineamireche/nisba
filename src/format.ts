import type { Credit, Notice } from './credit.js';
import { CreditError, InputError } from './errors.js';
import { foldWords, oneLine } from './html.js';
import { findLicense, type License } from './license.js';

export type CreditFormat = 'text' | 'html' | 'markdown';
export type CreditLanguage = 'en' | 'ar' | 'fr';

export interface CreditLineOptions {
  /** `text` (default) writes the addresses out. `html` and `markdown` make links. */
  format?: CreditFormat;
  /** The language of the words around the names: `en` (default), `ar` or `fr`. */
  language?: CreditLanguage;
  /**
   * `false` leaves the title out where the licence allows it. Creative Commons licences before
   * version 4.0 ask for the title, so it stays there.
   */
  title?: boolean;
  /** What you changed, such as `cropped`. Creative Commons licences ask you to say it. */
  changes?: string;
  /** The author, when you read it on the page of the file. It replaces what the metadata says. */
  author?: string;
}

interface Words {
  open: string;
  close: string;
  comma: string;
  by: string;
  unknown: string;
  publicDomain: string;
  via: string;
  commons: string;
  changes: string;
}

const WORDS: Record<CreditLanguage, Words> = {
  en: {
    open: '"',
    close: '"',
    comma: ', ',
    by: ' by ',
    unknown: 'unknown author',
    publicDomain: 'public domain',
    via: 'via ',
    commons: 'Wikimedia Commons',
    changes: 'changes: '
  },
  ar: {
    open: '«',
    close: '»',
    comma: '، ',
    by: '، من عمل ',
    unknown: 'المؤلف غير معروف',
    publicDomain: 'ملكية عامة',
    via: 'عبر ',
    commons: 'ويكيميديا كومنز',
    changes: 'التعديلات: '
  },
  fr: {
    open: '« ',
    close: ' »',
    comma: ', ',
    by: ' par ',
    unknown: 'auteur inconnu',
    publicDomain: 'domaine public',
    via: 'via ',
    commons: 'Wikimedia Commons',
    changes: 'modifications : '
  }
};

interface Writer {
  /** Fixed words of the credit. */
  plain(text: string): string;
  /** A name or a title, which can run in the other direction. */
  name(text: string): string;
  link(text: string, url: string | undefined): string;
  /** The last look at the whole line. */
  finish(line: string): string;
  /** Whether links hide their address, so that it has to be written out. */
  showsAddress: boolean;
}

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const escapeAttribute = (text: string): string => escapeHtml(text).replaceAll('"', '&quot;');

const escapeMarkdown = (text: string): string => text.replace(/[\\`*_[\]<>|~&]/g, (ch) => `\\${ch}`);

const WRITERS: Record<CreditFormat, Writer> = {
  text: {
    plain: (text) => text,
    name: (text) => text,
    link: (text) => text,
    finish: (line) => line,
    showsAddress: true
  },
  html: {
    plain: escapeHtml,
    name: (text) => `<bdi>${escapeHtml(text)}</bdi>`,
    link: (inner, url) => (url === undefined ? inner : `<a href="${escapeAttribute(url)}">${inner}</a>`),
    finish: (line) => line,
    showsAddress: false
  },
  markdown: {
    plain: escapeMarkdown,
    name: escapeMarkdown,
    link: (inner, url) => (url === undefined ? inner : `[${inner}](${url})`),
    // At the start of a line, "1. FC Köln" and "- name" would begin a list, and "#" a heading.
    finish: (line) => line.replace(/^(\d+)([.)])/, '$1\\$2').replace(/^[-+#=]/, '\\$&'),
    showsAddress: false
  }
};

/**
 * Writes the credit of a file in one line. Throws a `CreditError` when a correct one is not possible,
 * for example because the licence is not clear.
 */
export function creditLine(credit: Credit, options: CreditLineOptions = {}): string {
  const format = pick(options.format, 'text', WRITERS, 'format');
  const words = WORDS[pick(options.language, 'en', WORDS, 'language')];
  const writer = WRITERS[format];
  const givenAuthor = readWords(options.author, 'author');
  const changes = readWords(options.changes, 'changes');

  const blocking = credit.problems.filter((p) => givenAuthor === undefined || !isAuthorProblem(p));
  if (blocking.length > 0) throw new CreditError(credit, blocking);
  const license = credit.license;
  if (!license) throw new InputError('This is not a credit made by nisba: it has no licence');

  const requested = givenAuthor === undefined ? credit.requestedCredit : undefined;
  const licenseMention = requested === undefined ? undefined : findLicense(requested, license);
  const namesCommons = requested !== undefined && /wikimedia\s+commons|commons\.wikimedia\.org/i.test(requested);

  let line = '';
  const add = (text: string): void => {
    line += line === '' ? text : writer.plain(words.comma) + text;
  };

  const withTitle =
    (options.title !== false || needsTitle(license)) &&
    !(requested !== undefined && holdsTitle(requested, credit));
  if (withTitle) {
    const title = words.open === '"' ? credit.title.replaceAll('"', "'") : credit.title;
    line = writer.plain(words.open) + writer.link(writer.name(title), credit.page) + writer.plain(words.close);
  }

  const author = givenAuthor === undefined ? credit.author : { name: givenAuthor, known: true, url: undefined };
  if (requested !== undefined) {
    add(writeRequested(requested, licenseMention, license, writer));
  } else if (author?.known) {
    const name = writer.link(writer.name(author.name), author.url);
    line = line === '' ? name : line + writer.plain(words.by) + name;
  } else if (author || credit.creditRequired) {
    add(writer.plain(words.unknown));
  }

  const address = (url: string): string => (writer.showsAddress ? ` (${url})` : '');
  if (license.kind === 'public-domain') {
    if (licenseMention === undefined) add(writer.plain(words.publicDomain));
  } else if (license.kind !== 'attribution') {
    if (licenseMention === undefined) {
      add(writer.link(writer.plain(license.name), license.url) + (license.url === undefined ? '' : address(license.url)));
    } else if (writer.showsAddress && license.url !== undefined) {
      add(license.url);
    }
  }

  if (!namesCommons) {
    const commons = writer.plain(words.commons);
    add(writer.plain(words.via) + (withTitle ? commons : writer.link(commons, credit.page)) + address(credit.page));
  } else if (writer.showsAddress) {
    add(credit.page);
  } else if (!withTitle) {
    add(writer.link(writer.plain(words.commons), credit.page));
  }
  if (changes !== undefined) add(writer.plain(words.changes) + writer.name(changes));
  return writer.finish(line);
}

/** The words that the author asks for, unchanged, with the name of the licence as a link. */
function writeRequested(
  text: string,
  mention: { start: number; end: number } | undefined,
  license: License,
  writer: Writer
): string {
  if (!mention || license.url === undefined || writer.showsAddress) return writer.name(text);
  return (
    (mention.start === 0 ? '' : writer.name(text.slice(0, mention.start))) +
    writer.link(writer.plain(text.slice(mention.start, mention.end)), license.url) +
    (mention.end === text.length ? '' : writer.name(text.slice(mention.end)))
  );
}

/**
 * Whether the author asks for a credit that names the title already, such as "Old Mill by Jaggery"
 * for the file "Old Mill - geograph.org.uk - 1943549". One word is not enough: "Berlin" also stands
 * in "Berlin Partner GmbH". When in doubt, the title is written twice and not left out.
 */
function holdsTitle(requested: string, credit: Credit): boolean {
  const title = foldWords(credit.title);
  const own = foldWords(/^(.+?),? by /i.exec(requested)?.[1] ?? '');
  if (own.includes(' ') && `${title} `.startsWith(`${own} `)) return true;
  const name = credit.author ? foldWords(credit.author.name) : '';
  return title.split(' ').length > 2 && !name.includes(title) && ` ${foldWords(requested)} `.includes(` ${title} `);
}

function needsTitle(license: License): boolean {
  return (license.kind === 'cc-by' || license.kind === 'cc-by-sa') && Number(license.version) < 4;
}

function isAuthorProblem(problem: Notice): boolean {
  return problem.code === 'author-missing' || problem.code === 'author-unclear';
}

function readWords(value: string | undefined, name: string): string | undefined {
  if (value === undefined) return undefined;
  const text = typeof value === 'string' ? oneLine(value) : '';
  if (text === '') throw new InputError(`"${name}" must be a text that is not empty`);
  return text;
}

function pick<T extends string>(value: T | undefined, fallback: T, from: Record<T, unknown>, name: string): T {
  if (value === undefined) return fallback;
  if (!Object.hasOwn(from, value)) {
    throw new InputError(`"${name}" must be one of ${Object.keys(from).join(', ')}, not "${String(value)}"`);
  }
  return value;
}
