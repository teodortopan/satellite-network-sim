// The parts of a trip beside each other, each as wide as the time it takes, with its name and
// time under it. The part the words are about is in the accent colour; a cable is hatched.

export interface TripPart {
  name: string;
  ms: number;
  cable?: boolean;
}

/** A time in ms to a tenth, as the parts of a trip are shown. */
export function tenths(ms: number): string {
  return ms.toFixed(1);
}

export class TripBar {
  readonly element = document.createElement('div');
  private shown = '';

  constructor() {
    this.element.className = 'trip-bar';
  }

  /** `active`: the numbers of the parts the words are about. */
  show(parts: readonly TripPart[], active: readonly number[]): void {
    const key = JSON.stringify([parts.map((p) => [p.name, tenths(p.ms), p.cable]), active]);
    if (key === this.shown) return;
    this.shown = key;
    const bar = document.createElement('div');
    bar.className = 'trip-bar-line';
    bar.setAttribute('aria-hidden', 'true');
    const list = document.createElement('ol');
    parts.forEach((part, i) => {
      const piece = document.createElement('i');
      piece.style.flex = `${part.ms.toFixed(3)} 1 0`;
      const item = document.createElement('li');
      item.dataset.ms = String(part.ms);
      item.textContent = part.name;
      const time = document.createElement('b');
      time.textContent = `${tenths(part.ms)} ms`;
      item.append(time);
      for (const e of [piece, item]) {
        e.classList.toggle('active', active.includes(i));
        e.classList.toggle('cable', part.cable === true);
      }
      bar.append(piece);
      list.append(item);
    });
    this.element.replaceChildren(bar, list);
  }
}

export interface Bar {
  name: string;
  value: number;
  /** The value as it is written beside its bar. */
  text: string;
}

/** A few values as bars under each other, the longest filling the width. */
export function bars(rows: readonly Bar[]): HTMLElement {
  const element = document.createElement('dl');
  element.className = 'bars';
  const most = Math.max(...rows.map((r) => r.value));
  for (const row of rows) {
    const line = document.createElement('div');
    const name = document.createElement('dt');
    name.textContent = row.name;
    const value = document.createElement('dd');
    const bar = document.createElement('i');
    bar.style.width = `${most > 0 ? (100 * row.value) / most : 0}%`;
    const text = document.createElement('span');
    text.textContent = row.text;
    value.append(bar, text);
    value.dataset.value = String(row.value);
    line.append(name, value);
    element.append(line);
  }
  return element;
}
