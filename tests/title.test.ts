import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InputError } from '../src/errors.js';
import { filePage, parseFile } from '../src/title.js';

const COMMONS = 'commons.wikimedia.org';

test('reads the same file from every way to write it', () => {
  const name = 'File:Tour Eiffel, 2019 (1).jpg';
  for (const input of [
    'File:Tour Eiffel, 2019 (1).jpg',
    'file:tour_Eiffel,_2019_(1).jpg',
    ' Tour Eiffel, 2019 (1).jpg ',
    'Image:Tour Eiffel, 2019 (1).jpg',
    'Fichier : Tour Eiffel, 2019 (1).jpg',
    'ملف:Tour Eiffel, 2019 (1).jpg',
    'File:Tour_Eiffel%2C_2019_%281%29.jpg',
    'https://commons.wikimedia.org/wiki/File:Tour_Eiffel,_2019_(1).jpg',
    'http://commons.m.wikimedia.org/wiki/File:Tour_Eiffel%2C_2019_%281%29.jpg?uselang=fr#file',
    'commons.wikimedia.org/wiki/File:Tour_Eiffel,_2019_(1).jpg',
    '//commons.wikimedia.org/wiki/File:Tour_Eiffel,_2019_(1).jpg',
    'https://commons.wikimedia.org/w/index.php?title=File:Tour_Eiffel,_2019_(1).jpg&action=history',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Tour_Eiffel,_2019_(1).jpg?width=300',
    'https://commons.wikimedia.org/wiki/Special:Redirect/file/Tour_Eiffel,_2019_(1).jpg',
    'https://commons.wikimedia.org/wiki/Special:FilePath/File:Tour_Eiffel,_2019_(1).jpg',
    'https://commons.wikimedia.org/w/index.php?title=Special:Redirect/file/Tour_Eiffel,_2019_(1).jpg&width=300',
    'https://commons.wikimedia.org/wiki/Category:Towers#/media/File:Tour_Eiffel,_2019_(1).jpg',
    'https://upload.wikimedia.org/wikipedia/commons/a/a8/Tour_Eiffel%2C_2019_%281%29.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel%2C_2019_%281%29.jpg/330px-Tour_Eiffel%2C_2019_%281%29.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel%2C_2019_%281%29.jpg/330px-x.jpg?utm_source=commons',
    'https://upload.wikimedia.org/wikipedia/commons/archive/a/a8/20190102030405%21Tour_Eiffel%2C_2019_%281%29.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/archive/a/a8/20190102030405%21Tour_Eiffel%2C_2019_%281%29.jpg/120px-x.jpg'
  ]) {
    assert.deepEqual(parseFile(input), { wiki: COMMONS, title: name }, input);
  }
  assert.equal(parseFile('https://upload.wikimedia.org/wikipedia/commons/transcoded/a/ab/Sea.webm/Sea.webm.480p.vp9.webm').title, 'File:Sea.webm');
  assert.equal(parseFile('File:éclair.jpg').title, 'File:Éclair.jpg');
  // Georgian letters have capitals in Unicode, but MediaWiki does not use them.
  assert.equal(parseFile('File:მეტეხის ეკლესია.jpg').title, 'File:მეტეხის ეკლესია.jpg');
});

test('keeps the wiki of an address, because that wiki can have files of its own', () => {
  assert.deepEqual(parseFile('https://en.wikipedia.org/wiki/Algiers#/media/File:Casbah.jpg'), { wiki: 'en.wikipedia.org', title: 'File:Casbah.jpg' });
  assert.deepEqual(parseFile('https://ar.m.wikipedia.org/wiki/%D9%85%D9%84%D9%81:Casbah.jpg'), { wiki: 'ar.wikipedia.org', title: 'File:Casbah.jpg' });
  assert.deepEqual(parseFile('https://xx.wikipedia.org/wiki/Page#/media/Unknownword:Casbah.jpg'), { wiki: 'xx.wikipedia.org', title: 'Unknownword:Casbah.jpg' });
  assert.deepEqual(parseFile('https://ca.wikipedia.org/wiki/Fitxer:Casbah.jpg'), { wiki: 'ca.wikipedia.org', title: 'Fitxer:Casbah.jpg' });
  assert.deepEqual(parseFile('https://www.wikidata.org/wiki/File:Casbah.jpg'), { wiki: 'www.wikidata.org', title: 'File:Casbah.jpg' });
});

test('refuses what is not a file of Commons, and says why', () => {
  const cases: [unknown, RegExp][] = [
    ['', /Give the name/],
    [undefined, /Give the name/],
    [42, /Give the name/],
    ['Eiffel Tower', /file extension/],
    ['File:A|B.jpg', /character/],
    ['File:A\u0007B.jpg', /character/],
    ['File:<b>.jpg', /character/],
    ['File:', /file extension/],
    [`File:${'é'.repeat(130)}.jpg`, /too long/],
    ['File:100%.jpg%zz%41', /not followed by a valid code/],
    ['https://example.com/a.jpg', /not an address of Wikimedia/],
    ['https://commons.wikimedia.org.evil.example/wiki/File:A.jpg', /not an address of Wikimedia/],
    ['https://evil.example/upload.wikimedia.org/wikipedia/commons/a/ab/A.jpg', /not an address of Wikimedia/],
    ['https://commons.wikimedia.org/wiki/Category:Towers', /page, not a file/],
    ['https://en.wikipedia.org/wiki/Eiffel_Tower', /page, not a file/],
    ['https://commons.wikimedia.org/', /not the address of a file/],
    ['https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg', /stored on en, not on Wikimedia Commons/],
    ['https://upload.wikimedia.org/wikipedia/commons/a/A.jpg', /not the address of a file/],
    ['https://[', /not a valid address/]
  ];
  for (const [input, message] of cases) {
    assert.throws(() => parseFile(input as string), (error) => error instanceof InputError && message.test(error.message), String(input));
  }
});

test('writes the address of the page of a file without characters that end a link', () => {
  assert.equal(filePage('File:Tour Eiffel, "2019" (1)*.jpg'), 'https://commons.wikimedia.org/wiki/File:Tour_Eiffel,_%222019%22_%281%29%2A.jpg');
  assert.equal(filePage('File:قصبة الجزائر.jpg'), `https://commons.wikimedia.org/wiki/File:${encodeURIComponent('قصبة_الجزائر')}.jpg`);
  for (const title of ['File:A & B?.jpg', "File:It's 100%.jpg", 'File:سوق.jpg', 'File:A+B.jpg']) {
    assert.equal(parseFile(filePage(title)).title, title);
  }
});
