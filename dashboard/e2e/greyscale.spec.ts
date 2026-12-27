// The full data pages are black, white and greys only: no pixel has a hue. Things are told
// apart there by line style, width, dot shape and brightness, each named in text beside it. A
// full-page shot covers the text, charts and controls; a globe out of the window may not be
// drawn in it, so each globe is also checked scrolled into the window. The landing page and
// the tours have one accent colour, for what the words are about, and no other hue.

import { expect, test } from '@playwright/test';
import { expectNoHue, expectOnlyAccent, open } from './helpers';

const GLOBES: Record<string, string> = {
  failure: '.lanes',
  route: '.stage-globe',
  constellation: '.stage-globe',
  resilience: '.instant .stage-globe',
};

for (const [story, globe] of Object.entries(GLOBES)) {
  test(`the ${story} story has no colour with a hue`, async ({ page }) => {
    await open(page, story);
    await expectNoHue(page);
    await page.locator(globe).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await expectNoHue(page, 3, false);
  });
}

for (const id of ['explore', 'why', 'broken-satellite', 'changing-path', 'one-network', 'many-failures']) {
  test(`${id} has one accent colour and no other hue`, async ({ page }) => {
    await open(page, id);
    const steps = Math.max(1, await page.locator('.steps button').count());
    for (let step = 1; step <= steps; step++) {
      if (step > 1) await page.locator('.steps button').nth(step - 1).click();
      await expect(page.locator('.globe-box')).toHaveAttribute('data-look', 'still', { timeout: 30_000 });
      expect(await expectOnlyAccent(page), `the accent colour is there in step ${step}`).toBeGreaterThan(200);
    }
  });
}
