// What a tour is made of: steps, each a question, its answer in a few sentences, and one
// picture. The words are data (Rich), so a test can read every tour without a browser.

import type { CommonData, Links } from '../data/common';
import type { Look } from '../globe/look';
import type { PathPlacer } from '../globe/paths';
import type { Pen, Scene } from '../scene/scene';
import type { Journey } from '../trip/journey';
import type { Rich } from '../ui/definitions';
import type { DrawerContent } from '../ui/drawer';
import type { Bar, TripPart } from '../ui/trip-bar';

export interface Step {
  title: string;
  text: Rich;
  look: Look;
  /** The seconds of the position window this step shows, and how many pass in one second on the
   * page. A step that shows one moment has the same start and end. */
  time: { from_s: number; to_s: number; speed: number };
  /** How the satellites and laser links look during this step. */
  enter?: (scene: Scene) => void;
  /** The parts of the trip, and the numbers of those the words are about. */
  trip?: { parts: readonly TripPart[]; active: readonly number[] };
  bars?: readonly Bar[];
  /** What is true at window second `t`: a short line, and a smaller one about the time. */
  now?: (t: number) => { state: string; clock: string };
  /** Paint the picture at window second `t`. */
  paint: (pen: Pen, t: number) => void;
}

export interface TourContext {
  data: CommonData;
  scene: Scene;
  journey: Journey;
  placer: PathPlacer;
  /** The planned laser links of a layout. */
  links: (pattern: string) => Promise<Links>;
}

export interface OpenTour {
  /** Asked again whenever `onChange` calls: a step may wait for a number still being worked out. */
  steps: () => readonly Step[];
  onChange?: (changed: () => void) => () => void;
  data: DrawerContent;
}

export interface Tour {
  /** The tour's place in the address (#why). */
  id: string;
  /** The question it answers. */
  title: string;
  summary: string;
  open: (context: TourContext) => Promise<OpenTour>;
}
