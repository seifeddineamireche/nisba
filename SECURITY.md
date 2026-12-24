# Security Policy

## Supported versions

Only the latest release and the `main` branch are supported.

## Reporting a vulnerability

Please do not report vulnerabilities in public issues. Report them privately at
https://github.com/seifeddineamireche/nisba/security/advisories/new.

## What nisba protects against

Anybody can edit Wikimedia Commons, so nisba treats names, titles and addresses from there as untrusted:

- `creditLine()` escapes them for HTML and Markdown. In the `text` format they are written as they are, so escape that text yourself before you put it into HTML.
- Links go to `http` and `https` addresses only, never to `javascript:` or to an address with a password.
- Control characters are removed, and so are bidi overrides, embeddings and isolates (the marks U+200E, U+200F and U+061C stay), so a name cannot act on your terminal or make a credit read as something else.
- HTML is only turned into text and links, in time that grows with its size and not with its markup. Scripts are never run.
- Requests of the library go to `https` addresses of Wikimedia wikis only, also when the address of a file names another host.
- There are no runtime dependencies, so there is no dependency supply chain in the installed package.

## What nisba does not protect you from

- `nisba check <address>` reads the address that you give it, follows its redirects, and does not refuse private addresses. Do not pass it addresses from people you do not trust. The library has no such function: `checkPage()` takes the HTML.
- The page of a file can be wrong about its author or its licence.
