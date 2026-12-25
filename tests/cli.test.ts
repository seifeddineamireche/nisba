import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { main, type CliDeps } from '../src/cli.js';
import { VERSION } from '../src/version.js';
import { apiPage, commonsWith, json, stubFetch } from './helpers.js';

interface Run {
  code: number;
  out: string;
  err: string;
}

async function run(args: string[], deps: Partial<CliDeps> = {}): Promise<Run> {
  let out = '';
  let err = '';
  const code = await main(args, {
    stdout: (text) => void (out += text),
    stderr: (text) => void (err += text),
    fetch: commonsWith(apiPage(), apiPage({ Artist: undefined }, 'File:Nobody.jpg'), apiPage({ Restrictions: 'trademarked' }, 'File:Logo.svg')).fetch,
    readFile: async () => PAGE,
    readStdin: async () => PAGE,
    retryDelayMs: 1,
    ...deps
  });
  return { code, out, err };
}

const PAGE = '<img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_mill.jpg">';

test('has the version of the package', async () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  assert.equal(VERSION, version);
  assert.deepEqual(await run(['--version']), { code: 0, out: `${version}\n`, err: '' });
});

test('explains every option in the help', async () => {
  const { code, out } = await run(['-h']);
  assert.equal(code, 0);
  for (const option of ['format', 'lang', 'no-title', 'changes', 'author', 'file', 'user-agent', 'timeout', 'help', 'version']) {
    assert.ok(out.includes(`--${option}`), option);
  }
  for (const line of out.split('\n')) assert.ok(line.length <= 80, line);
});

test('writes one credit per line, and the notes elsewhere', async () => {
  const { code, out, err } = await run(['Old mill.jpg', 'File:Logo.svg', '--no-title', '--changes', 'cropped']);
  assert.equal(code, 0);
  assert.equal(out.split('\n').length, 3);
  assert.match(out, /^Amina B\., CC BY-SA 4\.0 \(.*\), changes: cropped\n/);
  assert.match(err, /^note: File:Logo\.svg: It shows a trademark/);
});

test('exits with 1 when a credit cannot be written, and still writes the others', async () => {
  const { code, out, err } = await run(['Nobody.jpg', 'Gone.jpg', 'Old mill.jpg']);
  assert.equal(code, 1);
  assert.match(out, /^"Old mill" by Amina B\..*\n$/);
  assert.match(err, /No credit line for "File:Nobody\.jpg"[^\n]*\nnisba: Wikimedia Commons has no file named "File:Gone\.jpg"\n$/);
  assert.match((await run(['Nobody.jpg', '--author', 'Karim'])).out, /by Karim/);
});

test('writes JSON', async () => {
  const { code, out } = await run(['Old mill.jpg', 'Gone.jpg', '--format', 'json', '--lang', 'fr']);
  assert.equal(code, 1);
  const [mill, gone] = JSON.parse(out) as { input: string; line: string | null; error: string | null; credit: { file: string } | null }[];
  assert.match(mill?.line ?? '', /^« Old mill » par Amina B\./);
  assert.equal(mill?.credit?.file, 'File:Old mill.jpg');
  assert.deepEqual([gone?.line, gone?.credit], [null, null]);
  assert.match(gone?.error ?? '', /no file named/);
});

test('checks a page from a file, from stdin and from the web', async () => {
  const asked: string[] = [];
  const commons = commonsWith(apiPage());
  const web: Partial<CliDeps> = {
    readFile: async (path) => (asked.push(path), PAGE),
    fetch: async (input, init) => {
      if (String(input).startsWith('https://blog.example/')) {
        asked.push(`${String(input)} ${new Headers(init?.headers).get('user-agent')?.split('/')[0]}`);
        return new Response(Buffer.from(`${PAGE}<p>caf\xe9`, 'latin1'), { headers: { 'content-type': 'text/html; charset=ISO-8859-1' } });
      }
      return commons.fetch(input, init);
    }
  };
  const { code, out } = await run(['check', 'post.html', '-', 'https://blog.example/post', '--lang', 'ar'], web);
  assert.equal(code, 1);
  assert.deepEqual(asked, ['post.html', 'https://blog.example/post nisba']);
  assert.equal(out.match(/ {2}MISSING {2}File:Old mill\.jpg\n {11}missing: the author, the licence, a link to the file on Commons\n {11}add: «<a href=/g)?.length, 3);
});

