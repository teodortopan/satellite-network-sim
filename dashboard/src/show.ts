// The landing page and the tours: one globe that stays while the words beside it change, the
// route the visitor chose, and the data drawer.

import { parseLinks, type CommonData, type Links } from './data/common';
import { formatCount } from './format';
import { PathPlacer, siteScenePositions } from './globe/paths';
import { Home } from './home/home';
import { Scene } from './scene/scene';
import { button, TourPlayer } from './tour/player';
import type { Tour, TourContext } from './tour/step';
import { TOURS } from './tours';
import { Journey } from './trip/journey';
import { Drawer } from './ui/drawer';

export class Show {
  private readonly screen = document.createElement('div');
  private readonly globe = document.createElement('div');
  private readonly below = document.createElement('section');
  private readonly drawer: Drawer;
  private readonly context: TourContext;
  private current: { dispose: () => void } | null = null;

  private constructor(
    root: HTMLElement,
    data: CommonData,
    readonly journey: Journey,
  ) {
    this.screen.className = 'screen';
    root.replaceChildren(this.screen, this.below);
    this.globe.className = 'screen-globe';
    this.screen.append(this.globe);
    const scene = new Scene(this.globe, data);
    this.drawer = new Drawer(root);
    const files = new Map<string, Promise<Links>>();
    this.context = {
      data,
      scene,
      journey,
      placer: new PathPlacer(scene.field, siteScenePositions(data)),
      links: (pattern) => {
        let file = files.get(pattern);
        if (file === undefined) {
          file = data.source.json(`links-${pattern}.json`, (v, c) => parseLinks(v, c, data.source.manifest.satellites));
          files.set(pattern, file);
        }
        return file;
      },
    };
    this.below.className = 'below';
    this.below.id = 'tours';
    this.fillBelow(data);
  }

  static async open(root: HTMLElement, data: CommonData): Promise<Show> {
    return new Show(root, data, await Journey.open(data));
  }

  home(): void {
    this.clear();
    const home = new Home(this.context, this.drawer);
    this.screen.prepend(home.element);
    this.below.hidden = false;
    this.current = home;
  }

  /** `stillWanted`: false once the visitor has gone elsewhere while the tour's data loaded. */
  async tour(tour: Tour, stillWanted: () => boolean): Promise<void> {
    const open = await tour.open(this.context);
    if (!stillWanted()) return;
    this.clear();
    this.below.hidden = true;
    const next = TOURS[TOURS.indexOf(tour) + 1];
    const player = new TourPlayer(tour, open, this.context, this.drawer, {
      endLabel: next === undefined ? 'Finish' : 'Next tour',
      onEnd: () => (location.hash = next === undefined ? 'explore' : next.id),
    });
    this.screen.prepend(player.element);
    this.current = player;
  }

  dispose(): void {
    this.clear();
    this.drawer.dispose();
    this.journey.dispose();
    this.context.scene.dispose();
  }

  private clear(): void {
    this.current?.dispose();
    this.current = null;
  }

  private fillBelow(data: CommonData): void {
    const title = document.createElement('h2');
    title.textContent = 'Five short tours';
    const list = document.createElement('ul');
    list.className = 'tour-list';
    for (const tour of TOURS) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${tour.id}`;
      const name = document.createElement('b');
      name.textContent = tour.title;
      const summary = document.createElement('span');
      summary.textContent = tour.summary;
      link.append(name, summary);
      item.append(link);
      list.append(item);
    }
    const numbers = document.createElement('h2');
    numbers.textContent = 'The numbers';
    const text = document.createElement('p');
    text.textContent = 'Every number on this page comes from the simulator. See this route second by second, with the settings and what was assumed.';
    const show = button('plain home-data', 'Show me the data', () => {
      if (this.current instanceof Home) this.current.showData();
    });
    const about = document.createElement('p');
    about.className = 'small-print';
    about.id = 'about-data';
    const { manifest } = data.source;
    const day = new Date(`${manifest.settings.window_start_utc}Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    about.textContent =
      `Worked out by a simulator from the public orbits of ${formatCount(data.satellites.norad.length)} Starlink satellites on ${day}. ` +
      'It is not made by SpaceX, and Starlink’s real paths are not public. Land outlines and place names: Natural Earth, public domain.';
    this.below.append(title, list, numbers, text, show, about);
  }
}
