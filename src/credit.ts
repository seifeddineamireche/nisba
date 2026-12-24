import { fieldText, webAddress } from './html.js';
import { findLicense, readLicense, type License } from './license.js';
import { filePage, shorten } from './title.js';

export type ProblemCode =
  /** The file has no licence that nisba can name. */
  | 'license-unknown'
  /** The file is not free: it is used under an exception such as fair use. */
  | 'non-free'
  /** The licence asks for the name of the author, and the file does not have one. */
  | 'author-missing'
  /** The author field holds something else than a name. */
  | 'author-unclear';

export type WarningCode =
  /** Commons does not know the author, so the credit says that. */
  | 'author-unknown'
  /** Commons took the person who uploaded the file for its author. */
  | 'author-assumed'
  /** Somebody asked to delete the file, often because the licence is in doubt. */
  | 'deletion-requested'
  /** The licence asks for more than a credit, or can do so. */
  | 'license-terms'
  /** Something else than copyright protects what the file shows. */
  | 'restriction'
  /** The author asked for a certain credit, but the field cannot be used. */
  | 'requested-credit-unclear';

export interface Notice {
  code: ProblemCode | WarningCode;
  message: string;
}

export interface Author {
  name: string;
  /** The page of the author, when the name links to one. */
  url?: string;
  /** False when Commons says that the author is not known. */
  known: boolean;
}

export interface Media {
  /** The original file. */
  url: string;
  mime: string;
  width: number;
  height: number;
  /** In bytes. */
  size: number;
  /**
   * A smaller copy, when you asked for a width. It is often wider than you asked, and it is the
   * original when that one is narrower.
   */
  thumbnail?: { url: string; width: number; height: number };
}

export interface Credit {
  /** `File:Name.jpg` */
  file: string;
  title: string;
  /** The page of the file on Commons: the source to link to. */
  page: string;
  /** The number of that page. Addresses such as `…/w/index.php?curid=123` use it. */
  pageId?: number;
  author?: Author;
  /** The words that the author asks you to credit them with. */
  requestedCredit?: string;
  license?: License;
  /** False for public domain, CC0 and other files that you may use without a credit. */
  creditRequired: boolean;
  /** Rights other than copyright that Commons lists, such as `trademarked` or `personality`. */
  restrictions: string[];
  /** Why a correct credit cannot be written. Empty when it can. */
  problems: Notice[];
  /** What to look at although a credit can be written. */
  warnings: Notice[];
  media: Media;
}

/** The part of the MediaWiki answer that nisba reads. */
export interface ApiPage {
  title: string;
  pageid?: number;
  missing?: boolean;
  invalid?: boolean;
  index?: number;
  imagerepository?: string;
  imageinfo?: ApiImageInfo[];
}

export interface ApiImageInfo {
  url?: string;
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  mime?: string;
  width?: number;
  height?: number;
  size?: number;
  extmetadata?: Record<string, { value?: unknown; source?: string } | undefined>;
}

/** The metadata fields that `readCredit()` uses. */
export const FIELDS = [
  'Artist',
  'Attribution',
  'AttributionRequired',
  'Copyrighted',
  'DeletionReason',
  'License',
  'LicenseShortName',
  'LicenseUrl',
  'NonFree',
  'ObjectName',
  'Restrictions'
] as const;

/** Longer than any name or list of names. */
const LONGEST_NAME = 200;
/** Fields are short. One that is not is not worth the time to read. */
const LONGEST_FIELD = 100_000;

