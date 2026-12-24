import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeEntities, fieldText, oneLine, scanHtml, webAddress } from '../src/html.js';
import { findCommonsImages } from '../src/page.js';

const text = (html: string): string => fieldText(html).text;

test('reads the text of the author fields that Commons sends', () => {
  const cases: [string, string][] = [
    ['Hans Koberger', 'Hans Koberger'],
    ['Unger &amp; Hoffmann AG', 'Unger & Hoffmann AG'],
    ['Unknown author<span style="display: none;">Unknown author</span>', 'Unknown author'],
    ['<div class="fn value">\nUnknown author<span style="display:none">Unknown author</span></div>', 'Unknown author'],
    ['<a href="//commons.wikimedia.org/wiki/User:Smial">Smial</a> (<a href="//commons.wikimedia.org/wiki/User_talk:Smial"><span class="signature-talk">talk</span></a>)', 'Smial'],
    ['<a href="https://en.wikipedia.org/wiki/User:Sceptre">Sceptre</a> (<a href="https://en.wikipedia.org/wiki/User_talk:Sceptre">talk</a>) (<a href="https://en.wikipedia.org/wiki/Special:ListFiles/Sceptre">Uploads</a>)', 'Sceptre'],
    ['teddy73 <span class="mw-valign-text-top noprint" typeof="mw:File"><a href="//commons.wikimedia.org/wiki/File:X.jpg#P170"><img alt="Edit this"></a></span>', 'teddy73'],
    ['<ul><li>Font: <a href="https://fonts.google.com/">Óliver Lalan</a></li> <li>SVG: <a href="//commons.wikimedia.org/wiki/User:MS_Sakib">MS Sakib</a></li></ul>', 'Font: Óliver Lalan; SVG: MS Sakib'],
    ['<p>Lacaze-Duthiers, Henri de</p> Centre national', 'Lacaze-Duthiers, Henri de; Centre national'],
    ['<bdi><a href="https://www.wikidata.org/wiki/Q1"><span title="x > y">Josep Domènech</span></a></bdi> / <bdi>Hannah</bdi>', 'Josep Domènech / Hannah'],
    ['Original: Parliament of Nauru<br>\nVector: Designism', 'Original: Parliament of Nauru; Vector: Designism'],
    ['Unknown <br> (Vector graphics by <a href="//commons.wikimedia.org/wiki/User:Chabacano">Chabacano</a>)', 'Unknown (Vector graphics by Chabacano)'],
    ['Photo:<br/>Amina,<br/>Karim<br/>and others', 'Photo: Amina, Karim and others'],
    ['<ul><li>amina</li><li>karim</li></ul>', 'amina; karim'],
    ['<table><tr><td>Amina</td><td>Karim</td></tr></table>', 'Amina; Karim'],
    ['Karim<table><tr><td>after <a href="https://x.org/">Leonardo</a></td></tr></table>', 'Karim; after Leonardo'],
    ['<a href="//commons.wikimedia.org/wiki/User:Jjron">jjron</a> (<a href="//commons.wikimedia.org/wiki/User_talk:Jjron">talk</a> · <a href="//commons.wikimedia.org/wiki/Special:Contributions/Jjron">contribs</a>) ·', 'jjron'],
    ['Jane Doe<br>john.smith', 'Jane Doe; john.smith'],
    ['John Smith Jr.<br>Jane Doe', 'John Smith Jr.; Jane Doe'],
    ['<ul><li>Old mill: Charlie Cowins</li><li>derivative work: <a href="//commons.wikimedia.org/wiki/User_talk:Caspian_blue" title="User talk:Caspian blue">Caspian blue</a></li></ul>', 'Old mill: Charlie Cowins; derivative work: Caspian blue'],
    ['<a href="//commons.wikimedia.org/wiki/User:Caspian_blue">Caspian blue</a>, <a href="//commons.wikimedia.org/wiki/Special:Contributions/Caspian_blue">all of it</a>', 'Caspian blue'],
    ['<a href="//commons.wikimedia.org/wiki/User_talk:RaphaelQS">RaphaelQS</a>', 'RaphaelQS'],
    ['<a href="//commons.wikimedia.org/wiki/User:Sodacan">Sodacan</a><div class="plainlinks"> <table><tr><td><img alt="W3C"></td><td>This vector image was created with Inkscape.</td></tr></table></div>', 'Sodacan'],
    ['Amina<div style="display:table;width:;"><span><img></span> This image was created with Inkscape</div>, using <a href="https://commons.wikimedia.org/wiki/File:X.svg">X</a> by Karim', 'Amina, using X by Karim'],
    ['<b>多多123</b> / Commons / <span class="plainlinks noprint">CC</span> /', '多多123 / Commons'],
    ['a < b and c<d', 'a < b and c'],
    ['', '']
  ];
  for (const [html, expected] of cases) assert.equal(text(html), expected, html);
});

