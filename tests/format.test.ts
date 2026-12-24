import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCredit, type Credit } from '../src/credit.js';
import { CreditError, InputError } from '../src/errors.js';
import { creditLine } from '../src/format.js';
import { apiPage } from './helpers.js';

const read = (fields: Record<string, string | undefined> = {}, title?: string): Credit => readCredit(apiPage(fields, title));
const PAGE = 'https://commons.wikimedia.org/wiki/File:Old_mill.jpg';
const BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/';
const V3 = { LicenseShortName: 'CC BY 3.0', License: 'cc-by-3.0', LicenseUrl: 'https://creativecommons.org/licenses/by/3.0' };
const PD = { LicenseShortName: 'Public domain', License: 'pd', LicenseUrl: undefined, Copyrighted: 'False', AttributionRequired: 'false' };

test('writes a credit in each format', () => {
  const credit = read();
  assert.equal(creditLine(credit), `"Old mill" by Amina B., CC BY-SA 4.0 (${BY_SA}), via Wikimedia Commons (${PAGE})`);
  assert.equal(
    creditLine(credit, { format: 'html' }),
    `"<a href="${PAGE}"><bdi>Old mill</bdi></a>" by <a href="https://commons.wikimedia.org/wiki/User:Amina"><bdi>Amina B.</bdi></a>, <a href="${BY_SA}">CC BY-SA 4.0</a>, via Wikimedia Commons`
  );
  assert.equal(
    creditLine(credit, { format: 'markdown' }),
    `"[Old mill](${PAGE})" by [Amina B.](https://commons.wikimedia.org/wiki/User:Amina), [CC BY-SA 4.0](${BY_SA}), via Wikimedia Commons`
  );
});

test('writes a credit in each language', () => {
  const credit = read({}, 'File:Old mill.jpg');
  assert.equal(creditLine(credit, { language: 'ar' }), `«Old mill»، من عمل Amina B.، CC BY-SA 4.0 (${BY_SA})، عبر ويكيميديا كومنز (${PAGE})`);
  assert.equal(creditLine(credit, { language: 'fr' }), `« Old mill » par Amina B., CC BY-SA 4.0 (${BY_SA}), via Wikimedia Commons (${PAGE})`);
  const old = read({ ...PD, Artist: 'Unknown author' });
  assert.equal(creditLine(old), `"Old mill", unknown author, public domain, via Wikimedia Commons (${PAGE})`);
  assert.equal(creditLine(old, { language: 'ar' }), `«Old mill»، المؤلف غير معروف، ملكية عامة، عبر ويكيميديا كومنز (${PAGE})`);
  assert.equal(creditLine(old, { language: 'fr' }), `« Old mill », auteur inconnu, domaine public, via Wikimedia Commons (${PAGE})`);
  assert.equal(creditLine(read({ ...PD, Artist: undefined })), `"Old mill", public domain, via Wikimedia Commons (${PAGE})`);
});

test('says what was changed', () => {
  assert.match(creditLine(read(), { changes: ' cropped\n' }), /\), changes: cropped$/);
  assert.match(creditLine(read(), { changes: 'قص', language: 'ar', format: 'html' }), /، التعديلات: <bdi>قص<\/bdi>$/);
});

test('leaves the title out only where the licence allows it', () => {
  assert.equal(creditLine(read(), { title: false }), `Amina B., CC BY-SA 4.0 (${BY_SA}), via Wikimedia Commons (${PAGE})`);
  assert.match(creditLine(read(), { title: false, format: 'html' }), new RegExp(`via <a href="${PAGE}">Wikimedia Commons</a>$`));
  assert.match(creditLine(read(V3), { title: false }), /^"Old mill" by /);
  assert.equal(creditLine(read({ ...PD, Artist: undefined }), { title: false }), `public domain, via Wikimedia Commons (${PAGE})`);
});

