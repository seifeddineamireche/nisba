import { isBlock, isHidden, Visibility } from './elements.js';
import { NAMED_ENTITIES } from './entities.js';

/** The attributes of a tag as they are written: read one with `attribute()`, which decodes it. */
export type RawAttributes = ReadonlyMap<string, string>;

export interface HtmlHandler {
  text(raw: string): void;
  open(name: string, attributes: RawAttributes): void;
  close(name: string): void;
}

const SPACE_OR_SLASH = /[\t\n\f\r /]*/y;
const SPACE = /[\t\n\f\r ]*/y;
const TAG_NAME = /[^\t\n\f\r />]+/y;
const ATTRIBUTE_NAME = /[^\t\n\f\r />][^\t\n\f\r />=]*/y;
const UNQUOTED_VALUE = /[^\t\n\f\r >]*/y;

/** Elements whose content is not markup and is not shown as part of the page. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);

function take(rx: RegExp, html: string, at: number): number {
  rx.lastIndex = at;
  return rx.test(html) ? rx.lastIndex : at;
}

/**
 * Reads HTML from start to end and reports its tags and text. Every character is read once, so the
 * time grows with the size of the page and not with its markup, also when it was made to be slow.
 */
export function scanHtml(html: string, handler: HtmlHandler): void {
  const end = html.length;
  let at = 0;
  while (at < end) {
    const lt = html.indexOf('<', at);
    if (lt === -1) {
      handler.text(html.slice(at));
      return;
    }
    const isClose = html[lt + 1] === '/';
    const first = html[isClose ? lt + 2 : lt + 1] ?? '';
    if (/[a-zA-Z]/.test(first)) {
      if (lt > at) handler.text(html.slice(at, lt));
      const nameStart = isClose ? lt + 2 : lt + 1;
      const nameEnd = take(TAG_NAME, html, nameStart);
      const name = html.slice(nameStart, nameEnd).toLowerCase();
      const attributes = new Map<string, string>();
      at = readAttributes(html, nameEnd, attributes);
      // A tag that never ends is not shown, and neither is anything after it.
      if (at > end) return;
      if (isClose) {
        handler.close(name);
        continue;
      }
      handler.open(name, attributes);
      if (RAW_TEXT.has(name)) {
        const closing = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
        closing.lastIndex = at;
        const found = closing.exec(html);
        if (!found) return;
        at = found.index;
      }
    } else if (html.startsWith('<!--', lt)) {
      if (lt > at) handler.text(html.slice(at, lt));
      const empty = /-?>/y;
      empty.lastIndex = lt + 4;
      if (empty.test(html)) {
        at = empty.lastIndex;
        continue;
      }
      const close = /--!?>/g;
      close.lastIndex = lt + 4;
      if (!close.test(html)) return;
      at = close.lastIndex;
    } else if (first === '!' || first === '?' || isClose) {
      if (lt > at) handler.text(html.slice(at, lt));
      const gt = html.indexOf('>', lt + 1);
      if (gt === -1) return;
      at = gt + 1;
    } else {
      handler.text(html.slice(at, lt + 1));
      at = lt + 1;
    }
  }
}

/** Returns the index after the `>` of the tag, or more than the length when the tag never ends. */
function readAttributes(html: string, from: number, into: Map<string, string>): number {
  const never = html.length + 1;
  let at = from;
  for (;;) {
    at = take(SPACE_OR_SLASH, html, at);
    if (at >= html.length) return never;
    if (html[at] === '>') return at + 1;
    const nameEnd = take(ATTRIBUTE_NAME, html, at);
    const name = html.slice(at, nameEnd).toLowerCase();
    at = take(SPACE, html, nameEnd);
    let value = '';
    if (html[at] === '=') {
      at = take(SPACE, html, at + 1);
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        if (close === -1) return never;
        value = html.slice(at + 1, close);
        at = close + 1;
      } else {
        const valueEnd = take(UNQUOTED_VALUE, html, at);
        value = html.slice(at, valueEnd);
        at = valueEnd;
      }
    }
    if (!into.has(name)) into.set(name, value);
  }
}