test('reports pages that are right, empty or wrong', async () => {
  const good = `${PAGE}Amina B. <a href="https://creativecommons.org/licenses/by-sa/4.0/">x</a><a href="https://commons.wikimedia.org/wiki/File:Old_mill.jpg">y</a>`;
  const page = (html: string): Partial<CliDeps> => ({ readFile: async () => html });
  assert.deepEqual(await run(['check', 'a.html'], page(good)), { code: 0, out: 'a.html\n  ok       File:Old mill.jpg\n', err: '' });
  assert.deepEqual(await run(['check', 'a.html'], page('<p>')), { code: 0, out: 'a.html\n  No image from Wikimedia Commons found.\n', err: '' });
  const bad = await run(['check', 'a.html', '--file', 'Nobody.jpg', '--file', 'x'], page('<img src="https://upload.wikimedia.org/wikipedia/en/a/ab/P%1B.jpg">'));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /MISSING {2}File:Nobody\.jpg\n.*\n {11}It does not say who made it/);
  assert.match(bad.out, /CHECK {4}https:\/\/upload\.wikimedia\.org\/wikipedia\/en\//);
  assert.match(bad.out, /ERROR {4}x\n {11}"x" does not end in a file extension/);
  const asJson = JSON.parse((await run(['check', 'a.html', '--format', 'json'], page(good))).out) as { page: string; ok: boolean }[];
  assert.deepEqual(asJson.map(({ page: name, ok }) => [name, ok]), [['a.html', true]]);
});

test('checks the other pages when one cannot be read, and exits with 2', async () => {
  const good = `${PAGE}Amina B. <a href="https://creativecommons.org/licenses/by-sa/4.0/">x</a><a href="https://commons.wikimedia.org/wiki/File:Old_mill.jpg">y</a>`;
  const site: Partial<CliDeps> = {
    readFile: async (path) => {
      if (path === 'gone.html') throw new Error('ENOENT');
      return path === 'bad.html' ? PAGE : good;
    }
  };
  const text = await run(['check', 'gone.html', 'bad.html', 'good.html'], site);
  assert.equal(text.code, 2);
  assert.match(text.out, /^bad\.html\n {2}MISSING {2}[^]*\ngood\.html\n {2}ok {7}File:Old mill\.jpg\n$/);
  assert.equal(text.err, 'nisba: Could not read gone.html: ENOENT\n');

  const asJson = await run(['check', 'good.html', 'gone.html', 'bad.html', '--format', 'json'], site);
  assert.equal(asJson.code, 2);
  const answers = JSON.parse(asJson.out) as { page: string; ok: boolean; error: string | null; images: unknown[] }[];
  assert.deepEqual(
    answers.map(({ page, ok, error, images }) => [page, ok, error, images.length]),
    [
      ['good.html', true, null, 1],
      ['gone.html', false, 'Could not read gone.html: ENOENT', 0],
      ['bad.html', false, null, 1]
    ]
  );
});

test('asks Commons for the images of all pages together, and for each one once', async () => {
  const { fetch, calls } = commonsWith(apiPage(), apiPage({}, 'File:Logo.svg'));
  const logo = '<img src="https://upload.wikimedia.org/wikipedia/commons/b/bc/Logo.svg">';
  const { code, out } = await run(['check', 'a.html', 'b.html', 'c.html', '--file', 'Gone.jpg'], {
    fetch,
    readFile: async (path) => (path === 'a.html' ? PAGE : PAGE + logo)
  });
  assert.equal(code, 1);
  assert.deepEqual(calls.map(({ url }) => url.searchParams.get('titles')), ['File:Old mill.jpg|File:Logo.svg|File:Gone.jpg']);
  assert.equal(out.match(/MISSING {2}File:Old mill\.jpg/g)?.length, 3);
  assert.equal(out.match(/MISSING {2}File:Logo\.svg/g)?.length, 2);
  assert.equal(out.match(/ERROR {4}Gone\.jpg/g)?.length, 3);
});

test('reports what it knows when Wikimedia refuses, and does not ask again', async () => {
  const image = (name: string): string => `<img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/${name}.jpg">`;
  const pages = Array.from({ length: 45 }, (_, i) => `${i}.html`);
  const site = (): { calls: unknown[]; deps: Partial<CliDeps> } => {
    const { fetch, calls } = stubFetch((url, call) => {
      if (call > 1) return new Response('', { status: 429, headers: { 'retry-after': '120' } });
      const titles = (url.searchParams.get('titles') ?? '').split('|');
      return json({ query: { pages: titles.map((title) => apiPage({}, title)) } });
    });
    return { calls, deps: { fetch, readFile: async (path) => (path === 'none.html' ? '<p>' : image(`P${path.replace('.html', '')}`)) } };
  };
  const first = site();
  const asJson = await run(['check', ...pages, 'none.html', '--format', 'json'], first.deps);
  assert.equal(asJson.code, 2);
  assert.equal(first.calls.length, 2);
  const answers = JSON.parse(asJson.out) as { page: string; ok: boolean; error: string | null; images: unknown[] }[];
  assert.deepEqual(answers.map(({ page }) => page), [...pages, 'none.html']);
  assert.deepEqual(answers.filter(({ error }) => error === null).map(({ page }) => page), [...pages.slice(0, 20), 'none.html']);
  assert.deepEqual([answers[20]?.ok, answers[20]?.images], [false, []]);
  assert.equal(answers[20]?.error, 'Could not check 20.html: commons.wikimedia.org answered with HTTP 429');

  const text = await run(['check', '0.html', '30.html', ...pages.slice(1, 20), 'none.html'], site().deps);
  assert.equal(text.code, 2);
  assert.equal(text.out.match(/MISSING/g)?.length, 20);
  assert.match(text.out, /none\.html\n {2}No image/);
  assert.equal(text.err, 'nisba: Could not check 19.html: commons.wikimedia.org answered with HTTP 429\n');
});