test('uses the words of the author and does not say the same thing twice', () => {
  assert.equal(
    creditLine(read({ Attribution: '© Superbass / CC BY-SA 4.0 (via Wikimedia Commons)' })),
    `"Old mill", © Superbass / CC BY-SA 4.0 (via Wikimedia Commons), ${BY_SA}, ${PAGE}`
  );
  assert.equal(
    creditLine(read({ Attribution: '© Superbass / CC BY-SA 4.0 (via Wikimedia Commons)' }), { format: 'html', title: false }),
    `<bdi>© Superbass / </bdi><a href="${BY_SA}">CC BY-SA 4.0</a><bdi> (via Wikimedia Commons)</bdi>, <a href="${PAGE}">Wikimedia Commons</a>`
  );
  const de = { LicenseShortName: 'CC BY-SA 3.0 de', License: 'cc-by-sa-3.0-de', LicenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en' };
  assert.equal(
    creditLine(read({ ...de, Artist: 'Unknown author', Attribution: 'Bundesarchiv, Bild 195-1963 / CC-BY-SA 3.0' })),
    `"Old mill", Bundesarchiv, Bild 195-1963 / CC-BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/de/, via Wikimedia Commons (${PAGE})`
  );
  // Another version of the licence is not the licence.
  assert.match(creditLine(read({ Attribution: 'Foto: Amina / CC BY-SA 4.05' })), /4\.05, CC BY-SA 4\.0 \(/);
  assert.match(creditLine(read({ Attribution: 'Foto: Amina / CC BY-SA 3.0' })), /3\.0, CC BY-SA 4\.0 \(/);
});

test('does not repeat a title that the author asks for', () => {
  const geograph = read({ ObjectName: undefined, Attribution: '<i>Newport : west side of Caerleon Road</i> by Jaggery' }, 'File:Newport , west side of Caerleon Road - geograph.org.uk - 1943549.jpg');
  assert.match(creditLine(geograph), /^Newport : west side of Caerleon Road by Jaggery, CC BY-SA 4\.0 \(/);
  assert.match(creditLine(read({ Attribution: 'Old Mill, by the Amina studio' })), /^Old Mill, by the Amina studio, CC/);
  assert.match(creditLine(read({ Attribution: 'Studio Amina: The old mill at dawn, 2019', ObjectName: 'The old mill at dawn' })), /^Studio Amina/);
  // These words are part of a name, or say what every photo is.
  for (const [title, requested] of [['A', 'The Amina studio'], ['Berlin', '© Berlin Partner GmbH'], ['Rose', 'Photo: Ambrose Miller'], ['Photograph of the Eiffel Tower', 'Photograph by Mike Peel']] as const) {
    assert.ok(creditLine(read({ ObjectName: title, Attribution: requested })).startsWith(`"${title}", ${requested}, CC`), title);
  }
  assert.match(creditLine(read({ ObjectName: 'The Old Mill Museum', Artist: 'The Old Mill Museum', Attribution: '© The Old Mill Museum' })), /^"The Old Mill Museum", ©/);
});

test('writes licences without a text, and names every other one', () => {
  const none = { License: undefined, LicenseUrl: undefined };
  assert.equal(creditLine(read({ ...none, LicenseShortName: 'Attribution' })), `"Old mill" by Amina B., via Wikimedia Commons (${PAGE})`);
  assert.equal(creditLine(read({ ...none, LicenseShortName: 'Copyrighted free use' })), `"Old mill" by Amina B., Copyrighted free use, via Wikimedia Commons (${PAGE})`);
  assert.match(creditLine(read({ ...none, LicenseShortName: 'FAL', LicenseUrl: 'http://artlibre.org/licence/lal/en' })), /, FAL \(http:\/\/artlibre\.org\/licence\/lal\/en\), /);
});

test('escapes names, so that they cannot change the page around them', () => {
  const credit = read({
    ObjectName: 'A "B" &lt;img src=x onerror=alert(1)&gt; [c](d) *e*',
    Artist: '<a href="https://example.com/?a=1&amp;b=(2)&quot;x">Eve &lt;script&gt; _x_</a>'
  });
  const html = creditLine(credit, { format: 'html', changes: '<b>' });
  assert.deepEqual([...new Set(html.match(/<\/?[a-z]+/gi))].sort(), ['</a', '</bdi', '<a', '<bdi']);
  assert.ok(html.includes('href="https://example.com/?a=1&amp;b=%282%29%22x"'), html);
  const markdown = creditLine(credit, { format: 'markdown' });
  assert.ok(markdown.includes("A 'B' \\<img src=x onerror=alert(1)\\> \\[c\\](d) \\*e\\*"), markdown);
  assert.ok(markdown.includes('[Eve \\<script\\> \\_x\\_](https://example.com/?a=1&b=%282%29%22x)'), markdown);
  assert.match(creditLine(credit), /^"A 'B' <img/);
  assert.match(creditLine(credit, { language: 'fr' }), /^« A "B" <img/);
});

test('does not begin a list or a heading in Markdown', () => {
  const start = (name: string): string => creditLine(read({ Artist: name }), { format: 'markdown', title: false }).split(',')[0] ?? '';
  assert.equal(start('1. FC Köln'), '1\\. FC Köln');
  assert.equal(start('- dash'), '\\- dash');
  assert.equal(start('#1 Fan'), '\\#1 Fan');
});

test('throws instead of writing a credit that is not correct', () => {
  const missing = read({ Artist: undefined });
  assert.throws(() => creditLine(missing), (error) => {
    assert.ok(error instanceof CreditError);
    assert.equal(error.name, 'CreditError');
    assert.equal(error.credit, missing);
    assert.deepEqual(error.problems.map((p) => p.code), ['author-missing']);
    assert.match(error.message, /No credit line for "File:Old mill\.jpg": It does not say who made it/);
    return true;
  });
  assert.match(creditLine(missing, { author: 'Karim' }), /^"Old mill" by Karim, CC BY-SA 4\.0/);
  // A name does not repair a licence.
  assert.throws(() => creditLine(read({ NonFree: 'true', Artist: undefined }), { author: 'Karim' }), CreditError);
  // A given author replaces the words that the author asked for.
  assert.match(creditLine(read({ Attribution: 'Studio Amina' }), { author: 'Karim' }), /by Karim, /);
});

test('refuses options that it does not know', () => {
  const credit = read();
  for (const options of [{ format: 'xml' }, { language: 'de' }, { language: 'toString' }, { author: ' ' }, { changes: 5 }]) {
    assert.throws(() => creditLine(credit, options as never), InputError, JSON.stringify(options));
  }
});
