# Changelog

## 0.2.0 (2026-12-25)

- `nisba check` goes on when it cannot read a page, or when Wikimedia stops answering: it checks the pages that it can and then exits with 2. In JSON, every page now has an `error`, which is `null` when the page was checked.
- `nisba check` reads all pages first and asks Commons for their images together, 20 in one request and each one once. Before, it sent at least one request for each page with images.
- `nisba check` shows the notes of each image, such as a request to delete it from Commons. They do not make a page fail.

## 0.1.1 (2026-12-24)

First release on npm, as `@seifeddineamireche/nisba`. The command is still `nisba`. Only the name of the package and the instructions for the installation changed.

## 0.1.0 (2026-12-24)

First release, on GitHub only.

- `CommonsClient` reads the credit of a file on Wikimedia Commons with `get()`, of many files with few requests with `getMany()`, and searches with `search()`. A file can be a name, the address of its page on Commons or a Wikipedia, or the address of the image in any size.
- `creditLine()` writes the credit as text, HTML or Markdown, in English, Arabic or French. It uses the words that the author asks for, and throws a `CreditError` instead of writing a credit that is not correct.
- `checkPage()` finds the Commons images that a page shows and names what the credit of each one does not have. `findCommonsImages()` only lists them.
- `nisba` command: `nisba <file>...` and `nisba check <page>...`, with exit codes for scripts and CI.
- Follows the rules of Wikimedia: a `User-Agent` with a way to reach you, no more than 3 requests at a time, and retries that wait as long as Wikimedia asks.
- Zero runtime dependencies. Node.js 20 or later.
