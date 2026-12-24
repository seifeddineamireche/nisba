# nisba

[![CI](https://github.com/seifeddineamireche/nisba/actions/workflows/ci.yml/badge.svg)](https://github.com/seifeddineamireche/nisba/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md)

يمكنك أن تستعمل أكثر صور ويكيميديا كومنز مجانًا، لكن كثيرًا منها بشرط واحد: أن تذكر المؤلف والرخصة. تكتب لك nisba (نِسبة) هذه النسبة، وتفحص صفحات الويب لتعرف هل تنسب صور كومنز التي تعرضها إلى أصحابها. وهي مكتبة TypeScript وأداة لسطر الأوامر، ولا تحتاج وقت التشغيل إلى أي حزمة أخرى.

```
$ nisba "File:Gatto europeo4.jpg" --lang ar
«Gatto europeo4»، من عمل Imm808، CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)، عبر ويكيميديا كومنز (https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg)
```

وإذا تعذّرت كتابة نسبة صحيحة، مثلًا لأن صفحة الملف لا تذكر من صنعه، قالت لك nisba ذلك ولم تخمّن.

> لم تصنع مؤسسة ويكيميديا nisba ولا تدعمها، ولا تقدم nisba استشارات قانونية. فهي تقرأ ما تقوله صفحة الملف، وهذه الصفحة كتبها أناس: انظر [الحدود](#الحدود).

## التثبيت

تحتاج إلى Node.js 20 أو أحدث. ثبّت الأمر `nisba` من [إصدار GitHub](https://github.com/seifeddineamireche/nisba/releases):

```sh
npm install -g --allow-remote=root https://github.com/seifeddineamireche/nisba/releases/download/v0.1.0/nisba-0.1.0.tgz
```

ليست nisba في سجل npm، فلا يعمل الأمر `npx nisba` إلا حيث ثبّتها. ولا يثبّت npm 12 من رابط إلا مع <code dir="ltr">--allow-remote</code>.

ولاستعمال المكتبة في مشروع، شغّل الأمر نفسه داخله من دون <code dir="ltr">-g</code>، ثم شغّل الأداة هناك بالأمر `npx nisba`. ومع npm 12 أضف أيضًا `allow-remote=root` إلى الملف <code dir="ltr">.npmrc</code> في المشروع. والمكتبة وحدة ES، فاستعمل معها `import`.

## كتابة النسبة

أعطِ الملف بأي طريقة من هذه:

```sh
nisba "File:Gatto europeo4.jpg"
nisba https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg
nisba https://fr.wikipedia.org/wiki/Fichier:Gatto_europeo4.jpg
nisba https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Gatto_europeo4.jpg/330px-Gatto_europeo4.jpg
```

ضع الاسم أو الرابط بين علامتي اقتباس إذا كان فيه مسافات أو أقواس أو `&`. ويمكنك أن تعطي ملفات كثيرة معًا: لكل نسبة سطر، والملاحظات والأخطاء تخرج إلى stderr.

<div dir="rtl">

| الخيار | معناه |
| --- | --- |
| <code dir="ltr">--format &lt;name&gt;</code> | `text` (الافتراضي) أو `html` أو `markdown` أو `json`. |
| <code dir="ltr">--lang &lt;code&gt;</code> | لغة النسبة: `en` (الافتراضية) أو `ar` أو `fr`. |
| <code dir="ltr">--no-title</code> | يحذف العنوان حيث تسمح الرخصة. رخص المشاع الإبداعي التي قبل الإصدار 4.0 تطلب العنوان، فيبقى معها. |
| <code dir="ltr">--changes &lt;text&gt;</code> | ما غيّرته في الصورة، مثل `قص الصورة`. تطلب رخص المشاع الإبداعي أن تذكره. |
| <code dir="ltr">--author &lt;name&gt;</code> | المؤلف، حين لا يذكره كومنز وتجده أنت في صفحة الملف. لملف واحد فقط. |

</div>

ويقبل هذا الأمر والأمر `nisba check` أيضًا <code dir="ltr">--user-agent &lt;text&gt;</code>، وهو يقول من يسأل (فضع فيه تعريفك إذا سألت عن ملفات كثيرة)، و<code dir="ltr">--timeout &lt;ms&gt;</code> لمهلة كل طلب (الافتراضي 30000).

في HTML وMarkdown يصير العنوان رابطًا إلى الملف، والاسم رابطًا إلى صاحبه، والرخصة رابطًا إلى نصها:

```
$ nisba "File:Gatto europeo4.jpg" --format markdown
"[Gatto europeo4](https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg)" by [Imm808](https://commons.wikimedia.org/wiki/User:Imm808), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), via Wikimedia Commons
```

## فحص صفحة

يجد الأمر `nisba check` صور كومنز في الصفحة، ويبحث عن نسبة كل واحدة منها:

```
$ nisba check article.html
article.html
  MISSING  File:Gatto europeo4.jpg
           missing: the author, the licence, a link to the file on Commons
           add: "<a href="https://commons.wikimedia.org/wiki/File:Gatto_europeo4.jpg"><bdi>Gatto europeo4</bdi></a>" by <a href="https://commons.wikimedia.org/wiki/User:Imm808"><bdi>Imm808</bdi></a>, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>, via Wikimedia Commons
```

يقبل الأمر ملفات HTML، أو روابط <code dir="ltr">http(s)</code>، أو `-` لقراءة stdin. وخياراته هي <code dir="ltr">--format</code> بالقيمة `text` أو `json`، و<code dir="ltr">--lang</code> للغة النسب التي يقترحها، و<code dir="ltr">--file</code>.

تعرف nisba الصورة من رابطها على خوادم ويكيميديا. فإذا نسخت الصورة إلى خادمك فاذكر اسمها:

```sh
nisba check article.html --file "File:Gatto europeo4.jpg"
```

من دون <code dir="ltr">--file</code> لا تُفحص هذه الصورة وتنجح الصفحة. وينطبق <code dir="ltr">--file</code> على كل صفحات الأمر.

تحتاج كل صورة إلى ثلاثة أشياء في الصفحة:

- اسم المؤلف، أو العبارة التي يطلب أن يُذكر بها، في النص الظاهر. ولا يكفي نص `alt`؛
- رابط إلى نص الرخصة؛
- رابط إلى صفحة الملف.

والملفات التي لا تحتاج إلى نسبة، كالتي في الملكية العامة، تنجح دائمًا. وتفشل الصفحة أيضًا إذا عرضت صورة موجودة في ويكيبيديا وليست في كومنز، لأن هذه الصور كثيرًا ما تكون غير حرة. وتفشل كذلك إذا كانت رخصة الصورة أو مؤلفها غير واضحين في كومنز، حتى لو كتبت النسبة بنفسك.

أما صفحات ويكيبيديا نفسها فتفشل في هذا الفحص مع أنها صحيحة: فالنسبة تظهر هناك عند الضغط على الصورة.

### رموز الخروج

<div dir="rtl">

| الرمز | معناه |
| --- | --- |
| 0 | لكل ملف نسبة. |
| 1 | نسبة ناقصة، أو لا يمكن كتابتها. |
| 2 | استعمال خاطئ، أو تعذّر الوصول إلى صفحة أو إلى ويكيميديا. |

</div>

فيمكن للفحص أن يوقف البناء في CI:

```sh
nisba check public/*.html
```

لا يحوّل PowerShell ولا cmd العبارة <code dir="ltr">*.html</code> إلى أسماء ملفات. فاستعمل فيهما Git Bash أو اكتب أسماء الصفحات.

## المكتبة

هذا المثال برنامج كامل، تضعه في ملف مثل `credit.mjs`:

```ts
import { CommonsClient, creditLine, checkPage } from 'nisba';

const commons = new CommonsClient({
  // تشترط ويكيميديا طريقة للتواصل معك.
  userAgent: 'my-site/1.0 (https://example.com/contact)'
});

const credit = await commons.get('File:Gatto europeo4.jpg', { width: 330 });
console.log(credit.author?.name, credit.license?.name); // Imm808 CC BY 3.0
console.log(credit.media.thumbnail?.url); // نسخة عرضها 330 بكسل

const html = `<figure>
  <img src="${credit.media.thumbnail?.url}" alt="A cat">
  <figcaption>${creditLine(credit, { format: 'html', language: 'ar' })}</figcaption>
</figure>`;

const result = await checkPage(commons, html);
console.log(result.ok); // true
```

### `CommonsClient`

<div dir="rtl">

| الدالة | ما تعيده |
| --- | --- |
| <code dir="ltr">get(file, { width }?)</code> | نسبة ملف واحد (`Credit`). ترمي خطأ إذا لم يوجد الملف. |
| <code dir="ltr">getMany(files, { width }?)</code> | لكل ملف، بالترتيب نفسه، <code dir="ltr">{ input, credit }</code> أو <code dir="ltr">{ input, error }</code>. وتسأل عن 20 ملفًا بطلب واحد. |
| <code dir="ltr">search(words, { limit, width }?)</code> | نسب الملفات التي يجدها كومنز، 10 افتراضيًا و50 على الأكثر. |

</div>

<div dir="rtl">

| الخيار | الافتراضي | معناه |
| --- | --- | --- |
| `userAgent` | إلزامي | اسم برنامجك وطريقة للتواصل معك: رابط صفحة ويب، أو بريد إلكتروني، أو صفحة <code dir="ltr">User:</code>. |
| `fetch` | `fetch` العامة | دالة `fetch` خاصة بك. |
| `timeoutMs` | `30000` | مهلة كل طلب. |
| `maxRetries` | `2` | كم مرة يُعاد الطلب حين تكون ويكيميديا مشغولة أو يتعذر الوصول إليها. |
| `retryDelayMs` | `5000` | الانتظار قبل أول إعادة إذا لم تحدده ويكيميديا. |

</div>

تتبع المكتبة [قواعد ويكيميديا](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits): لا ترسل أكثر من 3 طلبات في وقت واحد، وتنتظر المدة التي تطلبها ويكيميديا. وإذا زادت هذه المدة على دقيقة رمت خطأ فيه `retryAfterMs`.

### `Credit`

<div dir="rtl">

| الحقل | معناه |
| --- | --- |
| `file` و`title` و`page` و`pageId` | اسم الملف، وعنوانه، ورابط صفحته، ورقمها. |
| `author` | <code dir="ltr">{ name, url?, known }</code>. وتكون قيمة `known` هي `false` إذا قال كومنز إن المؤلف غير معروف. |
| `requestedCredit` | العبارة التي يطلبها المؤلف. وتستعملها <code dir="ltr">creditLine()</code> بدل الاسم. |
| `license` | <code dir="ltr">{ kind, name, url?, version?, shareAlike }</code>. |
| `creditRequired` | `false` للملكية العامة وCC0 وغيرهما من الملفات التي لا تحتاج إلى نسبة. |
| `problems` | قائمة من <code dir="ltr">{ code, message }</code>. لماذا لا يمكن كتابة نسبة صحيحة: `license-unknown` أو `non-free` أو `author-missing` أو `author-unclear`. |
| `warnings` | قائمة من <code dir="ltr">{ code, message }</code>. ما يحسن أن تنتبه إليه أيضًا: `author-unknown` أو `author-assumed` (يذكر كومنز من رفع الملف لا من صنعه) أو `deletion-requested` أو `license-terms` أو `restriction` أو `requested-credit-unclear`. |
| `restrictions` | حقوق غير حق المؤلف، مثل `trademarked` أو `personality`. |
| `media` | رابط الصورة ونوعها وحجمها، ونسخة أصغر إذا طلبت `width`. وكثيرًا ما تكون أعرض مما طلبت، لأن لدى ويكيميديا [مقاسات ثابتة](https://www.mediawiki.org/wiki/Common_thumbnail_sizes). وإذا كانت الصورة الأصلية أضيق حصلت على الأصلية. |

</div>

### الدوال

- <code dir="ltr">creditLine(credit, options?)</code> تكتب النسبة. وخياراتها `format` و`language` و`title` و`changes` و`author`، كما في الأمر. وترمي `CreditError` إذا لم تكن `problems` فارغة. ومع `author` لا تُحسب المشكلتان المتعلقتان بالمؤلف.
- <code dir="ltr">checkPage(client, html, { files }?)</code> تعيد <code dir="ltr">{ ok, images, notOnCommons, errors }</code>. ولكل صورة `file` و`ok` و`credit` و`missing`، وهي قائمة من `author` و`license` و`license-link` و`source-link`.
- <code dir="ltr">findCommonsImages(html)</code> تعيد <code dir="ltr">{ files, notOnCommons }</code> من دون أي طلب.

كل الأخطاء من النوع `NisbaError`، وهي `InputError` و`FileNotFoundError` و`CreditError` و`CommonsApiError`.

## ما في النسبة

القواعد مأخوذة من نصوص الرخص ومن [كومنز](https://commons.wikimedia.org/wiki/Commons:Credit_line):

- المؤلف، بالعبارة التي يطلبها إن طلب واحدة.
- الرخصة، مع رابط إلى نصها.
- العنوان، مع رابط إلى صفحة الملف.
- ما غيّرته أنت. لا تستطيع nisba أن تعرف ذلك، فاذكره لها في `changes`.

بيانات كومنز مكتوبة ليقرأها الناس، ولذلك تصلحها nisba: تحذف النص المخفي وروابط <code dir="ltr">(talk)</code> والمربعات التي تتحدث عن برامج الرسم، وتجمع قوائم الأسماء في سطر واحد. ولا تأخذ رسالة إلى القارئ (مثل: «راسلني من فضلك إذا استعملت الصورة») على أنها اسم.

## الحدود

- **صحة النسبة من صحة صفحة الملف.** يستطيع أي شخص أن يكتب في تلك الصفحة، وبعض الملفات موجود هناك بالخطأ. فإذا كان الاستعمال مهمًا فاقرأ الصفحة بنفسك.
- **النسبة ليست كل شيء.** إذا غيّرت صورة رخصتها ShareAlike ثم نشرت الناتج، فيجب أن يكون بالرخصة نفسها أو برخصة متوافقة معها. ورخصة GFDL تطلب نسخة من نصها. وللشخص أو العلامة التجارية في الصورة حقوق أخرى. تنبّهك nisba إلى بعض هذا.
- **الفحص يقرأ الصفحة كلها.** فلا يعرف هل النسبة بجانب صورتها، ولا يرى الصور التي يضيفها سكربت أو ملف CSS.
- **الملف الذي له عدة رخص يأخذ واحدة.** يعطي كومنز بيانات رخصة واحدة منها، ولا يقبل الفحص غيرها. إذا كان لك أن تختار فواحدة تكفي، أما إذا كانت لأجزاء الصورة رخص مختلفة، كما في الصور المركّبة، فتلزمك كلها.
- تقرأ nisba ملفات ويكيميديا كومنز فقط، ولا تقرأ الملفات التي تحتفظ بها ويكيبيديا واحدة لنفسها.

## أدوات أخرى

- زر "Use this file" في كل صفحة ملف على كومنز يعطيك نسبة ملف واحد باليد.
- [مولّد النسبة](https://lizenzhinweisgenerator.de/?lang=en) من ويكيميديا ألمانيا صفحة ويب تسألك عن طريقة استعمالك.
- [Attribution API](https://www.mediawiki.org/wiki/Attribution_API) من ويكيميديا يعطي أجزاء النسبة للصفحات والملفات، وهو تجريبي (beta). وتستعمل nisba واجهة MediaWiki الأقدم والمستقرة، وتزيد عليها السطر الجاهز، والملفات الكثيرة معًا، وفحص الصفحات.

## المساهمة

انظر [CONTRIBUTING.md](CONTRIBUTING.md). وأبلغ عن المشكلات الأمنية كما في [SECURITY.md](SECURITY.md).

## الرخصة

رخصة nisba هي [MIT](LICENSE)، وهي ليست رخصة الصور.
