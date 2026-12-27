// The rules for choosing a route and the causes of a break, in plain words, and each rule's
// swatch. No drawing: the landing page uses them without the route page.

import { line, strategyStyle, type Mark } from '../../theme';

/** Each rule's name, in plain words. */
export const STRATEGY_TITLES: Record<string, string> = {
  'lowest-delay': 'Always the fastest',
  'keep-until-broken': 'Keep until it breaks',
  'longest-lived': 'Stay with long-lasting satellites',
  'threshold:2ms': 'Switch only if 2 ms faster',
};

/** What each rule does, in one plain clause. */
export const STRATEGY_NOTES: Record<string, string> = {
  'lowest-delay': 'switches to the fastest path every time routes are checked',
  'keep-until-broken': 'keeps its path until a piece of it breaks',
  'longest-lived': 'picks the satellites above the two places that will stay in view the longest',
  'threshold:2ms': 'switches only to a path that is faster by more than 2 ms',
};

/** Why there is no connection, in plain words (the engine's cause names are the keys). */
export const CAUSE_TITLES: Record<string, string> = {
  ground_link_lost: 'the link between a place and its satellite was lost',
  serving_left_view: 'the satellite above a place moved out of view',
  laser_link_down: 'a laser link on the way broke',
  no_path: 'no chain of satellites joins the two places',
  no_coverage: 'no satellite is in view',
  no_gateway: 'no ground station is in reach',
  no_service: 'no service',
};

export function strategyTitle(s: string): string {
  return STRATEGY_TITLES[s] ?? s;
}

/** A rule's swatch: its line on the globe, narrowed to fit beside a name. */
export function strategySwatch(s: string): Mark {
  const style = strategyStyle(s);
  return line({ ...style, width: style.globeWidth * 0.6 });
}
