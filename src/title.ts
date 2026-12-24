import { InputError } from './errors.js';

/** A file as a wiki knows it. */
export interface FileReference {
  /** The host of the wiki that the name was read from. */
  wiki: string;
  /** `File:Name.jpg`, or the title as that wiki writes it when it is not Commons. */
  title: string;
}

export const COMMONS = 'commons.wikimedia.org';

const WIKI_HOST_RX =
  /^(?:([a-z][a-z0-9-]*)\.)?(?:m\.)?(wikipedia|wiktionary|wikiquote|wikibooks|wikisource|wikinews|wikiversity|wikivoyage|wikidata|wikimedia|mediawiki)\.org$/;
const FILE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);

/** The name of the file namespace: the English names work on every wiki, the others on their own. */
const FILE_PREFIX_RX =
  /^(?:file|image|fichier|datei|bild|archivo|imagen|ficheiro|imagem|bestand|afbeelding|plik|fil|tiedosto|soubor|fájl|dosya|resim|файл|изображение|зображення|ملف|پرونده|תמונה|קובץ|ファイル|画像|文件|檔案|图像|파일|그림)\s*:\s*/iu;
const FILE_PATH_RX = /^Special:(?:FilePath|Redirect\/file)\/(.+)$/is;

/** Characters that MediaWiki does not allow in a title. `|` also separates titles in a request. */
const FORBIDDEN_RX = /[#<>[\]|{}\u0000-\u001F\u007F]/;

/**
 * Reads the name of a file from a file name, the address of its page, or the address of the image
 * itself, in any size.
 */
export function parseFile(input: string): FileReference {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new InputError('Give the name or the address of a file, such as "File:Example.jpg"');
  }
  const text = input.trim();
  const address = /^(?:https?:)?\/\//i.test(text)
    ? text
    : /^[a-z0-9.-]+\.(?:wikipedia|wikimedia)\.org\//i.test(text)
      ? `https://${text}`
      : undefined;
  if (address === undefined) return { wiki: COMMONS, title: bareTitle(text, input) };

  let url: URL;
  try {
    url = new URL(address, 'https://commons.wikimedia.org/');
  } catch {
    throw new InputError(`"${shorten(input)}" is not a valid address`);
  }
  if (FILE_HOSTS.has(url.hostname)) return { wiki: COMMONS, title: titleOfUpload(url, input) };

  const host = WIKI_HOST_RX.exec(url.hostname);
  if (!host) throw new InputError(`"${shorten(input)}" is not an address of Wikimedia Commons or Wikipedia`);
  const language = host[1] === 'www' || host[1] === 'm' ? undefined : host[1];
  const wiki = language === undefined ? `www.${host[2]}.org` : `${language}.${host[2]}.org`;

  const viewer = /^#(?:\/media\/|mediaviewer\/)(.+)$/s.exec(url.hash)?.[1];
  const page =
    viewer !== undefined
      ? decode(viewer, input)
      : url.pathname.startsWith('/wiki/')
        ? decode(url.pathname.slice('/wiki/'.length), input)
        : url.searchParams.get('title');
  if (!page) throw new InputError(`"${shorten(input)}" is not the address of a file`);

  const title = page.replaceAll('_', ' ').trim();
  const byPath = FILE_PATH_RX.exec(title)?.[1];
  if (byPath !== undefined) return { wiki, title: fileTitle(byPath.replace(FILE_PREFIX_RX, ''), input) };
  if (FILE_PREFIX_RX.test(title)) return { wiki, title: fileTitle(title.replace(FILE_PREFIX_RX, ''), input) };
  // Another wiki can have a name for files that is not in the list above, so that wiki has to say.
  if (wiki !== COMMONS && (viewer === undefined ? /^[^:/]+:.*\.[a-z0-9]{2,5}$/i.test(title) : title.includes(':'))) {
    checkTitle(title, input);
    return { wiki, title };
  }
  throw new InputError(`"${shorten(input)}" is a page, not a file. Open the image there and use the address of its page`);
}

function bareTitle(text: string, input: string): string {
  const name = /%[0-9a-f]{2}/i.test(text) ? decode(text, input) : text;
  const withoutPrefix = name.replaceAll('_', ' ').replace(FILE_PREFIX_RX, '');
  if (!/\.[a-z0-9]{2,5}$/i.test(withoutPrefix.trim())) {
    throw new InputError(`"${shorten(input)}" does not end in a file extension such as .jpg`);
  }
  return fileTitle(withoutPrefix, input);
}

/** `/wikipedia/commons/a/ab/Name.jpg`, or `/wikipedia/commons/thumb/a/ab/Name.jpg/330px-Name.jpg`. */
function titleOfUpload(url: URL, input: string): string {
  const [project = '', site = '', ...rest] = url.pathname.split('/').slice(1);
  if (project !== 'wikipedia' || site !== 'commons') {
    throw new InputError(
      `"${shorten(input)}" is stored on ${site || 'another wiki'}, not on Wikimedia Commons. Such files are often not free`
    );
  }
  const kind = /^(?:thumb|archive|transcoded)$/.test(rest[0] ?? '') ? rest.shift() : undefined;
  if (rest[0] === 'archive') rest.shift();
  const [first = '', second = '', name = ''] = rest;
  if (!/^[0-9a-f]$/.test(first) || !/^[0-9a-f]{2}$/.test(second) || name === '') {
    throw new InputError(`"${shorten(input)}" is not the address of a file`);
  }
  const decoded = decode(name, input);
  const isOld = kind === 'archive' || url.pathname.includes('/archive/');
  return fileTitle(isOld ? decoded.replace(/^\d{14}!/, '') : decoded, input);
}

function fileTitle(name: string, input: string): string {
  const clean = name.normalize('NFC').replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
  checkTitle(clean, input);
  const first = String.fromCodePoint(clean.codePointAt(0) ?? 0);
  // MediaWiki leaves Georgian letters as they are, although Unicode has capitals for them.
  const upper = /[\u10D0-\u10FF]/.test(first) ? first : first.toUpperCase();
  return `File:${upper.length === first.length ? upper : first}${clean.slice(first.length)}`;
}

function checkTitle(title: string, input: string): void {
  if (title === '') throw new InputError(`"${shorten(input)}" has no file name`);
  if (FORBIDDEN_RX.test(title)) {
    throw new InputError(`"${shorten(input)}" has a character that a file name on Commons cannot have`);
  }
  if (Buffer.byteLength(title) > 255) throw new InputError(`"${shorten(input)}" is too long for a file name`);
}

function decode(text: string, input: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new InputError(`"${shorten(input)}" has a "%" that is not followed by a valid code`);
  }
}

/** The address of the file's page, which is the source that a credit links to. */
export function filePage(title: string): string {
  const path = encodeURIComponent(title.replaceAll(' ', '_'))
    .replaceAll('%3A', ':')
    .replaceAll('%2C', ',')
    .replaceAll('%2F', '/')
    .replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `https://${COMMONS}/wiki/${path}`;
}

/** Input from outside for a message: one line, and not all of it when it is long. */
export function shorten(text: string): string {
  const line = text.replace(/[\u0000-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069]+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}
