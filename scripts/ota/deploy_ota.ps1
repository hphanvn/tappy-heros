# =============================================================================
# Tappy Heroes - OTA Firmware Deploy to Cloudflare R2 (Windows PowerShell)
# =============================================================================
# Prerequisites:
#   - Wrangler CLI authenticated: npm i -g wrangler; wrangler login
#   - R2 bucket "tappyheroes-ota" + custom domain cdn.kiddoji.com
#   - PlatformIO (VS Code extension is fine - script locates pio.exe)
#
# Usage (from repo root in PowerShell):
#   .\scripts\ota\deploy_ota.ps1 -Notes "Remote OTA"
#   .\scripts\ota\deploy_ota.ps1 -SkipBuild -Notes "Remote OTA"
# =============================================================================

[CmdletBinding()]
param(
    # Format: YYYYMMDD.HHMM.BUILD# (e.g. 20261029.2205.105)
    [string]$Version,
    [string]$Notes = "Firmware update",
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

if (-not $Version) {
    $DatePart = (Get-Date -Format "yyyyMMdd")
    $TimePart = (Get-Date -Format "HHmm")
    $BuildNum = $env:GITHUB_RUN_NUMBER
    if (-not $BuildNum) { $BuildNum = $env:OTA_BUILD_NUMBER }
    if (-not $BuildNum) { $BuildNum = $env:BUILD_NUMBER }
    if (-not $BuildNum) {
        try {
            $ghOutput = (gh run list --workflow=ota-deploy.yml --limit 1 --json number 2>$null) | ConvertFrom-Json
            if ($ghOutput -and $ghOutput[0].number) {
                $BuildNum = [string]$ghOutput[0].number
            }
        } catch {}
    }
    if (-not $BuildNum) { $BuildNum = "109" }
    $Version = "$DatePart.$TimePart.$BuildNum"
}

function Resolve-CommandPath {
    param(
        [string[]]$Names,
        [string[]]$ExtraPaths = @()
    )
    foreach ($name in $Names) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) { return $cmd.Source }
        if ($cmd -and $cmd.Path) { return $cmd.Path }
    }
    foreach ($path in $ExtraPaths) {
        if ($path -and (Test-Path -LiteralPath $path)) { return $path }
    }
    return $null
}

function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(ValueFromRemainingArguments = $true)][string[]]$ArgumentList
    )
    & $FilePath @ArgumentList
    if ($LASTEXITCODE -ne 0) {
        throw ("Command failed ({0}): {1} {2}" -f $LASTEXITCODE, $FilePath, ($ArgumentList -join ' '))
    }
}

$R2Bucket = "tappyheroes-ota"
$CdnBase = "https://cdn.kiddoji.com"
$BinaryName = "firmware-v$Version.signed.bin"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$SignedBin = Join-Path $RepoRoot ".pio\build\wt32-sc01-plus\firmware.signed.bin"
$FallbackBin = Join-Path $RepoRoot ".pio\build\wt32-sc01-plus\firmware.bin"
$ManifestPath = Join-Path $env:TEMP "ota_manifest.json"

$homePath = $env:USERPROFILE
$pioCandidates = @(
    (Join-Path $homePath ".platformio\penv\Scripts\pio.exe"),
    (Join-Path $homePath ".platformio\penv\Scripts\platformio.exe")
)
$pio = Resolve-CommandPath -Names @("pio", "platformio") -ExtraPaths $pioCandidates

$wrangler = Resolve-CommandPath -Names @("wrangler") -ExtraPaths @(
    (Join-Path $homePath "AppData\Roaming\npm\wrangler.cmd"),
    (Join-Path $homePath "AppData\Roaming\npm\wrangler.ps1")
)
$npx = Resolve-CommandPath -Names @("npx.cmd", "npx")

Write-Host "=================================================="
Write-Host "  Tappy Heroes OTA Deploy to Cloudflare R2"
Write-Host "  Version: $Version  (CalVer YYYY.MM.DD.HHMM)"
Write-Host "  Repo:    $RepoRoot"
Write-Host "=================================================="

