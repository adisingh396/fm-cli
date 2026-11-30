# El Clasico benchmark: run N simulated matches and compare against ten real
# FotMob El Clasico reports, with pass/fail bands.
#
#   powershell -File scripts/classico-bench.ps1 -Matches 10
#
# The real side is the fixture's own average (10 matches, 2024-2026), not the
# league average: El Clasico runs hot - 4.6 goals and 28 shots a game across
# these reports, against ~2.8 and ~26 for a normal league match.
param(
    [int]$Matches = 10,
    [string]$Tol = "0.20"
)

$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $PSScriptRoot
$tmp = "C:\Users\adity\AppData\Local\Temp\opencode"
$exe = "$tmp\open-football\.dev\match\target\release\dev_match.exe"
$json = "$tmp\classico.json"

if (-not (Test-Path $exe)) { throw "dev_match not built: $exe" }
if (-not (Test-Path $json)) { throw "squad export missing: $json" }

function Get-BarTable($html) {
    $ms = [regex]::Matches($html, '<div class="l">([^<]+)</div>.*?<div class="r">([^<]+)</div></div><div class="barlabel">([^<]+)</div>', 'Singleline')
    $t = @{}
    foreach ($m in $ms) {
        $h = 0; $a = 0
        [void][int]::TryParse(($m.Groups[1].Value -replace '[^0-9]', ''), [ref]$h)
        [void][int]::TryParse(($m.Groups[2].Value -replace '[^0-9]', ''), [ref]$a)
        $t[$m.Groups[3].Value] = @($h, $a)
    }
    return $t
}

# Real benchmark: home / away per team, from ten FotMob El Clasico reports.
$bench = [ordered]@{
    "goals"          = @(2.3,  2.3,  4.6)
    "shots"          = @(16.0, 12.1, 28.1)
    "on target"      = @(6.8,  6.2,  13.0)
    "passes"         = @(460.5, 379.5, 840.0)
    "saves"          = @(3.7,  4.5,  8.2)
    "tackles"        = @(16.5, 17.9, 34.4)
    "interceptions"  = @(9.3,  6.9,  16.2)
    "possession"     = @(53.8, 46.2, 100.0)
}

$tot = @{}
foreach ($k in $bench.Keys) { $tot[$k] = @(0.0, 0.0) }
$goals = 0.0

for ($i = 1; $i -le $Matches; $i++) {
    $f = "$tmp\bench$i.html"
    & $exe classico $json $f 2>&1 | Out-Null
    $h = [IO.File]::ReadAllText($f, [Text.Encoding]::UTF8)
    $score = [regex]::Match($h, '<div class="score">([^<]+)</div>').Groups[1].Value -replace '&nbsp;', '' -replace '\s', ''
    $sm = [regex]::Match($score, '(\d+)-(\d+)')
    $goals += [int]$sm.Groups[1].Value + [int]$sm.Groups[2].Value

    $t = Get-BarTable $h
    $map = @{
        "shots" = "Shots"; "on target" = "On target"; "passes" = "Passes completed"
        "saves" = "Saves"; "tackles" = "Tackles"; "interceptions" = "Interceptions"
        "possession" = "Possession (est.)"
    }
    foreach ($k in $map.Keys) {
        $pair = $t[$map[$k]]
        $tot[$k][0] += $pair[0]
        $tot[$k][1] += $pair[1]
    }
}

$tol = [double]$Tol
$rows = @()
$rows += [pscustomobject]@{
    metric = "goals/match"; real = $bench["goals"][2]
    sim = [math]::Round($goals / $Matches, 1)
}
foreach ($k in @("shots", "on target", "passes", "saves", "tackles", "interceptions")) {
    $rows += [pscustomobject]@{
        metric = "$k (total)"; real = $bench[$k][2]
        sim = [math]::Round(($tot[$k][0] + $tot[$k][1]) / $Matches, 1)
    }
}
$rows += [pscustomobject]@{
    metric = "possession (home)"; real = $bench["possession"][0]
    sim = [math]::Round($tot["possession"][0] / $Matches, 1)
}

$fail = 0
foreach ($r in $rows) {
    $delta = if ($r.real -gt 0) { ($r.sim - $r.real) / $r.real } else { 0 }
    $verdict = if ([math]::Abs($delta) -le $tol) { "PASS" } else { $fail++; "FAIL" }
    "{0,-22} real {1,7:N1}   sim {2,7:N1}   delta {3,6:N0}%   {4}" -f $r.metric, $r.real, $r.sim, ($delta * 100), $verdict
}
""
if ($fail -eq 0) { "all {0} metrics within {1:P0} of the real El Clasico average" -f $rows.Count, $tol }
else { "{0} of {1} metrics outside {2:P0}" -f $fail, $rows.Count, $tol }