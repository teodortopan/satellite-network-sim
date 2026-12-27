// "Show me the data": a panel over the words with the numbers behind the picture. The globe
// stays in sight beside it on a wide window. It is a dialog element, so the Escape key closes it
// and the keyboard stays inside while it is open.

export interface DrawerContent {
  title: string;
  /** Built when the drawer opens; `stop` is called when it closes. */
  build: (body: HTMLElement) => (() => void) | undefined;
}

export class Drawer {
  readonly element = document.createElement('dialog');
  private readonly title = document.createElement('h2');
  private readonly body = document.createElement('div');
  private stop: (() => void) | undefined;

  constructor(host: HTMLElement) {
    this.element.className = 'drawer';
    const top = document.createElement('div');
    top.className = 'drawer-top';
    this.title.id = 'drawer-title';
    this.element.setAttribute('aria-labelledby', this.title.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'plain drawer-close';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.element.close());
    top.append(this.title, close);
    this.body.className = 'drawer-body';
    this.element.append(top, this.body);
    // A press beside the panel closes it.
    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) this.element.close();
    });
    this.element.addEventListener('close', () => this.empty());
    host.append(this.element);
  }

  get open(): boolean {
    return this.element.open;
  }

  show(content: DrawerContent): void {
    this.empty();
    this.title.textContent = content.title;
    this.element.showModal();
    this.stop = content.build(this.body);
    this.element.scrollTop = 0;
  }

  dispose(): void {
    if (this.element.open) this.element.close();
    this.empty();
    this.element.remove();
  }

  private empty(): void {
    this.stop?.();
    this.stop = undefined;
    this.body.replaceChildren();
  }
}

/** A heading and paragraphs of a drawer. */
export function section(title: string, ...content: (string | Node)[]): HTMLElement {
  const element = document.createElement('section');
  const h = document.createElement('h3');
  h.textContent = title;
  element.append(h);
  for (const c of content) {
    if (typeof c !== 'string') element.append(c);
    else {
      const p = document.createElement('p');
      p.textContent = c;
      element.append(p);
    }
  }
  return element;
}

/** A small table: the first column names the rows. */
export function table(columns: readonly string[], rows: readonly (readonly string[])[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'drawer-table';
  const t = document.createElement('table');
  const head = t.createTHead().insertRow();
  for (const c of ['', ...columns]) {
    const th = document.createElement('th');
    if (c !== '') th.scope = 'col';
    th.textContent = c;
    head.append(th);
  }
  const body = t.createTBody();
  for (const [name = '', ...cells] of rows) {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = name;
    tr.append(th);
    for (const c of cells) tr.insertCell().textContent = c;
  }
  wrap.append(t);
  return wrap;
}

/** The way from a drawer to a full page. */
export function fullPage(id: string, text: string): HTMLElement {
  const p = document.createElement('p');
  const a = document.createElement('a');
  a.href = `#${id}`;
  a.className = 'full-page';
  a.textContent = text;
  p.append(a);
  return p;
}