const UNKNOWN_AUTHOR_RX = new RegExp(
  '^(?:' +
    [
      '(?:unknown|anonymous|unidentified|unnamed|not (?:known|stated|given|provided))(?: (?:author|photographer|artist|creator|person|source))?',
      '(?:author|artist|photographer|creator) (?:is )?(?:unknown|anonymous|not (?:known|stated|given|provided))',
      'n/?a|none|\\?+|-+',
      'unbekannt(?:er (?:autor|fotograf|künstler|urheber))?|(?:autor|fotograf|urheber) unbekannt',
      '(?:auteur |photographe |artiste )?(?:inconnu|anonyme)',
      '(?:autor |fotógrafo )?(?:desconocido|desconhecido|anónimo|anônimo)',
      '(?:autore |fotografo )?(?:sconosciuto|anonimo|ignoto)',
      'onbekend|autor nieznany|nieznany(?: autor)?|neznámý(?: autor)?|okänd|ukjent|ukendt|tuntematon|ismeretlen|bilinmiyor',
      '(?:автор )?неизвест(?:ен|но|ный(?: автор)?)|(?:автор )?невідом(?:ий|о)(?: автор)?',
      '(?:المؤلف )?(?:غير معروف|مجهول)|作者不[詳详明]|不[詳详明]|未知|작자 미상|미상'
    ].join('|') +
    ')\\.?$',
  'iu'
);

/** What stands in the author field when the person who filled it in did not think of the reader. */
const NOT_A_NAME_RX = new RegExp(
  '^[^\\p{L}\\p{N}]{0,3}(?:' +
    [
      '(?:my )?own(?: (?:work|photo(?:graph)?|picture|image|creation|drawing))?(?: by (?:the )?(?:original )?(?:uploader|author))?',
      'self(?:[ -](?:made|created|photographed|work))?|myself|me|mine|i',
      '(?:the )?(?:original )?(?:uploader|author|creator|photographer|artist)',
      '(?:see|as|same as) (?:above|below|source|description|here|upload(?:er)?|file ?name|title|image|author|permission|summary)',
      'source|description|permission|yes|no|true|false|required|attribution(?: required)?|link|website|internet|google images|\\d+',
      'eigenes? (?:werk|foto|arbeit|aufnahme|bild)|selbst(?: (?:fotografiert|erstellt|gemacht))?',
      'travail (?:personnel|propre)|œuvre personnelle|photo personnelle',
      'trabajo propio|obra propia|obra (?:do próprio|própria)|trabalho próprio|opera propria|eigen werk|praca własna|vlastní dílo',
      'собственная работа|власна робота|عمل شخصي|自己的作品|自分の作品|본인이 촬영'
    ].join('|') +
    ')[^\\p{L}\\p{N}]*$',
  'iu'
);