test('does not let a wiki that cannot be reached stop the other pages', async () => {
  const commons = commonsWith(apiPage());
  const { code, out, err } = await run(['check', 'a.html', 'b.html'], {
    readFile: async (path) => (path === 'a.html' ? '<img src="https://xx.wikipedia.org/wiki/Special:FilePath/X.jpg">' : PAGE),
    fetch: async (input, init) => {
      if (String(input).startsWith('https://xx.')) throw new TypeError('fetch failed', { cause: new Error('ENOTFOUND') });
      return commons.fetch(input, init);
    }
  });
  assert.equal(code, 2);
  assert.match(out, /^b\.html\n {2}MISSING {2}File:Old mill\.jpg\n/);
  assert.equal(err, 'nisba: Could not check a.html: Could not reach xx.wikipedia.org: ENOTFOUND\n');
});

test('shows the notes of the images that it checks, and does not fail for them', async () => {
  const { fetch } = commonsWith(apiPage({ DeletionReason: 'copyvio' }), apiPage({ Restrictions: 'trademarked' }, 'File:Logo.svg'));
  const credited = `${PAGE}Amina B. <a href="https://creativecommons.org/licenses/by-sa/4.0/">x</a><a href="https://commons.wikimedia.org/wiki/File:Old_mill.jpg">y</a>`;
  const good = await run(['check', 'a.html'], { fetch, readFile: async () => credited });
  assert.equal(good.code, 0);
  assert.match(good.out, /^a\.html\n {2}ok {7}File:Old mill\.jpg\n {11}note: Somebody asked to delete it from Commons[^\n]*\n$/);
  const bad = await run(['check', 'a.html', '--file', 'Logo.svg'], { fetch, readFile: async () => '<p>' });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /MISSING {2}File:Logo\.svg\n {11}missing: [^\n]*\n {11}add: [^\n]*\n {11}note: It shows a trademark/);
});

test('exits with 2 on wrong usage and when something cannot be reached', async () => {
  const cases: [string[], RegExp, Partial<CliDeps>?][] = [
    [[], /Give a file/],
    [['check'], /Give a page/],
    [['a.jpg', '--nope'], /--nope/],
    [['a.jpg', '--format', 'xml'], /--format must be one of text, html, markdown, json, not "xml"/],
    [['a.jpg', '--lang', 'de'], /--lang must be one of/],
    [['a.jpg', 'b.jpg', '--author', 'x'], /one file only/],
    [['a.jpg', '--file', 'b.jpg'], /option of "nisba check"/],
    [['check', 'a.html', '--changes', 'x'], /--changes is not an option/],
    [['check', 'a.html', '--format', 'html'], /--format must be one of text, json/],
    [['a.jpg', '--timeout', 'soon'], /"timeoutMs" must be a whole number/],
    [['a.jpg', '--user-agent', 'me'], /"userAgent" must name/],
    [['check', 'a.html'], /Could not read a\.html: ENOENT/, { readFile: async () => { throw new Error('ENOENT'); } }],
    [['check', 'https://blog.example/'], /answered with HTTP 404/, { fetch: stubFetch(() => new Response('', { status: 404 })).fetch }],
    [['check', 'https://blog.example/'], /Could not read https:\/\/blog\.example\/: ENOTFOUND/, { fetch: async () => { throw new TypeError('fetch failed', { cause: new Error('ENOTFOUND') }); } }],
    [['a.jpg'], /error "badvalue"/, { fetch: stubFetch(() => json({ error: { code: 'badvalue' } })).fetch }]
  ];
  for (const [args, message, deps] of cases) {
    const { code, out, err } = await run(args, deps);
    assert.equal(code, 2, args.join(' '));
    assert.equal(out, '');
    assert.match(err, message);
    assert.equal(err.split('\n').length, 2);
  }
});

test('prints names from outside without control characters', async () => {
  const { fetch } = commonsWith(apiPage({ Artist: 'Eve&#27;[2J&#x202E;', ObjectName: 'a\u009Bb' }));
  for (const format of ['text', 'html', 'markdown', 'json']) {
    const { out } = await run(['Old mill.jpg', '--format', format], { fetch });
    assert.doesNotMatch(out, /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E]/, format);
  }
});
