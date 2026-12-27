// The page can be understood by a visitor who has never seen the project. The landing page shows
// one thing: at most 60 words and 6 things to press. A tour's step fits the window, with every
// word that needs it explained on the spot. A full data page has a "What to try" line, a legend
// right beside its globe, the longer explanation folded under "How to read this", the files and
// settings under "Details and sources", and the globe with its controls on the first screen.

import { expect, test, type Page } from '@playwright/test';
import { open, watchErrors } from './helpers';

const GLOBES: Record<string, string> = {
  failure: '.lanes',
  route: '.stage-globe',
  constellation: '.stage-globe',
  resilience: '.instant .stage-globe',
};

/** How far apart two boxes are (0 when they touch or overlap), in CSS pixels. */
function gap(a: { x: number; y: number; width: number; height: number }, b: typeof a): number {
  const dx = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
  const dy = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
  return Math.hypot(dx, dy);
}

for (const [story, globe] of Object.entries(GLOBES)) {
  test(`the ${story} story says what to try, has a legend by its globe and folds its details`, async ({ page }) => {
    await open(page, story);
    const intro = page.locator('.story .intro');
    await expect(intro.locator('h1')).toBeVisible();
    await expect(intro.locator('.lede')).not.toBeEmpty();
    await expect(intro.locator('.try')).toBeVisible();
    await expect(intro.locator('.try')).toContainText('What to try:');
    await expect(intro.locator('.try-text')).not.toBeEmpty();

    // The folds: closed at first, opened by their summary, and not empty.
    for (const [fold, title] of [
      ['how-to-read', 'How to read this'],
      ['sources', 'Details and sources'],
    ] as const) {
      const details = intro.locator(`details.${fold}`);
      await expect(details).toHaveCount(1);
      await expect(details.locator('summary')).toHaveText(title);
      await expect(details).not.toHaveAttribute('open');
      await details.locator('summary').click();
      await expect(details).toHaveAttribute('open');
      await expect(details.locator('.fold-body')).toBeVisible();
      expect(((await details.locator('.fold-body').textContent()) ?? '').trim().length).toBeGreaterThan(40);
      await details.locator('summary').click();
    }

    // A legend with at least three marks, each with a swatch, right beside or above the globe.
    const legend = page.locator('.globe-legend').first();
    await expect(legend).toBeVisible();
    expect(await legend.locator('li').count()).toBeGreaterThanOrEqual(3);
    expect(await legend.locator('li .swatch').count()).toBe(await legend.locator('li').count());
    const g = await page.locator(globe).first().boundingBox();
    const l = await legend.boundingBox();
    expect(g !== null && l !== null && gap(g, l) < 120, `the legend lies by the globe: ${JSON.stringify({ g, l })}`).toBe(true);
  });

  test(`the ${story} story shows its globe and controls on the first screen`, async ({ page }) => {
    await open(page, story);
    const height = page.viewportSize()?.height ?? 0;
    const g = await page.locator(globe).first().boundingBox();
    expect(g, 'the globe is on the page').not.toBeNull();
    // At least half of the globe is in the first screen.
    expect((g?.y ?? height) + (g?.height ?? 0) / 2).toBeLessThanOrEqual(height);
    for (const control of ['.clock-play', '.control-bar, .scenario-bar']) {
      const c = page.locator(control).first();
      if ((await c.count()) === 0) continue;
      const box = await c.boundingBox();
      expect((box?.y ?? height) + (box?.height ?? 0), `${control} is in the first screen`).toBeLessThanOrEqual(height);
    }
  });
}