/** What people write to the reader in a field that is meant for a name. */
const LETTER_RX =
  /\b(?:please|appreciated?|send (?:me )?an? e-?mail|an? e-?mail (?:to|would)|e-?mail me|if you|you (?:can|may|must|should|have to)|want to use|I (?:would|am|have)|I (?:took|made) (?:this|it|the)|I'd|credit (?:me|as|it)|contact me|feel free|merci de)\b/i;
const GERMAN_LETTER_RX = /\b[Bb]itte \p{Ll}/u;

/** The name went missing: "derivative work:", "Photo by". */
const CUT_OFF_RX = /(?::|(?:^|\s)(?:by|and|from|with|von|und|par|et))$/i;

/** What Commons writes when the page does not name an author. The uploader stands in for them. */
const UPLOADER_RX = /^The original uploader was (.{1,100}?) at (.{1,60}?) ?\.+(?:;? \1)?$/i;
const ASSUMED_RX = /^No machine-readable author provided\. (.{1,100}?) assumed \(based on copyright claims\)[.,]*$/i;

/** Licences that need nothing more than a credit with the name and the address of the licence. */
const CREDIT_IS_ENOUGH_RX = /^(?:FAL|Free Art License|KOGL|OGL|dl-de|Etalab|Licence Ouverte|ODC-BY|No restrictions|Copyrighted free use)\b/i;

const RESTRICTIONS: Readonly<Record<string, string>> = {
  trademarked: 'It shows a trademark. A free licence does not let you use it as a mark',
  personality: 'It shows a person, who can have a say in how it is used, above all in advertising',
  insignia: 'It shows an official symbol, and laws can limit the use of it',
  currency: 'It shows money, and laws can limit copies of it',
  communist: 'It shows a communist symbol, which some countries do not allow',
  nazi: 'It shows a Nazi symbol, which some countries do not allow',
  costume: 'It shows a costume that can have its own copyright',
  '2257': 'United States law on records of the people shown can apply to it',
  'aus-reserve': 'It was taken in an Australian reserve, which can limit commercial use',
  'ita-mibac': 'It shows Italian cultural heritage, which can need a permit for commercial use',
  design: 'It shows a design that can be protected',
  default: 'Something else than copyright can limit the use of it'
};

/** Turns one page of the MediaWiki answer into a credit. */
export function readCredit(page: ApiPage): Credit {
  const info = page.imageinfo?.[0] ?? {};
  const field = (name: (typeof FIELDS)[number]): string => {
    const value = info.extmetadata?.[name]?.value;
    const text = Array.isArray(value) ? value.join('|') : value === undefined || value === null ? '' : String(value);
    return text.length > LONGEST_FIELD ? '' : text;
  };
  const isTrue = (name: 'NonFree' | 'AttributionRequired'): boolean => /^(?:true|1|yes)$/i.test(field(name).trim());
  const problems: Notice[] = [];
  const warnings: Notice[] = [];

  const licenseName = fieldText(field('LicenseShortName')).text;
  const licenseUrl = field('LicenseUrl').trim();
  const license = readLicense({
    name: licenseName,
    code: fieldText(field('License')).text,
    url: licenseUrl === '' ? undefined : webAddress(licenseUrl),
    copyrighted: field('Copyrighted').trim()
  });
  const nonFree = isTrue('NonFree') || /\b(?:NC|ND|fair use|non-?free)\b/i.test(licenseName);
  if (nonFree) {
    problems.push({ code: 'non-free', message: 'The file is not under a free licence.' });
  } else if (!license) {
    problems.push({
      code: 'license-unknown',
      message: `Its licence is not clear${licenseName === '' ? '' : ` ("${licenseName}")`}: read the page of the file.`
    });
  }

  const creditRequired = needsCredit(license, field('AttributionRequired').trim());

  const artist = fieldText(field('Artist'));
  const requested = fieldText(field('Attribution')).text;
  const requestedIsUsable =
    isName(requested) && !UNKNOWN_AUTHOR_RX.test(requested) && !/^[\x00-\x7F]{1,2}$/.test(requested) && saysWho(requested, license);
  let author: Author | undefined;
  let requestedCredit: string | undefined;
  if (requested !== '') {
    if (!requestedIsUsable) {
      warnings.push({
        code: 'requested-credit-unclear',
        message: 'The author asks for a certain credit, but the field is not usable: read the page of the file.'
      });
    } else if (requested.toLowerCase() !== artist.text.toLowerCase()) {
      requestedCredit = requested;
    }
  }
  const known = !UNKNOWN_AUTHOR_RX.test(artist.text);
  if (!known || isName(artist.text)) {
    const uploader = UPLOADER_RX.exec(artist.text);
    const assumed = uploader ? `${uploader[1]} at ${uploader[2]}` : ASSUMED_RX.exec(artist.text)?.[1];
    author = { name: assumed ?? artist.text, known };
    if (assumed !== undefined && creditRequired && requestedCredit === undefined) {
      warnings.push({
        code: 'author-assumed',
        message: 'Commons names the person who uploaded it, who can be somebody else than the author.'
      });
    }
    if (artist.url !== undefined && author.known) author.url = artist.url;
  }
  if (requestedCredit === undefined) {
    if (author && !author.known && creditRequired) {
      warnings.push({ code: 'author-unknown', message: 'Commons does not know who made it.' });
    }
    if (!author) {
      const unclear = artist.text !== '';
      const notice: Notice = unclear
        ? {
            code: 'author-unclear',
            message: `What it says about the author is not a name ("${shorten(artist.text)}"): read the page of the file.`
          }
        : { code: 'author-missing', message: 'It does not say who made it: read the page of the file.' };
      if (creditRequired) problems.push(notice);
    }
  }

  if (field('DeletionReason').trim() !== '') {
    warnings.push({
      code: 'deletion-requested',
      message: 'Somebody asked to delete it from Commons, so its licence can be in doubt.'
    });
  }
  if (license?.kind === 'attribution') {
    warnings.push({
      code: 'license-terms',
      message: 'Its terms are not a standard licence: read them on the page of the file.'
    });
  } else if (license?.kind === 'other' && creditRequired && !CREDIT_IS_ENOUGH_RX.test(license.name)) {
    warnings.push({
      code: 'license-terms',
      message: `${license.name} can ask for more than a credit, such as a copy of its text.`
    });
  }

  const restrictions = [...new Set(field('Restrictions').split('|').map((r) => r.trim().toLowerCase()).filter(Boolean))];
  for (const restriction of restrictions) {
    warnings.push({ code: 'restriction', message: `${RESTRICTIONS[restriction] ?? RESTRICTIONS['default']}.` });
  }

  const credit: Credit = {
    file: page.title,
    title: readTitle(field('ObjectName'), page.title),
    page: filePage(page.title),
    ...(page.pageid === undefined ? {} : { pageId: page.pageid }),
    creditRequired,
    restrictions,
    problems,
    warnings,
    media: readMedia(info)
  };
  if (author) credit.author = author;
  if (requestedCredit !== undefined) credit.requestedCredit = requestedCredit;
  if (license && !nonFree) credit.license = license;
  return credit;
}

function isName(text: string): boolean {
  return (
    text.length <= LONGEST_NAME &&
    /[\p{L}\p{N}]/u.test(text) &&
    !NOT_A_NAME_RX.test(text) &&
    !LETTER_RX.test(text) &&
    !GERMAN_LETTER_RX.test(text) &&
    !CUT_OFF_RX.test(text) &&
    !/\[\[|\{\{/.test(text)
  );
}

/** Whether a requested credit says more than the licence and the name of Commons. */
function saysWho(text: string, license: License | undefined): boolean {
  const mention = license && findLicense(text, license);
  const rest = mention ? `${text.slice(0, mention.start)} ${text.slice(mention.end)}` : text;
  return /\p{L}/u.test(rest.replace(/\b(?:via|wikimedia|commons|cc|by|sa)\b/gi, ''));
}

/** When the metadata does not say it, a credit is required: one too many does no harm. */
function needsCredit(license: License | undefined, required: string): boolean {
  switch (license?.kind) {
    case 'cc-by':
    case 'cc-by-sa':
    case 'attribution':
      return true;
    case 'cc0':
    case 'public-domain':
      return /^(?:true|1|yes)$/i.test(required);
    default:
      return !/^(?:false|0|no)$/i.test(required);
  }
}

/** The title of a work can be HTML in many languages. The name of the file is always one title. */
function readTitle(objectName: string, file: string): string {
  if (objectName !== '' && objectName.length <= 300 && !objectName.includes('<')) {
    const { text } = fieldText(objectName);
    if (text !== '') return text;
  }
  return file.replace(/^[^:]+:/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
}

function readMedia(info: ApiImageInfo): Media {
  const media: Media = {
    url: info.url ?? '',
    mime: info.mime ?? '',
    width: info.width ?? 0,
    height: info.height ?? 0,
    size: info.size ?? 0
  };
  if (info.thumburl) {
    // An original that is narrower than asked comes back as it is, with the size that was asked for.
    const isOriginal = info.thumburl.split('?')[0] === media.url.split('?')[0];
    media.thumbnail = {
      url: info.thumburl,
      width: isOriginal ? media.width : (info.thumbwidth ?? 0),
      height: isOriginal ? media.height : (info.thumbheight ?? 0)
    };
  }
  return media;
}
