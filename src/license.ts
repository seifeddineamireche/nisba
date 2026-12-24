export type LicenseKind =
  /** Creative Commons Attribution, any version. */
  | 'cc-by'
  /** Creative Commons Attribution-ShareAlike, any version. */
  | 'cc-by-sa'
  | 'cc0'
  | 'public-domain'
  /** "Use it as you like, but name the author", with no licence text behind it. */
  | 'attribution'
  /** Any other licence that Commons accepts, such as FAL, GFDL or OGL. */
  | 'other';

export interface License {
  kind: LicenseKind;
  /** The name on Commons, such as `CC BY-SA 4.0` or `Public domain`. */
  name: string;
  /** The text of the licence. Not every licence has one. */
  url?: string;
  /** The version of a Creative Commons licence, such as `4.0`. */
  version?: string;
  /** Whether what you make from the file must have the same licence. */
  shareAlike: boolean;
}

export interface LicenseFields {
  /** `LicenseShortName` */
  name: string;
  /** `License`, a code such as `cc-by-sa-4.0` */
  code: string;
  /** `LicenseUrl` */
  url: string | undefined;
  /** `Copyrighted` */
  copyrighted: string;
}

const CC_NAME_RX = /^CC[ -]?(BY(?:-SA)?)[ -](\d\.\d)(?:[ -]([a-z]{2,4}))?$/i;
const CC_CODE_RX = /^cc-(by(?:-sa)?)-(\d\.\d)(?:-([a-z]{2,4}))?$/i;
const CC_URL_RX =
  /^https?:\/\/(?:www\.)?creativecommons\.org\/licenses\/([a-z-]+)\/(\d\.\d)(?:\/(?!deed)([a-z]{2,4}))?(?:\/(?:deed|legalcode)[a-z._-]*)?\/?(?:[?#].*)?$/i;
const CC0_URL_RX = /^https?:\/\/(?:www\.)?creativecommons\.org\/publicdomain\/zero\/1\.0(?:[/?#]|$)/i;

interface CreativeCommons {
  type: string;
  version: string;
  /** The country of a ported licence, such as `de`. */
  port: string;
}

function creativeCommons(rx: RegExp, text: string): CreativeCommons | undefined {
  const found = rx.exec(text);
  if (!found) return undefined;
  const [, type = '', version = '', port = ''] = found;
  return { type: type.toLowerCase(), version, port: port.toLowerCase() };
}

/**
 * The licence of a file, or undefined when the fields do not say which one it is or contradict each
 * other: a credit with the wrong licence is worse than none.
 */
export function readLicense(fields: LicenseFields): License | undefined {
  const { name, code, url } = fields;
  const named = creativeCommons(CC_NAME_RX, name);
  const coded = creativeCommons(CC_CODE_RX, code);
  const linked = url === undefined ? undefined : creativeCommons(CC_URL_RX, url);
  const cc = named ?? (name === '' ? (coded ?? linked) : undefined);
  if (cc) {
    for (const other of [coded, linked]) {
      if (other && (other.type !== cc.type || other.version !== cc.version)) return undefined;
    }
    // A field that leaves the country out does not contradict one that names it.
    const port = cc.port || linked?.port || coded?.port || '';
    if ([linked, coded].some((other) => other && other.port !== '' && other.port !== port)) return undefined;
    const type = cc.type === 'by' ? 'by' : 'by-sa';
    return {
      kind: `cc-${type}`,
      name: `CC ${type.toUpperCase()} ${cc.version}${port === '' ? '' : ` ${port.toUpperCase()}`}`,
      url: `https://creativecommons.org/licenses/${type}/${cc.version}/${port === '' ? '' : `${port}/`}`,
      version: cc.version,
      shareAlike: type === 'by-sa'
    };
  }
  // The name of a Creative Commons licence that is not understood must not pass as another licence.
  if (linked || coded) return undefined;
  if (/^(?:cc[ -]?0|cc-zero)(?:[ -]?1\.0)?$/i.test(name) || (name === '' && /^cc-?(?:0|zero)$/i.test(code))) {
    return {
      kind: 'cc0',
      name: 'CC0',
      url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      version: '1.0',
      shareAlike: false
    };
  }
  if (url !== undefined && CC0_URL_RX.test(url)) return undefined;
  if (/^(?:public domain|cc[ -]pd\b.*|pd)$/i.test(name) || (name === '' && code.toLowerCase() === 'pd')) {
    if (fields.copyrighted.toLowerCase() === 'true') return undefined;
    return { kind: 'public-domain', name: 'Public domain', shareAlike: false };
  }
  if (name === '') return undefined;
  if (/^attribution$/i.test(name)) return { kind: 'attribution', name: 'Attribution', shareAlike: false };
  const license: License = {
    kind: 'other',
    name,
    shareAlike: /^(?:FAL|Free Art|GFDL|A?GPL|LGPL|ODbL)\b/i.test(name)
  };
  if (url !== undefined) license.url = url;
  return license;
}

/** The licence that an address leads to, in one form for all its languages and spellings. */
export function licenseKey(url: string): string {
  const cc = creativeCommons(CC_URL_RX, url);
  if (cc) return `cc-${cc.type}-${cc.version}${cc.port === '' ? '' : `-${cc.port}`}`;
  if (CC0_URL_RX.test(url)) return 'cc0';
  return url
    .replace(/^https?:\/\/(?:www\.)?/i, '')
    .replace(/[?#].*$/s, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

/**
 * Finds the licence in the words of the author: `CC-BY-SA 3.0` and `CC BY-SA 3.0` are the same, and
 * authors often leave the country out of a name such as `CC BY-SA 3.0 DE`.
 */
export function findLicense(text: string, license: License): { start: number; end: number } | undefined {
  const parts = license.name.split(/[\s-]+/).map((part) => part.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
  const isCc = license.kind === 'cc-by' || license.kind === 'cc-by-sa';
  const country = isCc && !/\d$/.test(license.name) ? `(?:[\\s_-]*${parts.pop() ?? ''})?` : '';
  const pattern = parts.join('[\\s_-]*') + country;
  const found = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}]|\\.\\d)`, 'iu').exec(text);
  return found ? { start: found.index, end: found.index + found[0].length } : undefined;
}
