import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonsClient, type ClientOptions } from '../src/client.js';
import { CommonsApiError, FileNotFoundError, InputError } from '../src/errors.js';
import { apiPage, commonsWith, json, stubFetch, USER_AGENT } from './helpers.js';

const client = (fetch: typeof globalThis.fetch, options: Partial<ClientOptions> = {}): CommonsClient =>
  new CommonsClient({ userAgent: USER_AGENT, fetch, retryDelayMs: 1, ...options });

test('asks Commons for one file and reads the answer', async () => {
  const { fetch, calls } = commonsWith(apiPage());
  const credit = await client(fetch).get('https://commons.wikimedia.org/wiki/File:Old_mill.jpg');
  assert.equal(credit.author?.name, 'Amina B.');
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.ok(call);
  assert.equal(call.url.origin + call.url.pathname, 'https://commons.wikimedia.org/w/api.php');
  assert.equal(call.headers.get('user-agent'), USER_AGENT);
  const { titles, prop, iiprop, redirects, format, formatversion, iiurlwidth } = Object.fromEntries(call.url.searchParams);
  assert.deepEqual({ titles, prop, iiprop, redirects, format, formatversion, iiurlwidth }, {
    titles: 'File:Old mill.jpg', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', redirects: '1', format: 'json', formatversion: '2', iiurlwidth: undefined
  });
});

test('asks for a smaller copy', async () => {
  const page = apiPage();
  Object.assign(page.imageinfo?.[0] ?? {}, { thumburl: 'https://upload.wikimedia.org/t.jpg', thumbwidth: 330, thumbheight: 248 });
  const { fetch, calls } = commonsWith(page);
  const credit = await client(fetch).get('Old mill.jpg', { width: 300 });
  assert.equal(calls[0]?.url.searchParams.get('iiurlwidth'), '300');
  assert.deepEqual(credit.media.thumbnail, { url: 'https://upload.wikimedia.org/t.jpg', width: 330, height: 248 });
});

test('gives the true size of an original that is narrower than asked', async () => {
  const page = apiPage();
  const [info] = page.imageinfo ?? [];
  assert.ok(info);
  Object.assign(info, { width: 800, height: 600, thumburl: `${info.url}?utm_source=x`, thumbwidth: 3840, thumbheight: 2880 });
  const { media } = await client(commonsWith(page).fetch).get('Old mill.jpg', { width: 3840 });
  assert.deepEqual([media.thumbnail?.width, media.thumbnail?.height], [800, 600]);
});

test('answers for many files in their order, with few requests and one error for each bad one', async () => {
  const names = Array.from({ length: 45 }, (_, i) => `File:Photo ${i}.jpg`);
  const { fetch, calls } = commonsWith(...names.map((name) => apiPage({}, name)));
  const input = [...names, 'File:Nothing.jpg', 'https://example.com/x.jpg', 'photo_3.jpg'];
  const results = await client(fetch).getMany(input);
  assert.deepEqual(results.map((r) => r.input), input);
  assert.deepEqual(results.slice(0, 45).map((r) => r.credit?.file), names);
  assert.ok(results[45]?.error instanceof FileNotFoundError);
  assert.equal(results[45].error.file, 'File:Nothing.jpg');
  assert.ok(results[46]?.error instanceof InputError);
  assert.equal(results[47]?.credit?.file, 'File:Photo 3.jpg');
  assert.equal(calls.length, 3);
  assert.deepEqual(await client(fetch).getMany([]), []);
  assert.equal(calls.length, 3);
});

test('keeps the addresses of its requests short', async () => {
  const names = Array.from({ length: 20 }, (_, i) => `File:${'قصبة'.repeat(25)} ${i}.jpg`);
  const { fetch, calls } = commonsWith(...names.map((name) => apiPage({}, name)));
  const results = await client(fetch).getMany(names);
  assert.ok(results.every((r) => r.credit));
  assert.ok(calls.length > 1);
  for (const { url } of calls) assert.ok(url.href.length < 6_000, String(url.href.length));
});

