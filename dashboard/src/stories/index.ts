// The full data of the tours: the pages of Phases 5 and 6, each with an address of its own.

import { constellationStory } from './constellation';
import { failureStory } from './failure';
import { resilienceStory } from './resilience';
import { routeStory } from './route';
import type { Story } from './story';

export const STORIES: readonly Story[] = [failureStory, routeStory, constellationStory, resilienceStory];
