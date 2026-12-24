import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCredit, type Credit } from '../src/credit.js';
import { apiPage } from './helpers.js';

const read = (fields: Record<string, string | undefined> = {}, title?: string): Credit => readCredit(apiPage(fields, title));
const codes = (notices: { code: string }[]): string[] => notices.map((n) => n.code);

test('reads a photo', () => {
  assert.deepEqual(read(), {
    file: 'File:Old mill.jpg',
    title: 'Old mill',
    page: 'https://commons.wikimedia.org/wiki/File:Old_mill.jpg',
    pageId: 12345,
    author: { name: 'Amina B.', known: true, url: 'https://commons.wikimedia.org/wiki/User:Amina' },
    license: {
      kind: 'cc-by-sa',
      name: 'CC BY-SA 4.0',
      url: 'https://creativecommons.org/licenses/by-sa/4.0/',
      version: '4.0',
      shareAlike: true
    },
    creditRequired: true,
    restrictions: [],
    problems: [],
    warnings: [],
    media: {
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_mill.jpg',
      mime: 'image/jpeg',
      width: 4000,
      height: 3000,
      size: 123456
    }
  });
});

test('takes the title from the file name when the title is HTML in several languages', () => {
  assert.equal(read({ ObjectName: '<div class="fn"><div lang="en">The Blue Marble</div></div>' }, 'File:The Earth.v2.jpg').title, 'The Earth.v2');
  assert.equal(read({ ObjectName: undefined }).title, 'Old mill');
  assert.equal(read({ ObjectName: 'Cats &amp; dogs' }).title, 'Cats & dogs');
});

test('says when the author is not known', () => {
  for (const name of ['Unknown author<span style="display: none;">Unknown author</span>', 'Anonymous', 'unknown', 'Unidentified photographer', 'n/a', '?', 'Author not known.', 'Unbekannt', 'Auteur inconnu', 'Неизвестный автор', 'المؤلف غير معروف', '不明']) {
    const credit = read({ Artist: name });
    assert.equal(credit.author?.known, false, name);
    assert.equal(credit.author?.url, undefined);
    assert.deepEqual(codes(credit.warnings), ['author-unknown']);
    assert.deepEqual(credit.problems, []);
  }
  for (const name of ['Anonymous Architects', 'Unknown Pleasures Ltd', 'None Such', 'Bitte Andersson', 'I Made Wijaya', 'jane@email.com', 'Google', 'Selfridge', 'Owney Work', 'Ian']) assert.equal(read({ Artist: name }).author?.known, true, name);
});

test('does not guess an author that is missing or that is a letter to the reader', () => {
  assert.deepEqual(codes(read({ Artist: undefined }).problems), ['author-missing']);
  assert.deepEqual(codes(read({ Artist: '<span style="display:none">x</span>' }).problems), ['author-missing']);
  for (const letter of [
    'I would appreciate being notified if you use my work outside Wikimedia.',
    'Watchduck You can name the author as "T. Piesk", "Tilman Piesk" or "Watchduck".',
    'This illustration was made by Rašo. An email to would be appreciated too.',
    '[[:w:|]]',
    'own work',
    'Own photograph by uploader.',
    'Self',
    'me',
    'See below',
    '[1]',
    'Eigenes Werk',
    'Trabajo propio',
    'derivative work:',
    'Photo by',
    'Bitte nennen Sie meinen Namen',
    'x'.repeat(201)
  ]) {
    const credit = read({ Artist: letter });
    assert.deepEqual(codes(credit.problems), ['author-unclear'], letter);
    assert.equal(credit.author, undefined);
  }
  // Without a duty to credit, a missing author is no problem.
  const free = { LicenseShortName: 'Public domain', License: 'pd', LicenseUrl: undefined, Copyrighted: 'False', AttributionRequired: 'false' };
  assert.deepEqual(read({ ...free, Artist: undefined }).problems, []);
  assert.deepEqual(read({ ...free, Artist: 'Unknown author' }).warnings, []);
});

test('names the uploader when Commons does, and warns about it', () => {
  const name = '<a href="https://en.wikipedia.org/wiki/User:VD64992">VD64992</a>';
  const sentence = `<p>The original uploader was ${name} at <a href="https://en.wikipedia.org/wiki/">English Wikipedia</a>.. </p>`;
  const assumed = '<span class="error">No machine-readable author provided. <a href="//commons.wikimedia.org/wiki/User:Urban~commonswiki">Urban~commonswiki</a> assumed (based on copyright claims).</span>,';
  for (const [artist, expected] of [
    [sentence, 'VD64992 at English Wikipedia'],
    [`${sentence} VD64992`, 'VD64992 at English Wikipedia'],
    [assumed, 'Urban~commonswiki']
  ] as const) {
    const credit = read({ Artist: artist });
    assert.deepEqual(credit.author, { name: expected, known: true });
    assert.deepEqual(codes(credit.warnings), ['author-assumed']);
  }
});

