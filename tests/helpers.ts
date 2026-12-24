import type { ApiPage } from '../src/credit.js';

export const USER_AGENT = 'nisba-tests/1.0 (https://example.com/contact)';

/** The metadata of a photo under CC BY-SA 4.0, as Commons sends it. */
export const PHOTO: Readonly<Record<string, string>> = {
  ObjectName: 'Old mill',
  Artist: '<a href="//commons.wikimedia.org/wiki/User:Amina" title="User:Amina">Amina B.</a>',
  LicenseShortName: 'CC BY-SA 4.0',
  License: 'cc-by-sa-4.0',
  LicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  AttributionRequired: 'true',
  Copyrighted: 'True',
  Restrictions: ''
};

/** A page of the MediaWiki answer. A field that is `undefined` is left out. */
export function apiPage(fields: Record<string, string | undefined> = {}, title = 'File:Old mill.jpg'): ApiPage {
  const extmetadata: Record<string, { value: string }> = {};
  for (const [name, value] of Object.entries({ ...PHOTO, ...fields })) if (value !== undefined) extmetadata[name] = { value };
  const name = encodeURIComponent(title.replace(/^File:/, '').replaceAll(' ', '_'));
  return {
    title,
    pageid: 12345,
    imagerepository: 'local',
    imageinfo: [
      {
        url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${name}`,
        mime: 'image/jpeg',
        width: 4000,
        height: 3000,
        size: 123456,
        extmetadata
      }
    ]
  };
}

export interface Call {
  url: URL;
  headers: Headers;
}

/** A stand-in for `fetch` that answers from memory and remembers what it was asked. */
export function stubFetch(answer: (url: URL, call: number) => Response | Promise<Response>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push({ url, headers: new Headers(init?.headers) });
      return answer(url, calls.length);
    }
  };
}

export function json(value: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' }, ...init });
}

/** A Commons that has these files, and answers for every other name that it is missing. */
export function commonsWith(...pages: ApiPage[]): { fetch: typeof fetch; calls: Call[] } {
  const byTitle = new Map(pages.map((page) => [page.title, page]));
  return stubFetch((url) => {
    const titles = (url.searchParams.get('titles') ?? '').split('|');
    return json({ query: { pages: titles.map((title) => byTitle.get(title) ?? { title, missing: true }) } });
  });
}
