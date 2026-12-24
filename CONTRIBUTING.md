# Contributing to nisba

Thank you for helping. nisba is small on purpose: it writes and checks the credits of images from Wikimedia Commons, with no runtime dependencies.

## Setup

You need Node.js 20 or later.

```sh
git clone https://github.com/seifeddineamireche/nisba.git
cd nisba
npm ci
npm run typecheck
npm test
npm run build
```

- `npm test` compiles `src` and `tests` into `dist-tests/` with `tsc` and runs `dist-tests/tests/*.test.js` with `node:test`.
- The code is TypeScript in strict mode, ESM with NodeNext, so relative imports end in `.js`.

## Rules

- No runtime dependencies. `dependencies` in `package.json` stays empty.
- No test touches the network. `tests/helpers.ts` has a stub `fetch`.
- A wrong credit is worse than none. When the metadata is not clear, add a problem or a warning and do not guess.
- Take rules from the text of a licence or from the documentation of Wikimedia, and put the address in the pull request.

## A file with a wrong credit

This is the most useful report. Give the name of the file, what nisba writes and what is correct. For a fix, put the value of the metadata field into a test, as Commons sends it: `tests/html.test.ts` for the text of a field and `tests/credit.test.ts` for the rest. You see the fields at
`https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=extmetadata&titles=File:Example.jpg`.

## Adding a language

Add its words to `WORDS` in `src/format.ts`, its code to `CreditLanguage` and to `language()` in `src/cli.ts`, and a line to the test "writes a credit in each language". Please add only a language that you speak.

## Before opening a pull request

- `npm run typecheck` and `npm test` pass.
- The README and `CHANGELOG.md` are updated if behaviour changed. `README.ar.md` is the same text in Arabic. If you do not write Arabic, say so in the pull request.
- Commits carry your own name and email. Describe what changed and why.

By contributing you agree that your work is released under the MIT license.
