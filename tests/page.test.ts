import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonsClient } from '../src/client.js';
import { readCredit } from '../src/credit.js';
import { creditLine, type CreditFormat, type CreditLanguage } from '../src/format.js';
import { checkPage, findCommonsImages, type MissingPart } from '../src/page.js';
import { apiPage, commonsWith, USER_AGENT } from './helpers.js';

const IMG = '<img src="https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Old_mill.jpg/330px-Old_mill.jpg" alt="by Amina B., CC BY-SA 4.0">';
const SOURCE = 'https://commons.wikimedia.org/wiki/File:Old_mill.jpg';
const LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/';

const check = (html: string, fields: Record<string, string | undefined> = {}, files?: string[]) =>
  checkPage(new CommonsClient({ userAgent: USER_AGENT, fetch: commonsWith(apiPage(fields)).fetch }), html, files ? { files } : {});

const missing = async (html: string, fields: Record<string, string | undefined> = {}): Promise<MissingPart[] | undefined> =>
  (await check(IMG + html, fields)).images[0]?.missing;

test('finds the images of Commons on a page, each one once', () => {
  const html = `
    <img src="//upload.wikimedia.org/wikipedia/commons/a/ab/One.jpg">
    <a href="https://commons.wikimedia.org/wiki/File:Not_shown.jpg">link</a>
    <img src=data:image/gif;base64,xx data-src="https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Two%2C_b.jpg/250px-Two%2C_b.jpg">
    <picture><source srcset="https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Three,_c.jpg/330px-x.jpg 1x, https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Three,_c.jpg/500px-x.jpg 1.5x,https://upload.wikimedia.org/wikipedia/commons/a/ab/One.jpg 2x"></picture>
    <div style="background: url('https://upload.wikimedia.org/wikipedia/commons/a/ab/Four.png')"></div>
    <video poster="https://upload.wikimedia.org/wikipedia/commons/a/ab/Five.webm"></video>
    <img src="https://commons.wikimedia.org/wiki/Special:FilePath/Six.svg?width=20">
    <img src="https://commons.wikimedia.org/w/index.php?title=Special:Redirect/file/Seven.jpg&amp;width=300">
    <img src="//commons.wikimedia.org/wiki/Special:FilePath/File:Eight.jpg">
    <div style='background:url("https://upload.wikimedia.org/wikipedia/commons/a/ab/Nine_(2).jpg")'></div>
    <img src="https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg">
    <img src="https://upload.wikimedia.org/math/a/b/c/abc.png"><img src="/local.jpg"><img src="https://example.com/upload.wikimedia.org/a.jpg">
    <div hidden><img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Hidden.jpg"></div>
    <!-- <img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Comment.jpg"> -->`;
  assert.deepEqual(findCommonsImages(html), {
    files: ['File:One.jpg', 'File:Two, b.jpg', 'File:Three, c.jpg', 'File:Four.png', 'File:Five.webm', 'File:Six.svg', 'File:Seven.jpg', 'File:Eight.jpg', 'File:Nine (2).jpg'],
    notOnCommons: ['https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg', 'https://upload.wikimedia.org/math/a/b/c/abc.png']
  });
});

