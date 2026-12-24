import type { RawAttributes } from './html.js';

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '));

const VOID = words('area base br col embed hr img input link meta param source track wbr');

const BLOCK = words(
  'address article aside blockquote body br caption center dd details dialog div dl dt fieldset figcaption figure ' +
    'footer form h1 h2 h3 h4 h5 h6 header hr li main menu nav ol option p pre search section summary table tbody td ' +
    'tfoot th thead tr ul'
);

const TABLE_PARTS = words('caption table tbody td tfoot th thead tr');
/** An end tag does not reach outside of these. */
const SCOPE = words('caption object table td template th');
const LIST_SCOPE = words('caption object ol table td template th ul');
const TABLE_SCOPE = words('table template');
const FORMATTING = words('a b big button code em font i nobr object s small strike strong tt u');
const SPECIAL: ReadonlySet<string> = new Set([...BLOCK, ...SCOPE, 'button', 'select']);
const HEADINGS = words('h1 h2 h3 h4 h5 h6');

/** Elements that can end without an end tag: which elements a start tag ends, and what stops it. */
const ENDS: ReadonlyMap<string, readonly [ends: ReadonlySet<string>, stop: ReadonlySet<string>]> = new Map([
  ['li', [words('li'), LIST_SCOPE]],
  ['dt', [words('dt dd'), words('caption dl object table td template th')]],
  ['dd', [words('dt dd'), words('caption dl object table td template th')]],
  ['td', [words('td th'), words('table template tr')]],
  ['th', [words('td th'), words('table template tr')]],
  ['tr', [words('tr'), TABLE_SCOPE]],
  ['tbody', [words('tbody thead tfoot'), TABLE_SCOPE]],
  ['tfoot', [words('tbody thead tfoot'), TABLE_SCOPE]],
  ['option', [words('option'), words('select datalist template')]],
  ['a', [words('a'), SCOPE]]
]);
const NOTHING: ReadonlySet<string> = new Set();
const P = words('p');
const P_SCOPE = words('button caption object table td template th');
const NOT_AFTER_P = words('body br caption option tbody td tfoot th thead tr');

/** Browsers do not nest elements deeper than this either. It limits the time that a tag can take. */
const DEEPEST = 512;

export function isBlock(name: string): boolean {
  return BLOCK.has(name);
}

export function isHidden(name: string, attributes: RawAttributes): boolean {
  if (name === 'template' || attributes.has('hidden')) return true;
  return /display\s*:\s*none/i.test(attributes.get('style') ?? '');
}

/** What an end tag with this name does not reach outside of. */
function stopOf(name: string): ReadonlySet<string> {
  if (name === 'template') return NOTHING;
  if (TABLE_PARTS.has(name)) return TABLE_SCOPE;
  if (name === 'li') return LIST_SCOPE;
  return BLOCK.has(name) || FORMATTING.has(name) ? SCOPE : SPECIAL;
}

/**
 * Knows whether the reader sees the place where a page is being read. Pages often leave out end tags
 * such as `</li>` and `</p>`, so this follows the rules of HTML for where an element ends.
 */
export class Visibility {
  readonly #open: string[] = [];
  /** How many elements of each name are open. Most tags end nothing, and this says so at once. */
  readonly #count = new Map<string, number>();
  /** The place in `#open` of the outermost hidden element. */
  #hiddenAt = -1;

  get isHidden(): boolean {
    return this.#hiddenAt !== -1;
  }

  /** Call for each start tag. Returns whether the reader sees the element. */
  open(name: string, hidden: boolean): boolean {
    const ends = ENDS.get(name);
    if (ends) this.#end(...ends);
    if (BLOCK.has(name) && !NOT_AFTER_P.has(name)) this.#end(P, P_SCOPE);
    if (VOID.has(name)) return !hidden && !this.isHidden;
    this.#open.push(name);
    this.#count.set(name, (this.#count.get(name) ?? 0) + 1);
    if (hidden && !this.isHidden) this.#hiddenAt = this.#open.length - 1;
    return !this.isHidden;
  }

  /** Call for each end tag. Returns whether the reader saw the element. */
  close(name: string): boolean {
    const seen = !this.isHidden;
    this.#end(HEADINGS.has(name) ? HEADINGS : new Set([name]), stopOf(name));
    return seen;
  }

  #end(names: ReadonlySet<string>, stop: ReadonlySet<string>): void {
    let isOpen = false;
    for (const name of names) isOpen ||= (this.#count.get(name) ?? 0) > 0;
    if (!isOpen) return;
    const last = this.#open.length - 1;
    for (let i = last; i >= 0 && i > last - DEEPEST; i--) {
      const name = this.#open[i] ?? '';
      if (names.has(name)) {
        for (const ended of this.#open.splice(i)) this.#count.set(ended, (this.#count.get(ended) ?? 1) - 1);
        if (this.#hiddenAt >= i) this.#hiddenAt = -1;
        return;
      }
      if (stop.has(name)) return;
    }
  }
}