test('keeps the credit that the author asks for', () => {
  const bundesarchiv = read({ Artist: 'Unknown author', Attribution: 'Bundesarchiv, Bild 195-1963 / CC-BY-SA 3.0' });
  assert.equal(bundesarchiv.requestedCredit, 'Bundesarchiv, Bild 195-1963 / CC-BY-SA 3.0');
  assert.deepEqual(bundesarchiv.warnings, []);
  assert.deepEqual(read({ Artist: undefined, Attribution: 'Auckland Museum' }).problems, []);
  // The same words as the author are not a special wish.
  assert.equal(read({ Attribution: 'Amina B.' }).requestedCredit, undefined);
  // Two Chinese characters are a name. Two Latin letters are a mistake in the template.
  assert.equal(read({ Attribution: '李四' }).requestedCredit, '李四');
  for (const value of ['pl', '...', 'yes', 'Own work', '{{{attribution}}}', 'CC BY-SA 4.0', 'CC-BY-SA 4.0 via Wikimedia Commons', 'Please send me an e-mail first']) {
    const credit = read({ Attribution: value });
    assert.equal(credit.requestedCredit, undefined, value);
    assert.equal(credit.author?.name, 'Amina B.');
    assert.deepEqual(codes(credit.warnings), ['requested-credit-unclear'], value);
  }
});

test('knows which files need a credit', () => {
  const required = (name: string, value: string | undefined, rest: Record<string, string | undefined> = {}): boolean =>
    read({ LicenseShortName: name, License: undefined, LicenseUrl: undefined, AttributionRequired: value, ...rest }).creditRequired;
  assert.equal(required('CC BY 4.0', 'false'), true);
  assert.equal(required('Attribution', undefined), true);
  assert.equal(required('CC0', 'false'), false);
  assert.equal(required('Public domain', undefined, { Copyrighted: 'False' }), false);
  assert.equal(required('Public domain', 'true', { Copyrighted: 'False' }), true);
  assert.equal(required('Copyrighted free use', 'false'), false);
  assert.equal(required('Some new licence', undefined), true);
});

test('refuses files that are not free or whose licence is not clear', () => {
  assert.deepEqual(codes(read({ NonFree: 'true' }).problems), ['non-free']);
  assert.equal(read({ NonFree: 'true' }).license, undefined);
  assert.deepEqual(codes(read({ LicenseShortName: 'CC BY-NC 4.0', License: undefined, LicenseUrl: undefined }).problems), ['non-free']);
  assert.deepEqual(codes(read({ LicenseShortName: undefined, License: undefined, LicenseUrl: undefined }).problems), ['license-unknown']);
  const contradiction = read({ License: 'cc-by-3.0' });
  assert.deepEqual(codes(contradiction.problems), ['license-unknown']);
  assert.match(contradiction.problems[0]?.message ?? '', /"CC BY-SA 4\.0"/);
  assert.deepEqual(codes(readCredit({ title: 'File:X.jpg', imageinfo: [{}] }).problems), ['license-unknown', 'author-missing']);
});

test('warns about what a credit does not solve', () => {
  assert.deepEqual(codes(read({ DeletionReason: 'copyright' }).warnings), ['deletion-requested']);
  const logo = read({ Restrictions: 'trademarked|personality|trademarked|new-kind' });
  assert.deepEqual(logo.restrictions, ['trademarked', 'personality', 'new-kind']);
  assert.deepEqual(codes(logo.warnings), ['restriction', 'restriction', 'restriction']);
  assert.match(logo.warnings[0]?.message ?? '', /trademark/);
  const other = (name: string): string[] => codes(read({ LicenseShortName: name, License: undefined, LicenseUrl: undefined }).warnings);
  assert.deepEqual(other('GFDL 1.2'), ['license-terms']);
  assert.deepEqual(other('Attribution'), ['license-terms']);
  assert.deepEqual(other('FAL'), []);
});

test('survives fields of the wrong type and of any size', () => {
  const page = apiPage();
  const info = page.imageinfo?.[0];
  assert.ok(info);
  info.extmetadata = { Artist: { value: 5 }, LicenseShortName: { value: 'CC0' }, Restrictions: { value: ['a', 'b'] }, ObjectName: { value: null }, NonFree: undefined };
  const credit = readCredit(page);
  assert.equal(credit.author, undefined);
  assert.deepEqual(credit.restrictions, ['a', 'b']);
  assert.equal(credit.title, 'Old mill');
  assert.deepEqual(codes(read({ Artist: 'x'.repeat(5_000_000) }).problems), ['author-missing']);
});
