// The five tours, in the order the page offers them; the last step of each leads to the next.

import type { Tour } from '../tour/step';
import { brokenTour } from './broken-satellite';
import { changingTour } from './changing-path';
import { failingTour } from './many-failures';
import { networkTour } from './one-network';
import { whyTour } from './why';

export const TOURS: readonly Tour[] = [whyTour, brokenTour, changingTour, networkTour, failingTour];

/** The full page of a tour's subject, and the tour of a full page. */
export const FULL_PAGES: Readonly<Record<string, string>> = {
  failure: 'broken-satellite',
  route: 'changing-path',
  constellation: 'one-network',
  resilience: 'many-failures',
};
