// The words a newcomer may not know, each with its meaning: the one place they are written.
// say`...` makes the text of a page or a tour step, in which word('laser', 'lasers') stands for
// a word that shows its meaning on a click, a tap or the Enter key.

export const DEFINITIONS = {
  ms: { title: 'ms', meaning: 'A thousandth of a second. A blink of an eye takes about 150 of them.' },
  laser: { title: 'Laser link', meaning: 'A beam of light between two satellites that carries messages, with no cable.' },
  ground: { title: 'Ground station', meaning: 'A site with large dishes that connects the satellites to the internet’s cables.' },
  exit: { title: 'Exit point', meaning: 'The place where a customer’s messages join the rest of the internet. Each customer has one, usually the nearest.' },
  cable: { title: 'Cable', meaning: 'A glass thread that carries light, on land or on the sea bed. Most of the internet runs through these.' },
  centre: { title: 'Control centre', meaning: 'Computers on the ground that choose the path of every message in the network.' },
  spare: { title: 'Spare path', meaning: 'A second way to the same place, worked out before anything goes wrong.' },
  group: { title: 'Group', meaning: 'Satellites that fly at the same height with the same tilt.' },
} as const;

export type WordKey = keyof typeof DEFINITIONS;

export interface Word {
  key: WordKey;
  text: string;
}

/** A text with words in it that explain themselves. */
export type Rich = readonly (string | Word)[];

export const word = (key: WordKey, text: string): Word => ({ key, text });

export function say(parts: TemplateStringsArray, ...values: (string | number | Word | Rich)[]): Rich {
  const out: (string | Word)[] = [];
  const add = (v: string | Word): void => {
    const last = out.at(-1);
    if (typeof v === 'string' && typeof last === 'string') out[out.length - 1] = last + v;
    else if (v !== '') out.push(v);
  };
  parts.forEach((p, i) => {
    add(p);
    const v = values[i];
    if (v === undefined) return;
    if (typeof v === 'number') add(String(v));
    else if (typeof v === 'string' || 'key' in v) add(v);
    else v.forEach(add);
  });
  return out;
}

/** The text without its explanations, as it is read. */
export function plain(text: Rich): string {
  return text.map((p) => (typeof p === 'string' ? p : p.text)).join('');
}

/** The words of a text that have an explanation. */
export function wordsOf(text: Rich): WordKey[] {
  return text.flatMap((p) => (typeof p === 'string' ? [] : [p.key]));
}

/** The text as nodes: each explained word is a button. A number and its "ms" stay on one line:
 * a browser may break before a button even after a no-break space, so the two are wrapped. */
export function nodes(text: Rich): (Text | HTMLElement)[] {
  const out: (Text | HTMLElement)[] = [];
  text.forEach((p, i) => {
    if (typeof p !== 'string') {
      const before = text[i - 1];
      const number = p.key === 'ms' && typeof before === 'string' ? before.slice(startOfNumber(before)) : '';
      if (number === '') {
        out.push(wordButton(p));
        return;
      }
      const together = document.createElement('span');
      together.className = 'together';
      together.append(number, wordButton(p));
      out.push(together);
      return;
    }
    const next = text[i + 1];
    const end = typeof next === 'object' && next.key === 'ms' ? startOfNumber(p) : p.length;
    out.push(document.createTextNode(p.slice(0, end)));
  });
  return out;
}

/** Where the number that ends the text begins; the text's length if it ends in no number. */
function startOfNumber(text: string): number {
  return text.length - (/[\d.,]+ $/.exec(text)?.[0].length ?? 0);
}

export function wordButton({ key, text }: Word): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'word';
  button.dataset.word = key;
  button.setAttribute('aria-expanded', 'false');
  button.textContent = text;
  return button;
}

/** The little box that shows a word's meaning, for the whole page. */
export function installDefinitions(root: HTMLElement): void {
  const box = document.createElement('div');
  box.id = 'definition';
  box.className = 'definition';
  box.setAttribute('role', 'status');
  box.hidden = true;
  root.append(box);
  let open: HTMLElement | null = null;
  const close = (): void => {
    box.hidden = true;
    open?.setAttribute('aria-expanded', 'false');
    open = null;
  };
  document.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('.word') : null;
    const again = button !== null && button === open;
    close();
    if (button === null || again) return;
    const definition = DEFINITIONS[button.dataset.word as WordKey];
    open = button;
    button.setAttribute('aria-expanded', 'true');
    const title = document.createElement('b');
    title.textContent = definition.title;
    box.replaceChildren(title, definition.meaning);
    // Inside an open drawer the box has to belong to it, or it would lie behind.
    (button.closest('dialog') ?? root).append(box);
    box.hidden = false;
    const r = button.getBoundingClientRect();
    const below = r.bottom + 10 + box.offsetHeight <= innerHeight;
    box.style.left = `${Math.max(16, Math.min(innerWidth - box.offsetWidth - 16, r.left))}px`;
    box.style.top = `${below ? r.bottom + 10 : r.top - box.offsetHeight - 10}px`;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || open === null) return;
    // The first Escape closes the box, the next one what is under it.
    e.preventDefault();
    e.stopPropagation();
    close();
  }, true);
  addEventListener('hashchange', close);
  addEventListener('resize', close);
}
