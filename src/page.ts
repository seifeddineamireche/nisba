import type { CommonsClient } from './client.js';
import type { Credit } from './credit.js';
import { InputError, NisbaError } from './errors.js';
import { isBlock, isHidden, Visibility } from './elements.js';
import { attribute, decodeEntities, foldWords, scanHtml, trimCharacters } from './html.js';
import { findLicense, licenseKey, type License } from './license.js';
import { parseFile } from './title.js';

/** What a credit on a page does not have. */
export type MissingPart =
  /** The name of the author, or the credit that the author asks for. */
  | 'author'
  /** The name of the licence. */
  | 'license'
  /** The name of the licence is there, but no link to its text. */
  | 'license-link'
  /** A link to the page of the file on Commons. */
  | 'source-link';

export interface ImageCheck {
  file: string;
  /** True when nothing is missing, or when the file needs no credit. */
  ok: boolean;
  missing: MissingPart[];
  credit: Credit;
}

export interface PageCheck {
  /** True when every image from Commons has its credit. */
  ok: boolean;
  images: ImageCheck[];
  /** Images from the servers of Wikimedia that are not on Commons, and so are often not free. */
  notOnCommons: string[];
  /** Files that could not be checked, such as one that was deleted from Commons. */
  errors: { file: string; error: NisbaError }[];
}

export interface PageCheckOptions {
  /**
   * Files that the page shows from another address, such as copies on your own server. nisba cannot
   * see where those come from.
   */
  files?: readonly string[];
}

export interface PageImages {
  /** The files of Commons that the page shows, each one once. */
  files: string[];
  /** Addresses of images on the servers of Wikimedia that are not on Commons. */
  notOnCommons: string[];
}

interface PageContent extends PageImages {
  /** The visible text, folded for comparing. */
  text: string;
  /** The addresses of the visible links, and those that are written out in the text. */
  links: string[];
}

/** The attributes that hold the address of an image, with those of common lazy loading scripts. */
const IMAGE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  img: ['src', 'srcset', 'data-src', 'data-srcset', 'data-original', 'data-lazy-src', 'data-lazy-srcset'],
  source: ['src', 'srcset', 'data-src', 'data-srcset'],
  video: ['src', 'poster'],
  audio: ['src'],
  image: ['href', 'xlink:href'],
  embed: ['src'],
  object: ['data']
};

const WIKIMEDIA_FILE_RX =
  /^https?:\/\/(?:(?:upload|thumb)\.wikimedia\.org\/|[a-z.-]+\.org\/(?:wiki\/|w\/index\.php\?(?:.*&)?title=)Special(?::|%3A)(?:FilePath|Redirect(?:\/|%2F)file)(?:\/|%2F))/i;

const CSS_ADDRESS_RX = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))/gi;

/** The files of Commons that a page shows. */
export function findCommonsImages(html: string): PageImages {
  const { files, notOnCommons } = readPage(html);
  return { files, notOnCommons };
}

/**
 * Checks that a page credits the images that it shows from Commons. It looks at the visible text and
 * links of the whole page, so it cannot tell whether a credit stands next to its image.
 */
export async function checkPage(
  client: Pick<CommonsClient, 'getMany'>,
  html: string,
  options: PageCheckOptions = {}
): Promise<PageCheck> {
  const page = readPage(html);
  const shown: Shown = {
    text: page.text,
    licenses: new Set(page.links.map(licenseKey)),
    sources: new Set(page.links.filter((href) => /\/wiki\/|[?&]title=/.test(href)).map(titleOf)),
    pageIds: new Set(page.links.map(pageIdOf))
  };
  const wanted = [...page.files, ...(options.files ?? [])];
  const images: ImageCheck[] = [];
  const errors: PageCheck['errors'] = [];
  const seen = new Set<string>();
  for (const result of await client.getMany(wanted)) {
    if (result.error) {
      errors.push({ file: result.input, error: result.error });
    } else if (!seen.has(result.credit.file)) {
      seen.add(result.credit.file);
      images.push(checkImage(result.credit, shown, result.input));
    }
  }
  return {
    ok: errors.length === 0 && page.notOnCommons.length === 0 && images.every((image) => image.ok),
    images,
    notOnCommons: page.notOnCommons,
    errors
  };
}

/** What a page shows, ready to compare with the credit of each image. */
interface Shown {
  text: string;
  /** `licenseKey()` of each link. */
  licenses: ReadonlySet<string>;
  /** The names of the files whose pages the links go to. */
  sources: ReadonlySet<string | undefined>;
  /** The same for links that have the number of the page. */
  pageIds: ReadonlySet<number | undefined>;
}

function checkImage(credit: Credit, page: Shown, shownAs: string): ImageCheck {
  const missing: MissingPart[] = [];
  if (credit.creditRequired) {
    if (!namesAuthor(credit, page)) missing.push('author');
    if (credit.license) {
      const part = missingLicense(credit.license, page);
      if (part) missing.push(part);
    }
    // A page can use the name that the file had before.
    const before = titleOf(shownAs);
    const hasSource =
      page.sources.has(credit.file) ||
      (before !== undefined && page.sources.has(before)) ||
      (credit.pageId !== undefined && page.pageIds.has(credit.pageId));
    if (!hasSource) missing.push('source-link');
  }
  return { file: credit.file, ok: missing.length === 0 && credit.problems.length === 0, missing, credit };
}

