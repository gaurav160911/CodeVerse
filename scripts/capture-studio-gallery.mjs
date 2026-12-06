import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const port = Number(process.argv[2]);
if (process.argv.length !== 3 || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Pass the loopback debug port of the isolated CodeVerse test instance.');
}
const output = fileURLToPath(new URL('../target/genesis-gallery/', import.meta.url));
await mkdir(path.join(output, 'frames'), { recursive: true });
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const native = pages.filter((candidate) =>
  /^https?:\/\/tauri\.localhost\/?$/.test(candidate.url()),
);
if (native.length !== 1) throw new Error('Expected exactly one native CodeVerse WebView.');
const [page] = native;
const button = (name) => page.getByRole('button', { name, exact: true });
const workspace = (name) => button(name).click();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.setViewportSize({ width: 1440, height: 960 });
await page.emulateMedia({ reducedMotion: 'reduce' });

async function capture(name, frame) {
  await page.mouse.move(2, 2);
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  const image = await page.screenshot({ animations: 'disabled', fullPage: true, scale: 'css' });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path.join(output, name + '.png'), image);
  if (frame) {
    await page.screenshot({
      path: path.join(output, 'frames', 'frame-' + String(frame).padStart(2, '0') + '.png'),
      animations: 'disabled',
      scale: 'css',
    });
  }
  console.log(name);
}

await page.reload();
await page.getByRole('button', { name: /Explore an example/ }).click();
await page.locator('.react-flow__node[data-id="src/app.ts"]').click();
await page.getByLabel('Source of src/app.ts').waitFor();
await capture('01-architecture-explorer', 1);
await workspace('Focus connections');
await page.getByRole('region', { name: 'Architecture map' }).getByText('Clear focus').waitFor();
await capture('02-focused-graph');
await workspace('Clear focus');
if ((await button('Bookmark source').getAttribute('aria-pressed')) !== 'true')
  await button('Bookmark source').click();
await workspace('Navigate to Dashboard');
await page.getByRole('heading', { name: 'Repository dashboard' }).waitFor();
await capture('03-studio-dark');
await workspace('Navigate to Settings');
await page.getByRole('combobox', { name: 'Theme' }).selectOption('light');
await workspace('Navigate to Dashboard');
await capture('04-studio-light');
await workspace('Navigate to Settings');
await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');

await workspace('Navigate to Architecture Explorer');
await workspace('Close file preview');
await workspace('Navigate to Impact Radar');
await page.getByRole('checkbox', { name: 'Change src/lib/format.ts' }).check();
await page
  .getByRole('region', { name: 'Potentially affected files' })
  .getByRole('button', { name: /src\/app.ts/ })
  .click();
await page.locator('.evidence-step').first().waitFor();
await capture('05-impact-radar', 2);

await workspace('Navigate to Semantic Intelligence');
await workspace('Analyze symbols');
await page.getByRole('textbox', { name: 'Search semantic symbols' }).fill('formatCount');
await page.getByRole('button', { name: /formatCount FunctionDeclaration/ }).click();
await workspace('Open declaration');
await page.getByLabel('Source of src/lib/format.ts').waitFor();
await capture('06-semantic-explorer');

await workspace('Navigate to Change Intelligence');
await workspace('Review baseline');
await page.getByText('Baseline before retiring the deprecated module', { exact: true }).waitFor();
await workspace('Compare this commit');
await button('modified src/app.ts').waitFor();
await capture('07-change-intelligence', 3);
await workspace('modified src/app.ts');
await workspace('Compare source side by side');
await page
  .getByRole('region', { name: 'baseline source' })
  .getByLabel('Source of src/app.ts')
  .waitFor();
await capture('08-source-comparison');

await workspace('Navigate to Architecture Guardian');
await workspace('Run architecture checks');
await page.getByRole('heading', { name: 'Rules need attention' }).waitFor();
await capture('09-architecture-guardian');

await workspace('Navigate to Structural Change Audit');
await workspace('Review policy');
await page.getByRole('region', { name: 'Policy fingerprints' }).waitFor();
await capture('10-review-audit-policy', 4);
await workspace('Run approved audit');
await page.getByRole('heading', { name: 'Audit failed' }).waitFor();
await capture('11-audit-findings', 5);
await page.getByRole('combobox', { name: 'Kind', exact: true }).selectOption('File change');
await workspace('src/deprecated.ts');
await page.getByLabel('Source of src/deprecated.ts').waitFor();
await capture('12-committed-audit-evidence', 6);
if (errors.length) throw new Error(errors.join('\n'));
process.exit(0);
