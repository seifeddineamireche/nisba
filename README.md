# nisba

[![CI](https://github.com/seifeddineamireche/nisba/actions/workflows/ci.yml/badge.svg)](https://github.com/seifeddineamireche/nisba/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[العربية](README.ar.md)

Most images on Wikimedia Commons are free to use, but many of them under one condition: you name the author and the licence. nisba writes that credit for you, and checks that a web page credits the Commons images that it shows. It is a TypeScript library and a command line tool with zero runtime dependencies.

```
$ nisba "File:Gatto europeo4.jpg"
"Gatto europeo4" by Imm808, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/), via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg)
```

When a correct credit is not possible, for example because the page of the file does not say who made it, nisba says so. It does not guess.

نِسبة: مكتبة وأداة سطر أوامر مفتوحة المصدر تكتب نسبة صور ويكيميديا كومنز إلى أصحابها (المؤلف والرخصة والمصدر) بالعربية والإنجليزية والفرنسية، وتفحص صفحات الويب لتجد الصور التي تنقصها النسبة.

> nisba is not made or supported by the Wikimedia Foundation, and it does not give legal advice. It reads what the page of a file says, and people wrote that page: see [Limits](#limits).

## Install

You need Node.js 20 or later. Try it without an installation:

```sh
npx @seifeddineamireche/nisba "File:Gatto europeo4.jpg"
```

Install the command, or add the library to a project:

```sh
npm install -g @seifeddineamireche/nisba
npm install @seifeddineamireche/nisba
```

nisba is an ES module: use `import`.

## Write a credit

Give a file in any of these ways:

```sh
nisba "File:Gatto europeo4.jpg"
nisba https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg
nisba https://fr.wikipedia.org/wiki/Fichier:Gatto_europeo4.jpg
nisba https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Gatto_europeo4.jpg/330px-Gatto_europeo4.jpg
```

Put a name or an address in quotes when it has spaces, brackets or `&`. You can give many files at once: each credit is on a line of its own, and notes and errors go to stderr.

| Option | Meaning |
| --- | --- |
| `--format <name>` | `text` (default), `html`, `markdown` or `json`. |
| `--lang <code>` | Language of the credit: `en` (default), `ar` or `fr`. |
| `--no-title` | Leaves the title out where the licence allows it. Creative Commons licences before version 4.0 ask for the title, so it stays there. |
| `--changes <text>` | What you changed, such as `cropped`. Creative Commons licences ask you to say it. |
| `--author <name>` | The author, when Commons does not name one and you found it on the page of the file. For one file only. |

This command and `nisba check` also take `--user-agent <text>`, which says who is asking (use your own when you ask for many files), and `--timeout <ms>` for each request (30000 by default).

In HTML and Markdown, the title links to the file, the name to its author, and the licence to its text:

```
$ nisba "File:Gatto europeo4.jpg" --format markdown
"[Gatto europeo4](https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg)" by [Imm808](https://commons.wikimedia.org/wiki/User:Imm808), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), via Wikimedia Commons
```

## Check a page

`nisba check` finds the images of Commons in a page and looks for the credit of each one:

```
$ nisba check article.html
article.html
  MISSING  File:Gatto europeo4.jpg
           missing: the author, the licence, a link to the file on Commons
           add: "<a href="https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg"><bdi>Gatto europeo4</bdi></a>" by <a href="https://commons.wikimedia.org/wiki/User:Imm808"><bdi>Imm808</bdi></a>, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>, via Wikimedia Commons
```

It takes HTML files, `http(s)` addresses, or `-` for stdin. The options are `--format text` or `json`, `--lang` for the credits that it suggests, and `--file`.

nisba knows an image by its address on the servers of Wikimedia. When you copied the image to your own server, name it:

```sh
nisba check article.html --file "File:Gatto europeo4.jpg"
```

Without `--file`, such an image is not checked and the page passes. `--file` applies to every page in the command.

An image needs three things on the page:

- the name of the author, or the credit that the author asks for, in the visible text. An `alt` text does not count;
- a link to the text of the licence;
- a link to the page of the file.

Files that need no credit, such as those in the public domain, always pass. A page also fails when it shows an image that Wikipedia hosts and Commons does not, because such images are often not free. And it fails when the licence or the author of an image is not clear on Commons, also when you wrote the credit yourself.

Under an image you can also see notes, for example that somebody asked to delete it from Commons. A page does not fail because of a note.

Pages of Wikipedia itself fail this check, although they are correct: there, a click on the image shows the credit.

### Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Every file has a credit. |
| 1 | A credit is missing or cannot be written. |
| 2 | Wrong usage, or a page or Wikimedia could not be reached. |

When `nisba check` cannot read a page, or Wikimedia does not answer for its images, it still checks the pages that it can and then exits with 2. With `--format json`, the `error` of a page says why it was not checked.

So the check can stop a build in CI:

```sh
nisba check public/*.html
```

PowerShell and cmd do not turn `*.html` into names. There, use Git Bash or name the pages.

## Library

This example is a whole program, for a file such as `credit.mjs`:

```ts
import { CommonsClient, creditLine, checkPage } from '@seifeddineamireche/nisba';

const commons = new CommonsClient({
  // Wikimedia requires a way to reach you.
  userAgent: 'my-site/1.0 (https://example.com/contact)'
});

const credit = await commons.get('File:Gatto europeo4.jpg', { width: 330 });
console.log(credit.author?.name, credit.license?.name); // Imm808 CC BY 3.0
console.log(credit.media.thumbnail?.url); // a copy that is 330 pixels wide

const html = `<figure>
  <img src="${credit.media.thumbnail?.url}" alt="A cat">
  <figcaption>${creditLine(credit, { format: 'html', language: 'ar' })}</figcaption>
</figure>`;

const result = await checkPage(commons, html);
console.log(result.ok); // true
```

### `CommonsClient`

| Method | Returns |
| --- | --- |
| `get(file, { width }?)` | The `Credit` of one file. Throws when there is no such file. |
| `getMany(files, { width }?)` | For each file, in the same order, `{ input, credit }` or `{ input, error }`. It asks for 20 files with one request. |
| `search(words, { limit, width }?)` | The credits of the files that Commons finds, 10 by default and 50 at most. |

| Option | Default | Meaning |
| --- | --- | --- |
| `userAgent` | required | Your program and a way to reach you: an address of a web page, an e-mail address or a `User:` page. |
| `fetch` | global `fetch` | Your own `fetch`. |
| `timeoutMs` | `30000` | Timeout of each request. |
| `maxRetries` | `2` | How many times a request is sent again when Wikimedia is busy or cannot be reached. |
| `retryDelayMs` | `5000` | The wait before the first retry when Wikimedia does not name one. |

The client follows the [rules of Wikimedia](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits): it sends no more than 3 requests at a time, and waits as long as Wikimedia asks. When that is more than a minute, it throws an error with `retryAfterMs`.

### `Credit`

| Field | Meaning |
| --- | --- |
| `file`, `title`, `page`, `pageId` | The name of the file, its title, and the address and number of its page. |
| `author` | `{ name, url?, known }`. `known` is false when Commons says that the author is unknown. |
| `requestedCredit` | The words that the author asks for. `creditLine()` uses them instead of the name. |
| `license` | `{ kind, name, url?, version?, shareAlike }`. |
| `creditRequired` | False for the public domain, CC0 and other files that need no credit. |
| `problems` | A list of `{ code, message }`. Why a correct credit is not possible: `license-unknown`, `non-free`, `author-missing` or `author-unclear`. |
| `warnings` | A list of `{ code, message }`. What else to look at: `author-unknown`, `author-assumed` (Commons names the person who uploaded the file), `deletion-requested`, `license-terms`, `restriction` or `requested-credit-unclear`. |
| `restrictions` | Rights other than copyright, such as `trademarked` or `personality`. |
| `media` | The address, type and size of the image, and of a smaller copy when you asked for a `width`. It is often wider than you asked, because Wikimedia has [fixed sizes](https://www.mediawiki.org/wiki/Common_thumbnail_sizes). When the original is narrower, you get the original. |

### Functions

- `creditLine(credit, options?)` writes the credit. The options are `format`, `language`, `title`, `changes` and `author`, as in the command. It throws a `CreditError` when `problems` is not empty. With `author`, the two problems with the author do not count.
- `checkPage(client, html, { files }?)` returns `{ ok, images, notOnCommons, errors }`. Each image has `file`, `ok`, `credit` and `missing`, a list of `author`, `license`, `license-link` and `source-link`.
- `findCommonsImages(html)` returns `{ files, notOnCommons }` without any request.

All errors extend `NisbaError`: `InputError`, `FileNotFoundError`, `CreditError` and `CommonsApiError`.

## What a credit has

The rules come from the text of the licences and from [Commons](https://commons.wikimedia.org/wiki/Commons:Credit_line):

- The author, in the words that the author asks for when there are any.
- The licence, with a link to its text.
- The title, with a link to the page of the file.
- What you changed. nisba cannot know this, so tell it with `changes`.

The metadata of Commons is made for people, and nisba repairs it: it removes hidden text, "(talk)" links and boxes about drawing programs, and puts lists of names on one line. It does not take a letter to the reader ("Please send me an e-mail if you...") for a name.

## Limits

- **A credit is as correct as the page of the file.** Anybody can write that page, and some files are there by mistake. For an important use, read the page yourself.
- **A credit is not everything.** When you change an image under a ShareAlike licence and share the result, it must have the same licence or a compatible one. The GFDL asks for a copy of its text. A person or a trademark in the image has rights of its own. nisba warns about some of this.
- **The check looks at the whole page.** It cannot tell whether a credit stands next to its image, and it does not see images that a script or a style sheet adds.
- **A file with several licences gets one.** Commons gives the metadata of one of them, and the check accepts only that one. When you may choose, one is enough. When parts of the image have their own licences, as in a collage, you need all of them.
- nisba reads files of Wikimedia Commons only, and not those that one Wikipedia keeps for itself.

## Other tools

- "Use this file" on the page of each file on Commons gives you the credit of one file by hand.
- The [Attribution Generator](https://lizenzhinweisgenerator.de/?lang=en) of Wikimedia Deutschland is a web page that asks you questions about your use.
- The [Attribution API](https://www.mediawiki.org/wiki/Attribution_API) of Wikimedia gives the parts of a credit for pages and files. It is in beta. nisba uses the older and stable API of MediaWiki, and adds the finished line, many files at once, and the check of a page.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). This is the licence of nisba, not of the images.
