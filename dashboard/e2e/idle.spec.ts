// The globe is drawn only when the picture changes (docs/phase-7-plan.md 1c): paused and
// untouched it is not drawn at all, and everything that changes the picture draws it again.
// The globe's canvas counts its draws in data-draws (src/globe/globe-view.ts).

import { expect, test, type Page } from '@playwright/test';
import { open, seek } from './helpers';

const draws = async (page: Page): Promise<number> => Number(await page.locator('.globe-canvas').getAttribute('data-draws'));

/** Wait until the globe is no longer drawn: no draw for 700 ms. A turn dies out over some 60
 * frames, which can take most of a minute in software WebGL on a busy machine. */
async function still(page: Page): Promise<void> {
  await expect(async () => {
    const before = await draws(page);
    await page.waitForTimeout(700);
    expect(await draws(page)).toBe(before);
  }).toPass({ timeout: 60_000 });
}

async function pause(page: Page): Promise<void> {
  const play = page.locator('.clock-play');
  if ((await play.count()) === 0) return;
  await expect(async () => {
    if ((await play.getAttribute('aria-pressed')) === 'true') await play.click();
    await page.waitForTimeout(300);
    expect(await play.getAttribute('aria-pressed')).toBe('false');
  }).toPass({ timeout: 30_000 });
}

/** `action` makes the globe draw again. */
async function drawsAfter(page: Page, what: string, action: () => Promise<unknown>): Promise<void> {
  await still(page);
  const before = await draws(page);
  await action();
  await expect.poll(() => draws(page), { message: `the globe is drawn after ${what}` }).toBeGreaterThan(before);
}

const STORIES: { id: string; actions: { what: string; press: string }[] }[] = [
  { id: 'explore', actions: [{ what: 'hiding the satellites', press: '.toggle[data-value="satellites"]' }, { what: 'swapping the places', press: '.trip-swap' }, { what: 'switching a rule off', press: '.toggle[data-value="lowest-delay"]' }] },
  { id: 'route', actions: [{ what: 'the other direction', press: '.segmented[aria-label="Direction"] button >> nth=1' }] },
  { id: 'failure', actions: [] },
  { id: 'constellation', actions: [{ what: 'hiding the ground stations', press: '.toggle[data-value="gateway"]' }, { what: 'another laser pattern', press: '.segmented[aria-label="Laser pattern"] button >> nth=0' }] },
  { id: 'resilience', actions: [] },
];

for (const { id, actions } of STORIES) {
  test(`the ${id} story draws nothing while paused, and draws again when something changes`, async ({ page }) => {
    await open(page, id);
    await pause(page);
    await still(page);
    expect(await draws(page), 'it was drawn at all').toBeGreaterThan(0);

    for (const { what, press } of actions) await drawsAfter(page, what, () => page.locator(press).click());
    if ((await page.locator('.clock').count()) > 0) await drawsAfter(page, 'moving the clock', () => seek(page, 12));
    await drawsAfter(page, 'a smaller window', () => page.setViewportSize({ width: 1100, height: 800 }));
    const globe = page.locator('.globe-canvas');
    await globe.scrollIntoViewIfNeeded();
    await drawsAfter(page, 'turning the globe', async () => {
      const box = await globe.boundingBox();
      if (box === null) throw new Error('no globe');
      const [x, y] = [box.x + box.width / 6, box.y + Math.min(box.height / 2, 200)];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 10, { steps: 4 });
      await page.mouse.up();
    });
    // The turn dies out and the globe stands still again.
    await still(page);
  });
}