test('accepts every credit that nisba writes', async () => {
  const cases: Record<string, string | undefined>[] = [
    {},
    { Attribution: '© Superbass / CC BY-SA 4.0 (via Wikimedia Commons)' },
    { Attribution: 'Old mill by Amina & co.' },
    { Artist: 'Unknown author' },
    { Artist: '李四' },
    { LicenseShortName: 'Attribution', License: undefined, LicenseUrl: undefined },
    { LicenseShortName: 'FAL', License: undefined, LicenseUrl: 'http://artlibre.org/licence/lal/en' },
    { LicenseShortName: 'CC BY-SA 3.0 de', License: 'cc-by-sa-3.0-de', LicenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en', Attribution: 'Bundesarchiv, Bild 1 / CC-BY-SA 3.0' }
  ];
  for (const fields of cases) {
    for (const format of ['html', 'text'] as CreditFormat[]) {
      for (const language of ['en', 'ar', 'fr'] as CreditLanguage[]) {
        const line = creditLine(readCredit(apiPage(fields)), { format, language });
        const html = format === 'html' ? line : line.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
        const result = await check(`${IMG}<figcaption>${html}</figcaption>`, fields);
        assert.deepEqual(result.images[0]?.missing, [], line);
        assert.equal(result.ok, true);
      }
    }
  }
});

test('names each part that is missing', async () => {
  const author = 'Photo by AMINA b ';
  const license = `<a href="${LICENSE}deed.fr">licence</a>`;
  const source = `<a href="${SOURCE}?uselang=ar">source</a>`;
  assert.deepEqual(await missing(''), ['author', 'license', 'source-link']);
  assert.deepEqual(await missing(author + license + source), []);
  assert.deepEqual(await missing(license + source), ['author']);
  assert.deepEqual(await missing(author + source), ['license']);
  assert.deepEqual(await missing(`${author} CC-BY-SA 4.0 ${source}`), ['license-link']);
  assert.deepEqual(await missing(`${author} Creative Commons Attribution-ShareAlike 4.0 ${source}`), ['license-link']);
  assert.deepEqual(await missing(author + license), ['source-link']);
  assert.deepEqual(await missing(`${author}<a href="//creativecommons.org/licenses/by-sa/4.0/deed.pt_BR">x</a>${source}`), []);
  // What "Use this file" on Commons gives.
  assert.deepEqual(await missing(`By Amina B. - Own work, <a href="${LICENSE}" title="x">CC BY-SA 4.0</a>, https://commons.wikimedia.org/w/index.php?curid=12345`), []);
  assert.deepEqual(await missing(`${author}${license}https://commons.wikimedia.org/w/index.php?curid=1234`), ['source-link']);
  assert.deepEqual(await missing(`${author}${license}<a href="https://ca.wikipedia.org/wiki/Fitxer:Old_mill.jpg">x</a>`), []);
  // The page of the file on a Wikipedia shows the same credit. The image alone does not.
  assert.deepEqual(await missing(`${author}${license}<a href="https://fr.wikipedia.org/wiki/Fichier:Old_mill.jpg">x</a>`), []);
  assert.deepEqual(await missing(`${author}${license}<a href="https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_mill.jpg">x</a>`), ['source-link']);
});

test('accepts the usual short forms of a name, and wants every name of a list', async () => {
  const rest = `<a href="${LICENSE}">l</a><a href="${SOURCE}">s</a>`;
  const cases: [string, string, boolean][] = [
    ['Hisashi from Tokyo, Japan', 'Photo: Hisashi', true],
    ['Alice Aalto; Vector: Bob Brown', 'Alice Aalto and Bob Brown', true],
    ['Alice Aalto; Vector: Bob Brown', 'Alice Aalto', false],
    ['File:Old mill at dawn.jpg: Alice Aalto; derivative work: Bob Brown', 'Alice Aalto / Bob Brown', true],
    ['The original uploader was VD64992 at English Wikipedia.', 'by VD64992', true],
    ['Al from Rome', 'Al', false],
    ['多多 from Taipei', '攝影：多多。', true]
  ];
  for (const [artist, shown, found] of cases) {
    assert.deepEqual(await missing(`${shown} ${rest}`, { Artist: artist }), found ? [] : ['author'], `${artist} / ${shown}`);
  }
});

test('sees images after an element without an end tag', async () => {
  for (const html of ['<ul><li hidden>a<li>b</ul>', '<p hidden>a<p>b', '<div><p style="display:none">a</div>']) {
    assert.deepEqual((await check(html + IMG)).images.length, 1, html);
  }
});

test('does not accept a credit that a reader cannot see, or that names somebody else', async () => {
  const rest = `<a href="${LICENSE}">l</a><a href="${SOURCE}">s</a>`;
  for (const html of ['<p style="display:none">Amina B.</p>', '<!-- Amina B. -->', '<script>"Amina B."</script>', 'Amina Baker', 'Mamina B.', '<title>Amina B.</title>']) {
    assert.deepEqual(await missing(html + rest), ['author'], html);
  }
  assert.deepEqual(await missing(`Amina B.<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a><a href="${SOURCE}">s</a>`), ['license']);
  assert.deepEqual(await missing(`Amina B.<a href="${LICENSE}">l</a><a href="https://commons.wikimedia.org/wiki/File:Other.jpg">s</a>`), ['source-link']);
});

test('takes time that grows with the size of a page and not with what it links to', async () => {
  const deed = 'https://creativecommons.org/licenses/by/3.0/deed';
  const pages = [
    `<a href="${deed}${'-a'.repeat(100_000)}!">x</a>`,
    `<a href="https://example.com/${'/'.repeat(200_000)}a">x</a>`,
    `https://example.com/${').'.repeat(100_000)}a`,
    `<img srcset="a${','.repeat(200_000)}b">`,
    '<a href="https://commons.wikimedia.org/wiki/File:Other.jpg">x</a>'.repeat(5_000)
  ];
  for (const html of pages) {
    const start = performance.now();
    await check(IMG + html);
    const ms = performance.now() - start;
    assert.ok(ms < 3_000, `${html.slice(0, 60)} took ${Math.round(ms)} ms`);
  }
});

test('needs no credit where the licence asks for none', async () => {
  const result = await check(IMG, { LicenseShortName: 'CC0', License: 'cc0', LicenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en', AttributionRequired: 'false' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.images[0]?.missing, []);
});

test('does not pass a file that is not free, not on Commons, or gone', async () => {
  const credited = `${IMG}Amina B.<a href="${LICENSE}">l</a><a href="${SOURCE}">s</a>`;
  assert.equal((await check(credited)).ok, true);
  assert.equal((await check(credited, { NonFree: 'true' })).ok, false);
  const local = await check(`${credited}<img src="https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg">`);
  assert.equal(local.ok, false);
  assert.deepEqual(local.notOnCommons, ['https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg']);
  const gone = await check(`${credited}<img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Gone.jpg">`);
  assert.equal(gone.ok, false);
  assert.deepEqual(gone.errors.map((e) => e.file), ['File:Gone.jpg']);
});

test('checks the files that you name, and none twice', async () => {
  const result = await check('<img src="/copies/mill.jpg">', {}, ['Old mill.jpg', SOURCE]);
  assert.deepEqual(result.images.map((i) => [i.file, i.missing.length]), [['File:Old mill.jpg', 3]]);
  assert.deepEqual(await check('<p>No image</p>'), { ok: true, images: [], notOnCommons: [], errors: [] });
  await assert.rejects(check(undefined as never), /HTML of the page/);
});