test('keeps the address of a name only when one link covers all of it', () => {
  assert.deepEqual(fieldText('<a href="//commons.wikimedia.org/wiki/User:Benh">Benh</a>'), {
    text: 'Benh',
    url: 'https://commons.wikimedia.org/wiki/User:Benh'
  });
  assert.deepEqual(fieldText('<a href="//commons.wikimedia.org/wiki/User:Benh">Benh</a>, Paris'), { text: 'Benh, Paris' });
  assert.deepEqual(fieldText('<a href="https://a.example/">A</a> <a href="https://b.example/">B</a>'), { text: 'A B' });
  assert.deepEqual(fieldText('<a class="mw-selflink">Jane</a>'), { text: 'Jane' });
  // A user page that nobody wrote, and addresses that are not web pages.
  assert.deepEqual(fieldText('<a href="//commons.wikimedia.org/w/index.php?title=User:X&amp;action=edit&amp;redlink=1">X</a>'), { text: 'X' });
  assert.deepEqual(fieldText('<a href="mailto:x@example.com">X</a>'), { text: 'X' });
  assert.deepEqual(fieldText('<a href="javascript:alert(1)">X</a>'), { text: 'X' });
});

test('hides what a browser does not show, up to the tag that ends it', () => {
  assert.equal(text('a<div hidden>b<div>c</div>d</div>e'), 'ae');
  assert.equal(text('a<script>if (a < b) document.write("<b>x</b>")</script>b'), 'ab');
  assert.equal(text('a<!-- <b>x</b> --> b<!--> c<!--->d'), 'a b cd');
  assert.equal(text('a<template>b</template>c'), 'ac');
  assert.equal(text('a<!-- never closed'), 'a');
  assert.equal(text('a<b title="never closed>b</b>'), 'a');
  assert.equal(text('a<img style="display:none">b'), 'ab');
  // Pages can leave out the end tags of these.
  assert.equal(text('<ul><li hidden>a<li>b</ul>c'), 'b; c');
  assert.equal(text('<p hidden>a<p>b'), 'b');
  assert.equal(text('<div><p style="display:none">a</div>b'), 'b');
  assert.equal(text('<dl><dt hidden>a<dd>b</dl>'), 'b');
  assert.equal(text('<table><tr hidden><td>a<tr><td>b</table>'), 'b');
  assert.equal(text('<ul><li hidden>a<ul><li>b</ul>c<li>d</ul>'), 'd');
  assert.equal(text('<template><div>a</template>b'), 'b');
  // An end tag inside a block does not end what is around the block.
  assert.equal(text('<span hidden><div>a</span>b</div>c'), '');
  assert.equal(text('<div hidden><table><tr><td>a</div>b</table>c</div>d'), 'd');
  assert.equal(text('<h2 hidden>a</h3>b'), 'b');
  assert.equal(text('a</p></div></b>b'), 'a; b');
});

test('decodes character references', () => {
  assert.equal(decodeEntities('&lt;b&gt; &eacute; &#233; &#xE9; &hellip; &nosuch; &amp;amp;'), '<b> é é é … &nosuch; &amp;');
  assert.equal(decodeEntities('&#0;&#xD800;&#x110000;&#99999999999999999999;'), '\uFFFD'.repeat(4));
});

test('removes control characters and direction overrides from names', () => {
  assert.equal(oneLine('a\u001b[31m\nb\u202Ec\u2066d'), 'a [31m bcd');
  assert.equal(text('Evil&#x1b;[2J&#x202E;name'), 'Evil [2Jname');
});

test('reads attributes in every way they can be written', () => {
  const seen: [string, [string, string][]][] = [];
  const record = (html: string): void =>
    scanHtml(html, { text: () => {}, close: () => {}, open: (name, attributes) => void seen.push([name, [...attributes]]) });
  record(`<IMG SRC=a.png alt = 'x > y' data-x="1" data-x="2" checked/><br/><p =odd>`);
  assert.deepEqual(seen, [
    ['img', [['src', 'a.png'], ['alt', 'x > y'], ['data-x', '1'], ['checked', '']]],
    ['br', []],
    ['p', [['=odd', '']]]
  ]);
});

test('makes addresses that are safe inside text, HTML and Markdown', () => {
  assert.equal(webAddress('//example.com/a_(b)"c\'<d>'), 'https://example.com/a_%28b%29%22c%27%3Cd%3E');
  assert.equal(webAddress('ftp://example.com/'), undefined);
  assert.equal(webAddress('https://user:pass@example.com/'), undefined);
  assert.equal(webAddress('http://['), undefined);
});

test('takes time that grows with the size of a page and not with its markup', () => {
  const pieces = ['<li>a', '<br>a', '<table>(', '<table>a', 'a<!---->', '<a "', '<a href="', '<!--', '<!-', '<script>', '</script', '<div style="display:none">', '<li>', '&', '&#', '(', '( ', '(·', '[|', '· ', '<', '</', '<a href=x>', ' ', '<style>', '<svg/', '=', '<p =', "<img srcset='a ,", '<b url(', '.,', '<a href=//commons.wikimedia.org/wiki/User_talk:x>', '<a href=//commons.wikimedia.org/wiki/User_talk:x>talk</a>', '<b><li>', '<i></b>', '<p><table><td><i></p>', '<p hidden><div>', '<table>was created with</table>', 'a; ', '; ', '), '];
  for (const piece of pieces) {
    const html = piece.repeat(Math.ceil(400_000 / piece.length));
    const start = performance.now();
    fieldText(html);
    findCommonsImages(html);
    const ms = performance.now() - start;
    assert.ok(ms < 3_000, `${JSON.stringify(piece)} took ${Math.round(ms)} ms`);
  }
});