# Bake the same version string into the binary that the CDN will advertise.
$env:TH_FIRMWARE_VERSION = $Version

Push-Location $RepoRoot
try {
    if ($SkipBuild) {
        Write-Host "[1/5] Skipping build (-SkipBuild)"
    } else {
        Write-Host "[1/5] Building firmware..."
        if (-not $pio) {
            $py = Resolve-CommandPath -Names @("python", "py")
            if ($py) {
                Write-Host ("  pio.exe not on PATH - trying: {0} -m platformio" -f $py)
                & $py -m platformio run -e wt32-sc01-plus
                if ($LASTEXITCODE -ne 0) {
                    throw "PlatformIO build failed via python -m platformio. Build in VS Code (PlatformIO: Build), then re-run with -SkipBuild."
                }
            } else {
                throw "PlatformIO CLI (pio) not found. Build in VS Code (PlatformIO: Build), then re-run: .\scripts\ota\deploy_ota.ps1 -SkipBuild -Notes `"Remote OTA`""
            }
        } else {
            Write-Host ("  Using PlatformIO: {0}" -f $pio)
            Invoke-Native -FilePath $pio -ArgumentList @("run", "-e", "wt32-sc01-plus")
        }
    }

    if (Test-Path -LiteralPath $SignedBin) {
        $BinPath = $SignedBin
        Write-Host ("[2/5] Using signed binary: {0}" -f $BinPath)
    } else {
        $BinPath = $FallbackBin
        Write-Host ("[2/5] WARNING: No signed binary found, using unsigned: {0}" -f $BinPath)
    }

    if (-not (Test-Path -LiteralPath $BinPath)) {
        throw ("ERROR: No firmware binary at {0} - build first (VS Code PlatformIO: Build) or omit -SkipBuild." -f $BinPath)
    }

    $FileSize = (Get-Item -LiteralPath $BinPath).Length
    $Sha256 = (Get-FileHash -Algorithm SHA256 -Path $BinPath).Hash.ToLowerInvariant()

    Write-Host ("  File size: {0} bytes" -f $FileSize)
    Write-Host ("  SHA256:    {0}" -f $Sha256)

    function Invoke-Wrangler {
        param([string[]]$WranglerArgs)
        if ($script:wrangler) {
            Write-Host ("  Using wrangler: {0}" -f $script:wrangler)
            & $script:wrangler @WranglerArgs
            if ($LASTEXITCODE -ne 0) { throw ("wrangler failed: {0}" -f ($WranglerArgs -join ' ')) }
        } elseif ($script:npx) {
            Write-Host "  Using: npx wrangler ..."
            & $script:npx --yes wrangler @WranglerArgs
            if ($LASTEXITCODE -ne 0) { throw ("npx wrangler failed: {0}" -f ($WranglerArgs -join ' ')) }
        } else {
            throw "Wrangler not found. Install with: npm i -g wrangler ; wrangler login"
        }
    }

    Write-Host "[3/5] Uploading firmware binary to R2..."
    Invoke-Wrangler @(
        "r2", "object", "put", "$R2Bucket/ota/$BinaryName",
        "--file", $BinPath,
        "--content-type", "application/octet-stream",
        "--remote"
    )

    Write-Host "[4/5] Generating and uploading manifest.json..."
    $PublishedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $ManifestLines = @(
        '{',
        ('  "version": "{0}",' -f $Version),
        ('  "firmware_version": "{0}",' -f $Version),
        ('  "url": "{0}/ota/{1}",' -f $CdnBase, $BinaryName),
        ('  "download_url": "{0}/ota/{1}",' -f $CdnBase, $BinaryName),
        ('  "sha256": "{0}",' -f $Sha256),
        ('  "size": {0},' -f $FileSize),
        ('  "file_size": {0},' -f $FileSize),
        ('  "releaseNotes": "{0}",' -f $Notes.Replace('\', '\\').Replace('"', '\"')),
        ('  "release_notes": "{0}",' -f $Notes.Replace('\', '\\').Replace('"', '\"')),
        '  "mandatory": false,',
        '  "min_hardware_version": "1.0",',
        ('  "published_at": "{0}"' -f $PublishedAt),
        '}'
    )
    $Manifest = ($ManifestLines -join "`n") + "`n"
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($ManifestPath, $Manifest, $utf8NoBom)

    Invoke-Wrangler @(
        "r2", "object", "put", "$R2Bucket/ota/manifest.json",
        "--file", $ManifestPath,
        "--content-type", "application/json",
        "--remote"
    )

    if ($env:OTA_UPLOAD_URL -and $env:OTA_UPLOAD_TOKEN) {
        Write-Host "[4b/5] Mirroring via OTA CDN worker..."
        $uploadBase = $env:OTA_UPLOAD_URL.TrimEnd('/')
        Invoke-RestMethod -Method Put `
            -Uri "$uploadBase/ota/$BinaryName" `
            -Headers @{ Authorization = "Bearer $($env:OTA_UPLOAD_TOKEN)" } `
            -ContentType "application/octet-stream" `
            -InFile $BinPath | Out-Null
        Invoke-RestMethod -Method Put `
            -Uri "$uploadBase/ota/manifest.json" `
            -Headers @{ Authorization = "Bearer $($env:OTA_UPLOAD_TOKEN)" } `
            -ContentType "application/json" `
            -InFile $ManifestPath | Out-Null
    }

    Write-Host "[5/5] Verifying public CDN..."
    $ManifestUrl = "$CdnBase/ota/manifest.json"
    $BinaryUrl = "$CdnBase/ota/$BinaryName"

    try {
        $manifestResp = Invoke-WebRequest -Uri $ManifestUrl -UseBasicParsing
    } catch {
        throw ("ERROR: {0} not reachable ({1}). Check R2 custom domain cdn.kiddoji.com -> bucket {2}" -f $ManifestUrl, $_.Exception.Message, $R2Bucket)
    }

    if ($manifestResp.StatusCode -ne 200) {
        throw ("ERROR: {0} returned HTTP {1}" -f $ManifestUrl, $manifestResp.StatusCode)
    }
    if ($manifestResp.Content -notmatch [regex]::Escape($BinaryName)) {
        Write-Host $manifestResp.Content
        throw ("ERROR: Fetched manifest does not reference {0}" -f $BinaryName)
    }

    try {
        # Windows PowerShell 5.1 forbids setting Range via Headers hashtable.
        # Prefer curl.exe (ships with Win10+); fall back to a full GET.
        $curlExe = Resolve-CommandPath -Names @("curl.exe")
        if ($curlExe) {
            $curlOut = & $curlExe -sS -o NUL -w "%{http_code}" -r 0-0 $BinaryUrl 2>$null
            if ($LASTEXITCODE -ne 0) {
                $curlOut = & $curlExe -sS -o NUL -w "%{http_code}" -I $BinaryUrl 2>$null
            }
            $binCode = [int]("$curlOut".Trim())
        } else {
            $binResp = Invoke-WebRequest -Uri $BinaryUrl -Method Head -UseBasicParsing
            $binCode = [int]$binResp.StatusCode
        }
    } catch {
        if ($_.Exception.Response) {
            $binCode = [int]$_.Exception.Response.StatusCode
        } else {
            throw ("ERROR: {0} not reachable ({1})" -f $BinaryUrl, $_.Exception.Message)
        }
    }

    if ($binCode -ne 200 -and $binCode -ne 206) {
        throw ("ERROR: {0} returned HTTP {1}" -f $BinaryUrl, $binCode)
    }

    Write-Host "Deployment complete and CDN verified!"
    Write-Host ""
    Write-Host ("  Manifest URL:  {0}  (HTTP {1})" -f $ManifestUrl, $manifestResp.StatusCode)
    Write-Host ("  Binary URL:    {0}  (HTTP {1})" -f $BinaryUrl, $binCode)
    Write-Host ""
    Write-Host "  Trigger without USB (paired parent app):"
    Write-Host "    More -> Update hub firmware"
    Write-Host "  Or DEV serial CLI:"
    Write-Host ("    OTA {0}" -f $ManifestUrl)
    Write-Host ""
    Write-Host "=================================================="
}
finally {
    Pop-Location
}
