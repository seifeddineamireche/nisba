import assert from 'node:assert/strict';
import { test } from 'node:test';
import { licenseKey, readLicense, type LicenseFields } from '../src/license.js';

const read = (name: string, code = '', url?: string, copyrighted = 'True') =>
  readLicense({ name, code, url, copyrighted } satisfies LicenseFields);

test('reads the Creative Commons licences, with one address for each', () => {
  const cases: [string, string, string | undefined, string, string][] = [
    ['CC BY-SA 4.0', 'cc-by-sa-4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'CC BY-SA 4.0', 'by-sa/4.0/'],
    ['CC BY 2.0', 'cc-by-2.0', 'http://creativecommons.org/licenses/by/2.0/', 'CC BY 2.0', 'by/2.0/'],
    ['CC BY-SA 3.0 de', 'cc-by-sa-3.0-de', 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en', 'CC BY-SA 3.0 DE', 'by-sa/3.0/de/'],
    ['CC BY-SA 3.0 igo', '', 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en', 'CC BY-SA 3.0 IGO', 'by-sa/3.0/igo/'],
    ['', 'cc-by-2.5', undefined, 'CC BY 2.5', 'by/2.5/'],
    ['', '', 'https://creativecommons.org/licenses/by/4.0/legalcode.ar', 'CC BY 4.0', 'by/4.0/']
  ];
  for (const [name, code, url, expected, path] of cases) {
    const license = read(name, code, url);
    assert.equal(license?.name, expected);
    assert.equal(license?.url, `https://creativecommons.org/licenses/${path}`);
    assert.equal(license?.shareAlike, path.startsWith('by-sa'));
  }
  assert.equal(read('CC BY-SA 3.0')?.version, '3.0');
});

test('gives no licence when the fields contradict each other', () => {
  assert.equal(read('CC BY 4.0', 'cc-by-sa-4.0'), undefined);
  assert.equal(read('CC BY 4.0', 'cc-by-4.0', 'https://creativecommons.org/licenses/by/3.0'), undefined);
  assert.equal(read('CC BY-SA 3.0 de', '', 'https://creativecommons.org/licenses/by-sa/3.0/fr/'), undefined);
  assert.equal(read('GFDL', 'cc-by-sa-3.0'), undefined);
  assert.equal(read('Something', '', 'https://creativecommons.org/publicdomain/zero/1.0/'), undefined);
  assert.equal(read('Public domain', 'pd', undefined, 'True'), undefined);
  assert.equal(read(''), undefined);
});

test('reads the other licences that Commons accepts', () => {
  assert.deepEqual(read('CC0', 'cc0', 'http://creativecommons.org/publicdomain/zero/1.0/deed.en'), {
    kind: 'cc0', name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', version: '1.0', shareAlike: false
  });
  assert.deepEqual(read('Public domain', 'pd', undefined, 'False'), { kind: 'public-domain', name: 'Public domain', shareAlike: false });
  assert.deepEqual(read('Attribution'), { kind: 'attribution', name: 'Attribution', shareAlike: false });
  assert.deepEqual(read('FAL', '', 'http://artlibre.org/licence/lal/en'), { kind: 'other', name: 'FAL', shareAlike: true, url: 'http://artlibre.org/licence/lal/en' });
  assert.equal(read('GFDL 1.2')?.shareAlike, true);
  assert.equal(read('OGL 3')?.shareAlike, false);
});

test('knows that two addresses are of the same licence', () => {
  const same = ['https://creativecommons.org/licenses/by-sa/3.0/de/', 'http://www.creativecommons.org/licenses/by-sa/3.0/de/deed.ar', 'https://creativecommons.org/licenses/by-sa/3.0/de/legalcode'];
  assert.equal(new Set(same.map(licenseKey)).size, 1);
  for (const end of ['', '/', '/deed', '/deed/', '/deed.en', '/deed.zh-hans', '/deed.pt_BR', '/legalcode', '/legalcode.txt', '/?ref=x', '/#top']) {
    assert.equal(licenseKey(`https://creativecommons.org/licenses/by/4.0${end}`), 'cc-by-4.0', end);
  }
  assert.notEqual(licenseKey('https://creativecommons.org/licenses/by-sa/3.0/'), licenseKey(same[0] ?? ''));
  assert.notEqual(licenseKey('https://creativecommons.org/licenses/by-nc-sa/3.0/'), licenseKey('https://creativecommons.org/licenses/by-sa/3.0/'));
  assert.equal(licenseKey('http://artlibre.org/licence/lal/en/'), licenseKey('https://www.artlibre.org/licence/lal/en#top'));
});