test('follows a file that was renamed', async () => {
  const { fetch } = stubFetch(() =>
    json({
      query: {
        normalized: [{ from: 'File:Mill.jpg', to: 'File:Mill!.jpg' }],
        redirects: [{ from: 'File:Mill!.jpg', to: 'File:Mill 2.jpg' }, { from: 'File:Mill 2.jpg', to: 'File:Mill 3.jpg' }, { from: 'File:Mill 3.jpg', to: 'File:Old mill.jpg' }],
        pages: [apiPage()]
      }
    })
  );
  assert.equal((await client(fetch).get('File:Mill.jpg')).file, 'File:Old mill.jpg');
});

test('puts an answer together that comes in parts', async () => {
  const [a, b] = [apiPage({}, 'File:A.jpg'), apiPage({}, 'File:B.jpg')];
  const { fetch, calls } = stubFetch((url) =>
    url.searchParams.has('iicontinue')
      ? json({ query: { pages: [{ title: 'File:A.jpg' }, b] } })
      : json({ continue: { iicontinue: 'B.jpg|2020', continue: '||' }, query: { pages: [a, { title: 'File:B.jpg' }] } })
  );
  const results = await client(fetch).getMany(['A.jpg', 'B.jpg']);
  assert.deepEqual(results.map((r) => r.credit?.file), ['File:A.jpg', 'File:B.jpg']);
  assert.equal(calls[1]?.url.searchParams.get('continue'), '||');
});

