# PowerShell one-command setup for Antigravity & Cursor zero-regression harness
$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

Write-Host "[1/3] Ensuring pre-commit hook is active..." -ForegroundColor Cyan
$GitHooksDir = Join-Path $RepoRoot ".git\hooks"
if (Test-Path (Join-Path $RepoRoot ".git")) {
    if (-not (Test-Path $GitHooksDir)) {
        New-Item -ItemType Directory -Path $GitHooksDir -Force | Out-Null
    }
    Copy-Item -Path (Join-Path $RepoRoot "scripts\git-hooks\pre-commit") -Destination (Join-Path $GitHooksDir "pre-commit") -Force
}

Write-Host "[2/3] Checking Node.js runtime..." -ForegroundColor Cyan
try {
    $nodeVer = & node --version
    Write-Host "Found Node.js $nodeVer" -ForegroundColor Green
} catch {
    Write-Error "Node.js is required for invariant pre-flight checks."
}

Write-Host "[3/3] Running initial pre-flight check..." -ForegroundColor Cyan
& node (Join-Path $RepoRoot "scripts\agent\check-invariants.mjs")

Write-Host "[OK] Harness setup complete! Antigravity and Cursor are fully locked to invariant protection." -ForegroundColor Green
