param(
    [string] $MsiPath,
    [string] $AuditPath
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')
if (!$MsiPath) { $MsiPath = Join-Path $root 'target/release/bundle/msi/CodeVerse_1.0.0_x64_en-US.msi' }
if (!$AuditPath) { $AuditPath = Join-Path $root 'target/debug/codeverse-audit.exe' }
$msi = (Resolve-Path -LiteralPath $MsiPath).Path
$audit = (Resolve-Path -LiteralPath $AuditPath).Path
$git = (Get-Command git.exe).Source
$test = Join-Path $root ('target/msi-smoke-' + [Guid]::NewGuid().ToString('N'))
$extract = Join-Path $test 'Extracted Studio Café'
$fixture = Join-Path $test 'Fixture Café'
New-Item -ItemType Directory -Path $extract, $fixture | Out-Null

$log = Join-Path $test 'extract.log'
$arguments = '/a "{0}" /qn TARGETDIR="{1}" /l*v "{2}"' -f $msi, $extract, $log
$extractor = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32/msiexec.exe') -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
if ($extractor.ExitCode -ne 0) { throw "Windows Installer administrative extraction failed (exit $($extractor.ExitCode)); see $log" }
$manifests = @(Get-ChildItem -LiteralPath $extract -Recurse -File -Filter runtime.json)
$apps = @(Get-ChildItem -LiteralPath $extract -Recurse -File -Filter codeverse.exe)
if ($manifests.Count -ne 1 -or $apps.Count -ne 1) { throw 'Expected one installed app and one compiler manifest in the administrative image' }
$manifest = Get-Content -LiteralPath $manifests[0].FullName -Raw | ConvertFrom-Json -AsHashtable
$runtime = $manifests[0].Directory.FullName
if ((Split-Path -Parent $runtime) -ne $apps[0].Directory.FullName) { throw 'Compiler runtime is not adjacent to the Windows app' }
foreach ($entry in $manifest.hashes.GetEnumerator()) {
    if ($entry.Key -notmatch '^(node\.exe|worker\.cjs|typescript\.cjs|NODE-LICENSE\.txt|TYPESCRIPT-LICENSE\.txt|lib/lib[\w.]*\.d\.ts)$') {
        throw 'An unexpected entry was found in the compiler manifest'
    }
    $digest = (Get-FileHash -LiteralPath (Join-Path $runtime $entry.Key) -Algorithm SHA256).Hash
    if ($digest -ne $entry.Value) { throw "Compiler resource integrity mismatch for $($entry.Key)" }
}

$utf8 = [Text.UTF8Encoding]::new($false)
$policy = '{"schemaVersion":1,"rules":[{"id":"no-cycles","kind":"no-cycles"}]}'
[IO.File]::WriteAllText((Join-Path $fixture 'codeverse.rules.json'), $policy + [char]10, $utf8)
[IO.File]::WriteAllText((Join-Path $fixture 'legacy.ts'), 'export function legacy() { return 1; }' + [char]10, $utf8)
[IO.File]::WriteAllLines((Join-Path $fixture 'app.ts'), @("import { legacy } from './legacy';", 'export function run() { return legacy(); }'), $utf8)
& $git -C $fixture init --quiet
if ($LASTEXITCODE -ne 0) { throw 'Cannot create synthetic Git fixture' }
& $git -C $fixture -c core.autocrlf=false add .
if ($LASTEXITCODE -ne 0) { throw 'Cannot stage synthetic Git fixture' }
& $git -C $fixture -c core.hooksPath=.git/no-hooks -c user.name='CodeVerse QA' -c user.email='fixture@example.invalid' -c commit.gpgsign=false commit --quiet -m 'Reviewed demo baseline'
if ($LASTEXITCODE -ne 0) { throw 'Cannot commit synthetic Git fixture' }
$baseline = (& $git -C $fixture rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Cannot find synthetic Git fixture baseline' }
Remove-Item -LiteralPath (Join-Path $fixture 'legacy.ts')
[IO.File]::WriteAllText((Join-Path $fixture 'app.ts'), 'export function run() { return 2; }' + [char]10, $utf8)
$pathBefore = $env:PATH
try {
    $env:PATH = "$(Join-Path $env:SystemRoot 'System32');$env:SystemRoot;$(Split-Path -Parent $git)"
    if (Get-Command node,npm,rustc -ErrorAction SilentlyContinue) {
        throw 'Unexpected developer tools are available on the test PATH'
    }
    $report = (& $audit $fixture --baseline $baseline --runtime $runtime | ConvertFrom-Json)
    if ($LASTEXITCODE -ne 0 -or $report.status -ne 'passed' -or $report.semantic.status -ne 'complete' -or $report.semantic.symbolImpact.deleted.totalAffected -lt 1) {
        throw 'The extracted runtime did not recover compiler-backed deleted-symbol evidence'
    }
} finally {
    $env:PATH = $pathBefore
}
$summary = [ordered]@{
    schemaVersion = 1
    mode = 'administrative-extraction'
    runtimeFiles = $manifest.hashes.Count
    compiler = $report.semantic.status
    audit = $report.status
    deletedSymbolPaths = $report.semantic.symbolImpact.deleted.totalAffected
    developerToolsOnPath = $false
}
$summary | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $root 'target/release/bundle/msi-smoke.json') -Encoding utf8
$summary | ConvertTo-Json
