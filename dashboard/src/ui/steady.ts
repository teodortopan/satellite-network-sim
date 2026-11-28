// Keeping the page still while a text changes many times a second. A line that says the delay
// at the clock's time is short at one second and three lines long at the next (a route, then
// no connection), and every change of its height moves everything under it. The remedy: know
// every text the element will show during the run, measure the tallest in the element itself,
// and give the element that height as its minimum, again whenever the window changes width.

/** The `count` texts most likely to be the tallest: the longest ones, each once. */
export function longestTexts(texts: Iterable<string>, count: number): string[] {
  return [...new Set(texts)].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0)).slice(0, count);
}

/** How many of the longest texts are measured. A longer text is nearly always the taller one;
 * a few are measured because line breaks depend on where the words end. */
const MEASURED = 8;

export class SteadyHeights {
  private readonly entries = new Map<HTMLElement, string[]>();
  private readonly onResize = (): void => {
    this.refresh();
  };

  constructor() {
    window.addEventListener('resize', this.onResize);
  }

  /** Reserve in `el` the height of the tallest of `texts`, the texts it will show. */
  hold(el: HTMLElement, texts: Iterable<string>): void {
    this.entries.set(el, longestTexts(texts, MEASURED));
    this.measure(el);
  }

  /** Forget every element (their reserved heights are removed). */
  clear(): void {
    for (const el of this.entries.keys()) el.style.minHeight = '';
    this.entries.clear();
  }

  refresh(): void {
    for (const el of this.entries.keys()) this.measure(el);
  }

  dispose(): void {
    this.clear();
    window.removeEventListener('resize', this.onResize);
  }

  private measure(el: HTMLElement): void {
    const candidates = this.entries.get(el) ?? [];
    const shown = el.textContent;
    el.style.minHeight = '';
    let tallest = 0;
    for (const text of candidates) {
      el.textContent = text;
      tallest = Math.max(tallest, el.getBoundingClientRect().height);
    }
    el.textContent = shown;
    if (tallest > 0) el.style.minHeight = `${Math.ceil(tallest)}px`;
  }
}