test('asks another wiki whether its file is on Commons', async () => {
  const { fetch, calls } = stubFetch((url) => {
    const pages = {
      'en.wikipedia.org': [
        { title: 'File:Mill.jpg', missing: true, imagerepository: 'shared', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_mill.jpg' }] },
        { title: 'File:Poster.jpg', imagerepository: 'local', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg' }] },
        { title: 'File:Gone.jpg', missing: true, imagerepository: '' }
      ],
      'commons.wikimedia.org': [apiPage()]
    };
    return json({ query: { pages: pages[url.hostname as keyof typeof pages] } });
  });
  const wiki = 'https://en.wikipedia.org/wiki/';
  const results = await client(fetch).getMany([`${wiki}Page#/media/File:Mill.jpg`, `${wiki}File:Poster.jpg`, `${wiki}File:Gone.jpg`]);
  assert.equal(results[0]?.credit?.file, 'File:Old mill.jpg');
  assert.match(results[1]?.error?.message ?? '', /"File:Poster\.jpg" is a file of en\.wikipedia\.org and not of Wikimedia Commons/);
  assert.match(results[2]?.error?.message ?? '', /en\.wikipedia\.org has no file named "File:Gone\.jpg"/);
  // The two errors are not asked for on Commons.
  assert.deepEqual(calls.map((c) => [c.url.hostname, c.url.searchParams.get('titles')]), [
    ['en.wikipedia.org', 'File:Mill.jpg|File:Poster.jpg|File:Gone.jpg'],
    ['commons.wikimedia.org', 'File:Old mill.jpg']
  ]);
});

test('searches, and keeps the order of the results', async () => {
  const pages = [{ ...apiPage({}, 'File:Second.jpg'), index: 2 }, { ...apiPage({}, 'File:First.jpg'), index: 1 }, { title: 'File:Broken.jpg', index: 3 }];
  const { fetch, calls } = stubFetch(() => json({ continue: { gsroffset: 2, continue: 'gsroffset||' }, query: { pages } }));
  const found = await client(fetch).search(' old mill filetype:bitmap ', { limit: 3 });
  assert.deepEqual(found.map((c) => c.file), ['File:First.jpg', 'File:Second.jpg']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url.searchParams.get('gsrsearch'), 'old mill filetype:bitmap');
  assert.equal(calls[0]?.url.searchParams.get('gsrlimit'), '3');
  assert.deepEqual(await client(stubFetch(() => json({ batchcomplete: true })).fetch).search('nothing'), []);
});

test('tries again when Wikimedia is busy, and stops after a while', async () => {
  const busy = [
    () => new Response('<html>Too many requests', { status: 429, headers: { 'retry-after': '0' } }),
    () => json({ error: { code: 'cirrussearch-too-busy-error', info: 'Search is too busy' } }),
    () => json({ error: { code: 'maxlag', info: 'Waiting' } }),
    () => new Response('', { status: 503 }),
    () => { throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') }); }
  ];
  for (const answer of busy) {
    const { fetch, calls } = stubFetch((_, call) => (call < 3 ? answer() : json({ query: { pages: [apiPage()] } })));
    assert.equal((await client(fetch).get('Old mill.jpg')).file, 'File:Old mill.jpg');
    assert.equal(calls.length, 3);
    const never = stubFetch(answer);
    await assert.rejects(client(never.fetch, { maxRetries: 1 }).get('Old mill.jpg'), CommonsApiError);
    assert.equal(never.calls.length, 2);
  }
});

test('does not try again when that cannot help', async () => {
  const cases: [() => Response, Partial<CommonsApiError>, RegExp][] = [
    [() => new Response('no', { status: 403 }), { status: 403 }, /HTTP 403\. .*"userAgent"/],
    [() => new Response('', { status: 429, headers: { 'retry-after': '3600' } }), { status: 429, retryAfterMs: 3_600_000 }, /HTTP 429/],
    [() => json({ error: { code: 'badvalue', info: 'Bad\nvalue' } }), { status: 200, code: 'badvalue' }, /error "badvalue": Bad value$/],
    [() => new Response('<html>'), { status: 200 }, /did not answer with JSON/],
    [() => json(null), { status: 200 }, /did not answer with JSON/]
  ];
  for (const [answer, details, message] of cases) {
    const { fetch, calls } = stubFetch(answer);
    await assert.rejects(client(fetch).get('A.jpg'), (error) => {
      assert.ok(error instanceof CommonsApiError);
      assert.match(error.message, message);
      for (const [key, value] of Object.entries(details)) assert.equal(error[key as keyof CommonsApiError], value);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('gives up after the timeout, also while the answer arrives', async () => {
  const slow: typeof fetch = async (_, init) =>
    new Response(
      new ReadableStream({
        start: (controller) => init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
      })
    );
  // Keeps the process alive: the timer of a timeout signal does not.
  const alive = setTimeout(() => {}, 5_000);
  await assert.rejects(client(slow, { timeoutMs: 20, maxRetries: 0 }).get('A.jpg'), /Could not reach commons\.wikimedia\.org: no answer after 20 ms/);
  clearTimeout(alive);
});

test('sends no more than 3 requests at a time', async () => {
  let running = 0;
  let most = 0;
  const { fetch } = stubFetch(async (url) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    if (url.searchParams.get('titles') === 'File:P2.jpg') throw new Error('broken');
    return json({ query: { pages: [apiPage({}, url.searchParams.get('titles') ?? '')] } });
  });
  const commons = client(fetch, { maxRetries: 0 });
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => commons.get(`P${i}.jpg`)));
  assert.equal(most, 3);
  assert.deepEqual(results.map((r) => r.status === 'fulfilled'), Array.from({ length: 12 }, (_, i) => i !== 2));
});

test('refuses wrong options at once', async () => {
  const { fetch, calls } = commonsWith();
  for (const options of [undefined, {}, { userAgent: '' }, { userAgent: 'my-site/1.0' }, { userAgent: 'موقعي (https://example.com)' }, { userAgent: `x https://e.com\nHost: y` }, { userAgent: USER_AGENT, timeoutMs: 0 }, { userAgent: USER_AGENT, maxRetries: 6 }, { userAgent: USER_AGENT, fetch: 'x' }]) {
    assert.throws(() => new CommonsClient(options as never), InputError, JSON.stringify(options));
  }
  const commons = client(fetch);
  await assert.rejects(commons.get('A.jpg', { width: 0 }), /"width" must be a whole number from 1 to 3840/);
  await assert.rejects(commons.get('A.jpg', { width: 1.5 }), InputError);
  await assert.rejects(commons.get(undefined as never), InputError);
  await assert.rejects(commons.getMany('A.jpg' as never), /needs an array/);
  await assert.rejects(commons.search(' '), InputError);
  await assert.rejects(commons.search('x', { limit: 51 }), InputError);
  assert.equal(calls.length, 0);
});