function titleOf(address: string): string | undefined {
  try {
    // Every wiki has its own word for "File:".
    return parseFile(address).title.replace(/^[^:]+:/, 'File:');
  } catch {
    return undefined;
  }
}

/** Commons itself writes the address of a file as `/w/index.php?curid=123` in its credits. */
function pageIdOf(address: string): number | undefined {
  const id = /^https?:\/\/commons\.(?:m\.)?wikimedia\.org\/[^#]*[?&]curid=(\d{1,15})(?:[&#]|$)/i.exec(address)?.[1];
  return id === undefined ? undefined : Number(id);
}

/** The name of the author is enough, unless the author asks for other words. */
function namesAuthor(credit: Credit, page: Shown): boolean {
  const { author, requestedCredit, license } = credit;
  if (requestedCredit !== undefined) {
    // The licence and "via Wikimedia Commons" can stand elsewhere in the credit of the page.
    const mention = license && findLicense(requestedCredit, license);
    const words = mention ? requestedCredit.slice(0, mention.start) + requestedCredit.slice(mention.end) : requestedCredit;
    if (holds(page.text, words.replace(/\(?\s*(?:via|\/|,)?\s*wikimedia commons\s*\)?/gi, ' '))) return true;
  }
  if (!author) return requestedCredit === undefined;
  if (!author.known) return requestedCredit === undefined;
  return holds(page.text, author.name) || author.name.split('; ').every((name) => holds(page.text, nameAlone(name)));
}

/** "Hisashi" for "Hisashi from Japan", and "SKopp" for "Vector: SKopp" or "Old mill.jpg: SKopp". */
function nameAlone(name: string): string {
  const alone = name
    .replace(/^.*: /, '')
    .replace(/ (?:from|at) [^;]+$/, '')
    .replace(/ \([^()]*\)$/, '');
  // A name of two letters is also a word in some text, so all of it has to be there.
  return (alone.match(/[\p{L}\p{N}]/gu)?.length ?? 0) > 2 || NO_SPACES_RX.test(alone) ? alone : name;
}

function missingLicense(license: License, page: Shown): MissingPart | undefined {
  if (license.kind === 'attribution' || license.kind === 'public-domain') return undefined;
  const key = license.url === undefined ? undefined : licenseKey(license.url);
  if (key !== undefined && page.licenses.has(key)) return undefined;
  const fullName =
    license.version === undefined
      ? undefined
      : license.kind === 'cc-by'
        ? `Attribution ${license.version}`
        : `Attribution ShareAlike ${license.version}`;
  const named =
    holds(page.text, license.name) ||
    (fullName !== undefined && (holds(page.text, fullName) || holds(page.text, fullName.replace('ShareAlike', 'Share Alike'))));
  if (!named) return 'license';
  return key === undefined ? undefined : 'license-link';
}

/** Scripts that write no space between words, where a name has no visible start and end. */
const NO_SPACES_RX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

function holds(foldedText: string, words: string): boolean {
  const wanted = foldWords(words);
  if (wanted === '') return false;
  return foldedText.includes(NO_SPACES_RX.test(wanted) ? wanted : ` ${wanted} `);
}

const withProtocol = (address: string): string => (address.startsWith('//') ? `https:${address}` : address);

function readPage(html: string): PageContent {
  if (typeof html !== 'string') throw new InputError('Give the HTML of the page as a text');
  const visibility = new Visibility();
  const text: string[] = [];
  const links = new Set<string>();
  const files = new Set<string>();
  const notOnCommons = new Set<string>();
  const addImage = (address: string): void => {
    const absolute = withProtocol(address);
    if (!WIKIMEDIA_FILE_RX.test(absolute)) return;
    try {
      const { wiki, title } = parseFile(absolute);
      files.add(wiki === 'commons.wikimedia.org' ? title : absolute);
    } catch (error) {
      if (!(error instanceof NisbaError)) throw error;
      notOnCommons.add(absolute);
    }
  };
  scanHtml(html, {
    text: (raw) => {
      if (!visibility.isHidden) text.push(decodeEntities(raw));
    },
    open: (name, attributes) => {
      if (!visibility.open(name, isHidden(name, attributes))) return;
      if (isBlock(name)) text.push(' ');
      if (name === 'a' || name === 'area') {
        const href = attribute(attributes, 'href');
        if (href) links.add(withProtocol(href));
      }
      for (const key of IMAGE_ATTRIBUTES[name] ?? []) {
        const value = attribute(attributes, key);
        if (!value) continue;
        // Each candidate of a srcset is an address and a size, and addresses can hold commas.
        for (const part of key.endsWith('srcset') ? value.split(/\s+/) : [value]) {
          addImage(trimCharacters(part, ',', ','));
        }
      }
      const style = attribute(attributes, 'style');
      if (style?.includes('url(')) {
        for (const [, a, b, c] of style.matchAll(CSS_ADDRESS_RX)) addImage(a ?? b ?? c ?? '');
      }
    },
    close: (name) => {
      if (visibility.close(name) && isBlock(name)) text.push(' ');
    }
  });
  const visible = text.join('');
  // An address that is written out does the same as a link.
  for (const [address] of visible.matchAll(/https?:\/\/[^\s<>"'«»،؛؟]+/gi)) links.add(trimCharacters(address, '', ').,;:!?]'));
  return { text: ` ${foldWords(visible)} `, links: [...links], files: [...files], notOnCommons: [...notOnCommons] };
}
