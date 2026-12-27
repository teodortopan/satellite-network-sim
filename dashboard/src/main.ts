// The page: load the manifest and the shared files, then show what the address names: the
// landing page, a tour, or one of the full pages with a tour's data. A file that fails its
// checks is reported in plain words and nothing is drawn from it.

import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import './styles.css';
import './show.css';
import { DataError } from './data/check';
import { loadCommon, type CommonData } from './data/common';
import { openData } from './data/loader';
import { Show } from './show';
import { STORIES } from './stories';
import { applyTheme } from './theme';
import { FULL_PAGES, TOURS } from './tours';
import { installDefinitions } from './ui/definitions';

const DATA_URL = 'data/';
const NAME = 'Satellite network simulator';

applyTheme(document.documentElement);
installDefinitions(document.body);
const main = document.querySelector('#story') as HTMLElement;
const status = document.querySelector('#status') as HTMLElement;
const mark = document.querySelector('#mark') as HTMLElement;
const way = document.querySelector('#way') as HTMLElement;

function report(error: unknown): void {
  status.hidden = false;
  status.className = 'status error';
  status.setAttribute('role', 'alert');
  const heading = document.createElement('h2');
  const detail = document.createElement('p');
  if (error instanceof DataError) {
    heading.textContent = `The file ${error.file} could not be used, so nothing is drawn from it.`;
    detail.textContent = `${error.file}: ${error.problem}.`;
  } else {
    heading.textContent = 'The page stopped with an error.';
    detail.textContent = String(error);
  }
  status.replaceChildren(heading, detail);
  document.body.dataset.error = 'true';
  console.error(error);
}

/** The page's id in the address, before any part a page keeps its own state in (#explore?from=...). */
function pageId(): string {
  return location.hash.replace(/^#/, '').split('?')[0] ?? '';
}

function link(href: string, text: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  return a;
}

async function start(): Promise<void> {
  status.textContent = 'Loading the satellites…';
  let data: CommonData;
  try {
    data = await loadCommon(await openData(DATA_URL, (url) => fetch(url)));
  } catch (error) {
    report(error);
    return;
  }

  let show: Show | null = null;
  let unmount: (() => void) | null = null;
  let toTours = false;
  let mounting = Promise.resolve();

  /** The masthead: the name (a way home, except at home) and one way on. */
  const head = (id: string): void => {
    const home = id === '';
    mark.replaceChildren(home ? NAME : link('#explore', NAME));
    const tours = link('#explore', home ? 'Tours' : 'All tours');
    tours.addEventListener('click', (e) => {
      if (home) {
        e.preventDefault();
        document.querySelector('#tours')?.scrollIntoView({ behavior: 'smooth' });
      } else toTours = true;
    });
    const tour = TOURS.find((t) => t.id === FULL_PAGES[id]);
    way.replaceChildren(...(tour === undefined ? [] : [link(`#${tour.id}`, 'Take the tour')]), tours);
  };

  const open = (): void => {
    const id = pageId();
    const story = STORIES.find((s) => s.id === id);
    const tour = TOURS.find((t) => t.id === id);
    mounting = mounting.then(async () => {
      if (pageId() !== id) return;
      try {
        if (story !== undefined) {
          show?.dispose();
          show = null;
          unmount?.();
          unmount = null;
          head(id);
          scrollTo(0, 0);
          unmount = await story.mount({ data, root: main });
        } else {
          unmount?.();
          unmount = null;
          show ??= await Show.open(main, data);
          if (tour !== undefined) await show.tour(tour, () => pageId() === id);
          else show.home();
          head(tour === undefined ? '' : id);
          if (toTours && tour === undefined) document.querySelector('#tours')?.scrollIntoView();
          else scrollTo(0, 0);
          toTours = false;
        }
        status.hidden = true;
        delete document.body.dataset.error;
        document.body.dataset.page = story?.id ?? tour?.id ?? 'home';
        document.title = `${story?.title ?? tour?.title ?? 'A message through space'} | ${NAME}`;
      } catch (error) {
        show?.dispose();
        [show, unmount] = [null, null];
        main.replaceChildren();
        head(id);
        report(error);
      }
    });
  };
  window.addEventListener('hashchange', open);
  open();
}

void start();
