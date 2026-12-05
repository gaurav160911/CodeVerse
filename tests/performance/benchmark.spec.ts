import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

test('measures actual bounded graph rendering and node selection', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const samples = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const count of [100, 500, 1000, 2000, 2001]) {
    for (const width of [1, 8]) {
      for (let run = 0; run < 3; run++) {
        await page.goto(`/tests/performance/graph.html?fixture=${count}-${width}`);
        const nodes = page.locator('.react-flow__node');
        await expect(nodes).toHaveCount(Math.min(250, count));
        await expect(nodes.first()).toHaveAttribute('data-id', 'src/f0000.ts');
        await page.waitForFunction(() =>
          document
            .querySelector('.react-flow__viewport')
            ?.getAttribute('style')
            ?.includes('scale('),
        );
        const renderMs = await page.evaluate(
          () => performance.now() - performance.getEntriesByName('graph-render-start')[0].startTime,
        );
        // Programmatic click includes React update and next paint, excluding human input/scroll delay.
        const selectionMs = await page.evaluate(async () => {
          const start = performance.now();
          (document.querySelector('.react-flow__node') as HTMLElement).click();
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          return performance.now() - start;
        });
        await expect(page.getByLabel('Selection')).toHaveText('src/f0000.ts');
        samples.push({ count, width, run, nodes: await nodes.count(), renderMs, selectionMs });
      }
    }
  }
  expect(errors).toEqual([]);
  await mkdir('tests/artifacts/benchmarks', { recursive: true });
  await writeFile(
    'tests/artifacts/benchmarks/render.json',
    JSON.stringify(
      {
        schemaVersion: 1,
        browser: browser.version(),
        mode: 'Vite development server, headless Chromium',
        samples,
      },
      null,
      2,
    ) + '\n',
  );
});
