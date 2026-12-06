// Generate the read-only browser review from actual Git objects and the Rust engine.
import { mkdtemp, cp, readFile, writeFile, rm, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, relative } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const project = resolve(import.meta.dirname, '..');
const temp = await mkdtemp(join(tmpdir(), 'codeverse-review-demo-'));
function git(args) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=CodeVerse Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=/nonexistent-codeverse-hooks',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    {
      cwd: temp,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-12-01T00:00:00+00:00',
        GIT_COMMITTER_DATE: '2026-12-01T00:00:00+00:00',
      },
    },
  ).trim();
}
async function sources(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const result = {};
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(result, await sources(path));
    else if (/\.[cm]?[jt]sx?$/.test(path))
      result[relative(temp, path).split(sep).join('/')] = await readFile(path, 'utf8');
  }
  return result;
}
try {
  await cp(join(project, 'examples/constellation/src'), join(temp, 'src'), { recursive: true });
  const current = await sources(join(temp, 'src'));
  const app = join(temp, 'src/app.ts');
  await writeFile(app, `import './deprecated';\n${current['src/app.ts']}`);
  await writeFile(join(temp, 'src/deprecated.ts'), "export const deprecated = 'Retired module';\n");
  const baseline = await sources(join(temp, 'src'));
  git(['init', '--quiet']);
  git(['add', '.']);
  git(['commit', '--quiet', '-m', 'Baseline before retiring the deprecated module']);
  const commit = git(['rev-parse', 'HEAD']);
  await writeFile(app, current['src/app.ts']);
  await rm(join(temp, 'src/deprecated.ts'));
  const stdout = execFileSync(
    'cargo',
    [
      'run',
      '--quiet',
      '--locked',
      '-p',
      'codeverse-core',
      '--bin',
      'codeverse-review',
      '--',
      temp,
      '--commit',
      commit,
    ],
    { cwd: project, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  const review = JSON.parse(stdout);
  review.id = 'bundled-git-review';
  review.current.root = 'bundled-example';
  review.current.name = 'constellation';
  review.baseline.name = 'constellation';
  review.baselineCommit.requested = 'bundled-baseline';
  await writeFile(
    join(project, 'src/demo-review.json'),
    JSON.stringify({ review, sources: { baseline, current } }, null, 2) + '\n',
  );
  console.log(
    `Generated real Git review ${commit}: ${review.baseline.files.length} baseline / ${review.current.files.length} current files.`,
  );
  const policy = {
    schemaVersion: 1,
    rules: [
      {
        id: 'app-format-boundary',
        kind: 'forbid-dependency',
        severity: 'error',
        description:
          'Demonstration boundary: app should access formatting through its presentation layer.',
        from: ['src/app.ts'],
        to: ['src/lib/format.ts'],
      },
      { id: 'no-cycles', kind: 'no-cycles', severity: 'error' },
      {
        id: 'small-app-fanout',
        kind: 'max-fanout',
        severity: 'warning',
        from: ['src/app.ts'],
        max: 2,
      },
    ],
  };
  await writeFile(join(temp, 'codeverse.rules.json'), JSON.stringify(policy, null, 2) + '\n');
  const checked = spawnSync(
    'cargo',
    ['run', '--quiet', '--locked', '-p', 'codeverse-core', '--bin', 'codeverse-check', '--', temp],
    { cwd: project, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (checked.status !== 1)
    throw new Error(`Expected the demonstration policy to fail: ${checked.stderr}`);
  const report = JSON.parse(checked.stdout);
  report.repository = 'constellation';
  await writeFile(join(project, 'src/demo-guardian.json'), JSON.stringify(report, null, 2) + '\n');
  const audited = (format) => {
    const result = spawnSync(
      'cargo',
      [
        'run',
        '--quiet',
        '--locked',
        '-p',
        'codeverse-core',
        '--bin',
        'codeverse-audit',
        '--',
        temp,
        '--baseline',
        commit,
        '--file-only',
        '--format',
        format,
      ],
      { cwd: project, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    if (result.status !== 1)
      throw new Error(
        `Expected the demonstration audit to fail: ${result.stderr} ${result.stdout}`,
      );
    return result.stdout;
  };
  const audit = JSON.parse(audited('json'));
  await writeFile(
    join(project, 'src/demo-audit.json'),
    JSON.stringify(
      {
        id: 'bundled-audit',
        report: audit,
        markdown: audited('md'),
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `Generated Guardian example: ${report.errorCount} error / ${report.warningCount} warning from the real Rust checker.`,
  );
} finally {
  // Only remove this exact generated directory inside the OS temporary root.
  if (
    !resolve(temp).startsWith(resolve(tmpdir()) + sep) ||
    !temp.includes('codeverse-review-demo-')
  )
    throw new Error('Unexpected temporary directory');
  await rm(temp, { recursive: true, force: true });
}