export function attribute(attributes: RawAttributes, name: string): string | undefined {
  const raw = attributes.get(name);
  return raw === undefined ? undefined : decodeEntities(raw).trim();
}

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(?:#[xX]([0-9a-fA-F]+);?|#([0-9]+);?|([a-zA-Z][a-zA-Z0-9]{1,31});)/g,
    (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
      if (name !== undefined) return NAMED_ENTITIES.get(name) ?? whole;
      const digits = hex ?? decimal ?? '';
      const code = digits.length > 12 ? Infinity : Number.parseInt(digits, hex === undefined ? 10 : 16);
      const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
      return valid ? String.fromCodePoint(code) : '\uFFFD';
    }
  );
}

// Terminals act on control characters, and bidi overrides can make a line read differently from what
// it says. U+200E, U+200F and U+061C are normal in Arabic text and stay.
const CONTROL_RX = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;
const BIDI_CONTROL_RX = /[\u202A-\u202E\u2066-\u2069]/g;

/** Text from outside as one line that is safe to print. */
export function oneLine(text: string): string {
  return text.replace(BIDI_CONTROL_RX, '').replace(CONTROL_RX, ' ').replace(/\s+/g, ' ').trim();
}

/** Lower case words with one space between them, so that quotes, commas and case do not matter. */
export function foldWords(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

export interface FieldText {
  text: string;
  /** The address that the text links to, when one link covers all of it. */
  url?: string;
}

/** Links that Commons puts next to a name: "(talk)", "(uploads)". Sometimes the name is such a link. */
const SIDE_LINK_RX = /(?:[/=]|^)(?:User[_ ]talk:|Special:(?:ListFiles|Contributions|EmailUser)\/)([^?&#]*)/i;
const USER_LINK_RX = /(?:[/=]|^)User:([^?&#/]+)/i;
const SIDE_TEXT_RX =
  /^(?:(?:my |user )?talk(?: page| to me)?|contribs?|contributions|uploads|e-?mail|disc(?:ussion|\.)?|diskussion|[tcd]|[^\p{L}\p{N}]*)$/iu;

/** What Commons writes in the boxes about the program that made an image. */
const PROGRAM_BOX_RX = /\bwas created with\b|\bsource code of this\b|\bW3C\b/i;

/** Where a line of a field ends, and where an item of a list ends. */
const LINE_END = '\u0000';
const ITEM_END = '\u0001';

/** The visible text of a field of the Commons metadata, which is HTML made for people. */
export function fieldText(html: string): FieldText {
  const visibility = new Visibility();
  const parts: string[] = [];
  const links: { href: string; start: number; text: string }[] = [];
  const users = new Set<string>();
  let link: { href: string; start: number } | undefined;
  let box: { name: string; depth: number; start: number } | undefined;

  const endLink = (): void => {
    if (!link) return;
    const { href, start } = link;
    link = undefined;
    const text = oneLine(parts.slice(start).join(''));
    const owner = SIDE_LINK_RX.exec(href)?.[1];
    if (owner !== undefined) {
      const isName = userKey(text) === userKey(owner);
      if (SIDE_TEXT_RX.test(text) || (users.has(userKey(owner)) && !isName)) {
        parts.length = start;
        return;
      }
    }
    const user = USER_LINK_RX.exec(href)?.[1];
    if (user !== undefined) users.add(userKey(user));
    if (text !== '') links.push({ href, start, text });
  };
  const endBox = (): void => {
    if (!box) return;
    const { start } = box;
    box = undefined;
    if (!PROGRAM_BOX_RX.test(parts.slice(start).join(''))) return;
    parts.length = start;
    while ((links.at(-1)?.start ?? -1) >= start) links.pop();
  };
  const addBreak = (name: string): void => {
    if (name === 'li') parts.push(ITEM_END);
    else if (isBlock(name)) parts.push(LINE_END);
  };

  scanHtml(html, {
    text: (raw) => {
      if (!visibility.isHidden) parts.push(decodeEntities(raw).replace(CONTROL_RX, ' '));
    },
    open: (name, attributes) => {
      const isPrivate =
        isHidden(name, attributes) || /(?:^|\s)(?:noprint|reference)(?:\s|$)/.test(attributes.get('class') ?? '');
      if (!visibility.open(name, isPrivate)) return;
      addBreak(name);
      if (name === 'a') {
        endLink();
        link = { href: attribute(attributes, 'href') ?? '', start: parts.length };
      }
      if (box) {
        if (name === box.name) box.depth++;
      } else if (name === 'table' || /display\s*:\s*table/i.test(attributes.get('style') ?? '')) {
        box = { name, depth: 1, start: parts.length };
      }
    },
    close: (name) => {
      if (!visibility.close(name)) return;
      if (name === 'a') endLink();
      else addBreak(name);
      if (box && name === box.name && --box.depth === 0) endBox();
    }
  });
  endLink();
  endBox();
  const clean = tidy(parts.join(''));
  const only = links.length === 1 ? links[0] : undefined;
  const url = only && only.href !== '' && only.text === clean ? webAddress(only.href) : undefined;
  return url === undefined ? { text: clean } : { text: clean, url };
}

/** The name of a user in one form for links and text. */
function userKey(name: string): string {
  let text = name;
  try {
    text = decodeURIComponent(name);
  } catch {
    // A "%" that is not a code is part of the name.
  }
  return oneLine(text.replaceAll('_', ' ')).toLowerCase();
}

/** Repairs what is left where hidden parts and side links were: "Name ( )", "Name (·)", "Name , other". */
function tidy(text: string): string {
  const joined = oneLine(joinLines(text).replace(/\([\s·•|]*\)|\[[\s·•|]*\]/g, ' '))
    .replace(/ ([,;.)\]])/g, '$1')
    .replace(/([([]) /g, '$1');
  return trimCharacters(joined, ';,/·•| ', ';,/·•| ');
}

/** Removes these characters from the start and the end. A regular expression can be slow at this. */
export function trimCharacters(text: string, fromStart: string, fromEnd: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && fromStart.includes(text.charAt(start))) start++;
  while (end > start && fromEnd.includes(text.charAt(end - 1))) end--;
  return text.slice(start, end);
}

/** Puts names from different lines on one line, with a semicolon where nothing else is between them. */
function joinLines(text: string): string {
  let joined = '';
  let before = '';
  let end = '';
  for (const part of text.split(/([\u0000\u0001])/)) {
    if (part === LINE_END || part === ITEM_END) {
      if (end !== ITEM_END) end = part;
      continue;
    }
    const line = oneLine(part);
    if (line === '') continue;
    const goesOn =
      end === '' ||
      /[^\p{L}\p{N}\p{M}.)\]"'»”]$/u.test(before) ||
      /^[^\p{L}\p{N}"'«“©]/u.test(line) ||
      (end === LINE_END && /^(?:and|or|from|by|of|at|in|on|for|with|via|und|von|et|par|y|e)\s/i.test(line));
    joined += (before === '' ? '' : goesOn ? ' ' : '; ') + line;
    before = line.slice(-2);
    end = '';
  }
  return joined;
}

/** An absolute http(s) address that is safe inside text, HTML and Markdown, or undefined. */
export function webAddress(href: string, base = 'https://commons.wikimedia.org/'): string | undefined {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  if (url.username !== '' || url.password !== '') return undefined;
  // The page of a user without one asks the reader to write it.
  if (url.searchParams.has('redlink')) return undefined;
  return url.href.replace(/[()'"<>\\`*[\]|]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}
