import { expect, test } from '@playwright/test';

test('Semantic Intelligence shows real compiler evidence, impact and safe exports', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Semantic Intelligence', exact: true }).click();
  await page.getByRole('button', { name: 'Analyze symbols' }).click();
  await expect(page.getByRole('heading', { name: 'Semantic coverage incomplete' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search semantic symbols' }).fill('formatCount');
  await page.getByRole('button', { name: /formatCount FunctionDeclaration/ }).click();
  await expect(
    page.getByLabel('Symbol impact map').locator('.react-flow__node').first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Open declaration' }).click();
  await expect(page.getByLabel('Source of src/lib/format.ts')).toContainText('formatCount');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Semantic JSON' }).click();
  const download = await pending;
  await download.saveAs('tests/artifacts/semantic-report.json');
  expect(download.suggestedFilename()).toBe('codeverse-semantic.json');
  expect(errors).toEqual([]);
});

test('bundled project supports real graph selection, preview, search, focus and zoom', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your codebase, connected.' })).toBeVisible();
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(7);
  await expect(page.locator('.react-flow__edge')).toHaveCount(9);
  await page.locator('.react-flow__node[data-id="src/app.ts"]').click();
  await expect(page.getByLabel('Source of src/app.ts')).toContainText(
    'export async function start',
  );
  await expect(page.getByText('3 imports')).toBeVisible();
  await page.getByRole('button', { name: 'Focus connections' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  await page.getByRole('button', { name: 'Clear focus' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(7);
  await page.getByRole('textbox', { name: 'Search files' }).fill('theme');
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
  await page.getByRole('button', { name: 'Fit View', exact: true }).click();
  await page.screenshot({ path: 'tests/artifacts/explorer.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('empty search and keyboard navigation stay usable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  const search = page.getByRole('textbox', { name: 'Search files' });
  await search.fill('no-such-file');
  await expect(page.getByText('No files match this view.')).toBeVisible();
  await expect(page.getByText('No matching source files.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await search.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Source of src/app.ts')).toBeVisible();
});

test('directory drill-down, symbol candidates, impact and SVG export work', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Directory clusters', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(5);
  await page.locator('.react-flow__node[data-id="cluster:src/lib"]').click();
  await expect(page.getByRole('textbox', { name: 'Search files' })).toHaveValue('src/lib/');
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Functions & classes', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  await expect(page.getByText(/Static symbol candidates:/)).toBeVisible();
  await page.getByRole('button', { name: 'File map', exact: true }).click();
  await page
    .getByRole('region', { name: 'Repository files' })
    .getByRole('button', { name: /lib\/format.ts/ })
    .click();
  await expect(
    page.getByLabel('Source of src/lib/format.ts').locator('.syntax-keyword').first(),
  ).toBeVisible();
  await page.getByRole('checkbox', { name: 'Impact of selection' }).check();
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export SVG', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('codeverse-architecture.svg');
  await file.saveAs('tests/artifacts/architecture.svg');
});

test('Impact Radar traces a multi-file change set and opens exact import evidence', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Impact Radar', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Change src/types.ts', exact: true }).check();
  await page
    .getByRole('region', { name: 'Potentially affected files' })
    .getByRole('button', { name: /src\/app.ts/ })
    .click();
  await expect(page.getByText('Type-mediated route', { exact: true })).toBeVisible();
  await expect(page.locator('.evidence-step')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Change src/lib/format.ts', exact: true }).check();
  await expect(page.getByText('Value-import route', { exact: true })).toBeVisible();
  await expect(page.locator('.evidence-step')).toHaveCount(1);
  const evidenceMap = page.locator('.evidence-map');
  await expect(evidenceMap.locator('.react-flow__node')).toHaveCount(2);
  await expect(evidenceMap.locator('.react-flow__node').first()).toBeInViewport();
  await expect(evidenceMap.locator('.react-flow__edge')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const file = await download;
  await file.saveAs('tests/artifacts/impact-report.json');
  await page.screenshot({ path: 'tests/artifacts/impact-radar.png', fullPage: true });
  await page.getByRole('button', { name: 'src/app.ts:3', exact: true }).click();
  await expect(page.getByLabel('Source of src/app.ts').locator('.evidence-line')).toContainText(
    'formatCount',
  );
  await page.getByRole('button', { name: 'Impact Radar', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Change src/types.ts' })).toBeChecked();
});

test('Change Intelligence reviews a real bundled Git baseline and explains a deleted file', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Change Intelligence', exact: true }).click();
  await page.getByRole('button', { name: 'Review baseline', exact: true }).click();
  await expect(
    page.getByText('Baseline before retiring the deprecated module', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Compare this commit' }).click();
  await expect(page.getByText('changed source files', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /removed src\/deprecated.ts/ }).click();
  await expect(page.getByLabel('Source of src/deprecated.ts')).toContainText('Retired module');
  await page.getByRole('button', { name: 'Impact evidence', exact: true }).click();
  await page.getByRole('combobox', { name: 'Impact snapshot' }).selectOption('deleted');
  await expect(page.locator('.review-impact .react-flow__node')).toHaveCount(2);
  await page.locator('.review-impact').scrollIntoViewIfNeeded();
  await expect(page.locator('.review-impact .react-flow__node').first()).toBeInViewport();
  await page.getByRole('button', { name: 'src/app.ts:1', exact: true }).click();
  await expect(page.getByLabel('Source of src/app.ts').locator('.evidence-line')).toContainText(
    "import './deprecated'",
  );
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Review JSON' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('codeverse-review.json');
  await download.saveAs('tests/artifacts/change-review.json');
  await page.getByRole('button', { name: 'Close source' }).click();
  await page.screenshot({ path: 'tests/artifacts/change-intelligence.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Architecture Guardian uses real rule findings, opens evidence and exports its policy', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Architecture Guardian', exact: true }).click();
  await page.getByRole('button', { name: 'Run architecture checks' }).click();
  await expect(page.getByRole('heading', { name: 'Rules need attention' })).toBeVisible();
  await expect(page.locator('.guardian-finding')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Finding severity' }).selectOption('error');
  await expect(page.locator('.guardian-finding')).toHaveCount(1);
  await page.getByRole('button', { name: /src\/app.ts:3/ }).click();
  await expect(page.getByLabel('Source of src/app.ts').locator('.evidence-line')).toContainText(
    'formatCount',
  );
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardian JSON' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('codeverse-guardian.json');
  await download.saveAs('tests/artifacts/guardian-report.json');
  await page.getByRole('button', { name: 'Close source' }).click();
  await page.getByRole('combobox', { name: 'Finding severity' }).selectOption('all');
  await page.screenshot({ path: 'tests/artifacts/architecture-guardian.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Structural Change Audit exposes policy approval, deleted source, and a safe report', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Structural Change Audit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Run approved audit' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review policy', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Policy fingerprints' })).toContainText(
    /Current policy SHA-256/,
  );
  await page.getByRole('button', { name: 'Run approved audit' }).click();
  await expect(page.getByRole('heading', { name: 'Audit failed' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kind', exact: true }).selectOption('File change');
  await page.getByRole('button', { name: 'src/deprecated.ts', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Review source' })).toContainText(
    'COMMITTED BASELINE',
  );
  await expect(page.getByLabel('Source of src/deprecated.ts')).toContainText('Retired module');
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
  const file = await wait;
  expect(file.suggestedFilename()).toBe('codeverse-audit.json');
  await file.saveAs('tests/artifacts/change-audit.json');
  await page.screenshot({ path: 'tests/artifacts/studio-audit.png', fullPage: true });
});

test('Studio keyboard search and layout survive a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: /Search commands/ });
  await expect(search).toBeFocused();
  await search.fill('formatCount');
  await page.keyboard.press('Enter');
  await expect(
    page.getByLabel('Source of src/lib/format.ts').locator('.evidence-line'),
  ).toContainText('formatCount');
  await page.getByRole('button', { name: 'Bookmark source', exact: true }).click();
  await page.getByRole('button', { name: 'Navigate to Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('light');
  await page.getByRole('checkbox', { name: 'Show file explorer' }).uncheck();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await expect(page.getByRole('region', { name: 'Repository files' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Navigate to Dashboard', exact: true }).click();
  await expect(page.getByRole('button', { name: 'src/lib/format.ts', exact: true })).toBeVisible();
  await page.screenshot({ path: 'tests/artifacts/studio-dashboard-light.png', fullPage: true });
  await page.getByRole('button', { name: 'Navigate to Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Reset layout', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Show file explorer' })).toBeChecked();
});

test('compares committed and current source at the same path', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Explore an example/ }).click();
  await page.getByRole('button', { name: 'Change Intelligence', exact: true }).click();
  await page.getByRole('button', { name: 'Review baseline', exact: true }).click();
  await page.getByRole('button', { name: 'Compare this commit', exact: true }).click();
  await page.getByRole('button', { name: 'modified src/app.ts', exact: true }).click();
  await page.getByRole('button', { name: 'Compare source side by side' }).click();
  const baseline = page.getByRole('region', { name: 'baseline source', exact: true });
  const current = page.getByRole('region', { name: 'current source', exact: true });
  await expect(baseline.getByLabel('Source of src/app.ts')).toContainText("import './deprecated'");
  await expect(current.getByLabel('Source of src/app.ts')).toContainText(
    'export async function start',
  );
  await expect(current.getByLabel('Source of src/app.ts')).not.toContainText(
    "import './deprecated'",
  );
});