const TOURS = ['why', 'broken-satellite', 'changing-path', 'one-network', 'many-failures'];
const FULL_PAGES: Record<string, string> = { failure: 'broken-satellite', route: 'changing-path', constellation: 'one-network', resilience: 'many-failures' };

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    /** The words and things to press a visitor sees in the window, without scrolling. */
    const inView = (page: Page): Promise<{ words: string[]; controls: number }> =>
      page.evaluate(() => {
        const seen = (r: DOMRect | undefined): boolean => r !== undefined && r.width > 0 && r.top < innerHeight && r.bottom > 0;
        const words: string[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
          const parent = n.parentElement;
          if (parent === null || parent.closest('script, style, .place-label') !== null || !parent.checkVisibility()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          if (seen(range.getBoundingClientRect())) words.push(...(n.textContent ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)));
        }
        const controls = [...document.querySelectorAll<HTMLElement>('a, button, input')].filter((e) => e.checkVisibility() && seen(e.getBoundingClientRect()));
        for (const c of controls) if (c instanceof HTMLInputElement) words.push(...c.value.split(/\s+/));
        return { words, controls: controls.length };
      });

    test('the first screen says one thing: the globe, one sentence, few words, few buttons', async ({ page }) => {
      await page.goto('./');
      await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
      const { words, controls } = await inView(page);
      expect(words.length, words.join(' ')).toBeLessThanOrEqual(60);
      expect(controls).toBeLessThanOrEqual(6);
      for (const selector of ['.globe-box', '.sentence', '.trip-bar', '.home-why', '.home-pause']) {
        const box = await page.locator(selector).boundingBox();
        expect(box, `${selector} is on the page`).not.toBeNull();
        expect(Math.round((box?.y ?? height) + (box?.height ?? 0)), `${selector} is on the first screen`).toBeLessThanOrEqual(height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'nothing is cut off sideways').toBeLessThanOrEqual(width);
      // The suggestions under a name fit too.
      await page.locator('.place-box').nth(1).locator('input').fill('san');
      const list = await page.locator('.place-suggestions').nth(1).boundingBox();
      expect((list?.x ?? 0) + (list?.width ?? 9999)).toBeLessThanOrEqual(width);
    });

    for (const [i, id] of TOURS.entries()) {
      test(`the tour ${id} can be walked with the keyboard, and every dotted word explains itself`, async ({ page }) => {
        const errors = watchErrors(page);
        await open(page, id);
        const tour = page.locator('.tour');
        const steps = await page.locator('.steps button').count();
        expect(steps).toBeGreaterThanOrEqual(6);
        for (let step = 1; step <= steps; step++) {
          await expect(tour).toHaveAttribute('data-step', String(step));
          await expect(page.locator('.tour-title')).not.toBeEmpty();
          await expect(page.locator('.steps button').nth(step - 1)).toHaveAttribute('aria-current', 'step');
          expect(await page.evaluate(() => document.documentElement.scrollWidth), `step ${step} is not cut off sideways`).toBeLessThanOrEqual(width);
          for (const selector of ['.globe-box', '.tour-text', '.tour .primary']) {
            const box = await page.locator(selector).boundingBox();
            expect(Math.round((box?.y ?? height) + (box?.height ?? 0)), `${selector} of step ${step} is in the window`).toBeLessThanOrEqual(height);
          }
          for (const word of await page.locator('.tour-text .word').all()) {
            await word.focus();
            await page.keyboard.press('Enter');
            await expect(word).toHaveAttribute('aria-expanded', 'true');
            const meaning = page.locator('#definition');
            await expect(meaning).toBeVisible();
            expect(((await meaning.textContent()) ?? '').length).toBeGreaterThan(30);
            const box = await meaning.boundingBox();
            expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 9999) <= width, 'its meaning fits the window').toBe(true);
            await page.keyboard.press('Escape');
            await expect(meaning).toBeHidden();
          }
          await page.keyboard.press('ArrowRight');
        }
        const next = TOURS[i + 1];
        if (next === undefined) await expect(page.locator('.home')).toBeVisible();
        else await expect(tour).toHaveAttribute('data-tour', next);
        expect(errors).toEqual([]);
      });
    }
  });
}

test('the landing page leads to the five tours, a tour to its data, and that to the full page and back', async ({ page }) => {
  await open(page, 'explore');
  const links = page.locator('.tour-list a');
  await expect(links).toHaveCount(TOURS.length);
  for (const [i, id] of TOURS.entries()) await expect(links.nth(i)).toHaveAttribute('href', `#${id}`);
  await page.getByRole('link', { name: 'Tours' }).click();
  await expect(page.locator('#tours')).toBeInViewport();

  for (const [full, id] of Object.entries(FULL_PAGES)) {
    await open(page, id);
    await page.locator('.tour-data').click();
    const drawer = page.locator('dialog.drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('What we had to assume');
    expect(await drawer.locator('table').count()).toBeGreaterThanOrEqual(1);
    await drawer.locator('.full-page').click();
    await expect(page.locator('body')).toHaveAttribute('data-page', full);
    await expect(page.locator('.story .intro h1')).toBeVisible();
    await page.getByRole('link', { name: 'Take the tour' }).click();
    await expect(page.locator('.tour')).toHaveAttribute('data-tour', id);
  }
  await page.locator('#mark a').click();
  await expect(page.locator('.home')).toBeVisible();
});

test('a visitor who asks for less motion gets still pictures', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'broken-satellite');
  await expect(page.locator('.globe-box')).toHaveAttribute('data-look', 'still');
  await page.locator('.tour .primary').click();
  // The words of the new step, drawn: from here on nothing moves.
  await expect(page.locator('.now-state')).toHaveText('Messages are being lost');
  const t = await page.locator('.tour').getAttribute('data-t');
  await page.waitForTimeout(700);
  expect(await page.locator('.tour').getAttribute('data-t')).toBe(t);
});
