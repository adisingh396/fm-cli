param(
    [Parameter(Mandatory = $true)][string]$TestBinary,
    [Parameter(Mandatory = $true)][string]$ArtifactDirectory,
    [string]$SeedList = '17,42,91',
    [ValidateRange(1, 100)][int]$Years = 1,
    [switch]$Prodigy
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$testName = 'season::web_api::validation_tests::complete_world_records_and_award_contenders'
$binary = (Resolve-Path $TestBinary).Path
if ($SeedList -notmatch '^\d+(,\d+)*$') { throw 'SeedList must contain comma-separated integers.' }
$tests = & $binary --list 2>&1
if ($LASTEXITCODE -ne 0 -or -not ($tests -match "^${testName}: test$")) {
    throw 'TestBinary must be the cargo test executable in release/deps, not the CLI executable.'
}
if (Test-Path $ArtifactDirectory) { throw 'Use a new artifact directory; existing evidence is never overwritten.' }
$run = New-Item -ItemType Directory -Path $ArtifactDirectory
$run = $run.FullName
New-Item -ItemType Junction -Path (Join-Path $run 'data') -Target (Join-Path $repo 'data') | Out-Null
$frozenBinary = Join-Path $run 'cohort-tests.exe'
Copy-Item $binary $frozenBinary
$output = Join-Path $run 'complete-seasons.json'
$log = Join-Path $run 'run.log'
$metadata = [ordered]@{
    started_utc = [DateTime]::UtcNow.ToString('o')
    source_commit = (& git -C $repo rev-parse HEAD)
    source_status = @(& git -C $repo status --short)
    test = $testName
    seeds = $SeedList
    years = $Years
    prodigy = [bool]$Prodigy
    binary_sha256 = (Get-FileHash $frozenBinary -Algorithm SHA256).Hash
    source_binary = $binary
    output = $output
}
$metadataPath = Join-Path $run 'metadata.json'
$metadata | ConvertTo-Json -Depth 5 | Set-Content $metadataPath -Encoding UTF8
$keys = @('FM_VALIDATION_SEEDS', 'FM_VALIDATION_YEARS', 'FM_VALIDATION_OUTPUT', 'FM_ADITY_PRODIGY', 'FM_UCL_DRAW_DIAGNOSTIC')
$previous = @{}
foreach ($key in $keys) { $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
Push-Location $run
try {
    $env:FM_VALIDATION_SEEDS = $SeedList
    $env:FM_VALIDATION_YEARS = [string]$Years
    $env:FM_VALIDATION_OUTPUT = $output
    [Environment]::SetEnvironmentVariable('FM_ADITY_PRODIGY', $(if ($Prodigy) { '1' } else { $null }), 'Process')
    [Environment]::SetEnvironmentVariable('FM_UCL_DRAW_DIAGNOSTIC', $null, 'Process')
    Write-Output "Running seeds $SeedList for $Years season(s); evidence: $run"
    $errorLog = Join-Path $run 'stderr.log'
    $process = Start-Process -FilePath $frozenBinary `
        -ArgumentList @($testName, '--exact', '--ignored', '--nocapture') `
        -WorkingDirectory $run -Wait -PassThru -NoNewWindow `
        -RedirectStandardOutput $log -RedirectStandardError $errorLog
    if (Test-Path $errorLog) { Add-Content -Path $log -Value (Get-Content $errorLog) }
    $exitCode = $process.ExitCode
    $metadata['exit_code'] = $exitCode
    $metadata['finished_utc'] = [DateTime]::UtcNow.ToString('o')
    if (Test-Path $output) { $metadata['output_sha256'] = (Get-FileHash $output -Algorithm SHA256).Hash }
    $metadata | ConvertTo-Json -Depth 5 | Set-Content $metadataPath -Encoding UTF8
    if ($exitCode -ne 0) { throw "Cohort failed with exit code $exitCode. See $log" }
    Write-Output ($metadata | ConvertTo-Json -Depth 5)
} finally {
    Pop-Location
    foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process') }
}
