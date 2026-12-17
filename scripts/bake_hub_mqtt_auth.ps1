#Requires -Version 5.1
<#
.SYNOPSIS
  Inject Hub MQTT broker credentials over USB serial after a factory flash.

.DESCRIPTION
  Factory-dev / factory-release wipe NVS (including mqtt_user / mqtt_pass) on first
  boot of each new wipe token. If the firmware was built without HUB_MQTT_* baked
  in, the hub stays on "Waiting for cloud..." / Pair-but-auth-missing until you
  run MQTTAUTH.

  Credential file lookup (first with a real HUB_MQTT_USERNAME wins):
    1. app/.env.production
    2. app/.env.local
    3. secrets/mqtt.env

  Then sends over USB Serial CLI:
    MQTT <broker_uri>
    MQTTAUTH <user> <pass>
    STATUS

  Requires a DEV or FACTORY-DEV image (USB CLI compiled in). RELEASE / FACTORY-RELEASE
  have no Serial CLI — rebuild with bake, or flash factory-dev first.

.PARAMETER Port
  Serial port (e.g. COM5). If omitted, picks the only available COM port, or the
  first that looks like an ESP32 USB CDC device.

.PARAMETER EnvFile
  Path to mqtt env file. Default: auto-detect (prefers app\.env.production).

.PARAMETER Baud
  Serial baud. Default: 115200

.PARAMETER SkipBroker
  Do not send the MQTT <uri> command (auth only).

.PARAMETER StatusOnly
  Only send STATUS (no MQTTAUTH). Useful to verify after a previous bake.

.PARAMETER WaitSeconds
  Seconds to wait after opening the port for boot/CLI (default 3).

.EXAMPLE
  # Uses app\.env.production automatically when HUB_MQTT_* is set there:
  .\scripts\bake_hub_mqtt_auth.ps1

.EXAMPLE
  .\scripts\bake_hub_mqtt_auth.ps1 -Port COM7

.EXAMPLE
  .\scripts\bake_hub_mqtt_auth.ps1 -EnvFile C:\dev\hero-forge\app\.env.production -Port COM5

.EXAMPLE
  .\scripts\bake_hub_mqtt_auth.ps1 -StatusOnly -Port COM5
#>

[CmdletBinding()]
param(
    [string]$Port = "",
    [string]$EnvFile = "",
    [int]$Baud = 115200,
    [switch]$SkipBroker,
    [switch]$StatusOnly,
    [int]$WaitSeconds = 3
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Get-RepoRoot {
    $here = $PSScriptRoot
    if (-not $here) { $here = Split-Path -Parent $MyInvocation.MyCommand.Path }
    return (Resolve-Path (Join-Path $here "..")).Path
}

function Test-RealMqttUser {
    param([string]$User)
    if ([string]::IsNullOrWhiteSpace($User)) { return $false }
    $bad = @("replace-me", "changeme", "TODO", "todo")
    return $bad -notcontains $User
}

function Read-MqttEnv {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Env file not found: $Path"
    }
    $map = @{}
    Get-Content -LiteralPath $Path | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#") -or ($line.IndexOf("=") -lt 1)) { return }
        $key, $value = $line.Split("=", 2)
        $value = $value.Trim().Trim("'").Trim('"')
        $map[$key.Trim()] = $value
    }
    return $map
}

function Resolve-MqttEnvFile {
    param([string]$RepoRoot, [string]$Explicit)
    if ($Explicit) {
        if (-not (Test-Path -LiteralPath $Explicit)) {
            throw "Env file not found: $Explicit"
        }
        return (Resolve-Path -LiteralPath $Explicit).Path
    }

    $candidates = @(
        (Join-Path $RepoRoot "app\.env.production"),
        (Join-Path $RepoRoot "app\.env.local"),
        (Join-Path $RepoRoot "secrets\mqtt.env")
    )

    foreach ($path in $candidates) {
        if (-not (Test-Path -LiteralPath $path)) { continue }
        $map = Read-MqttEnv -Path $path
        if (Test-RealMqttUser -User $map["HUB_MQTT_USERNAME"]) {
            return (Resolve-Path -LiteralPath $path).Path
        }
    }

    foreach ($path in $candidates) {
        if (Test-Path -LiteralPath $path) {
            return (Resolve-Path -LiteralPath $path).Path
        }
    }

    throw @"
No MQTT env file found. Expected one of:
  app\.env.production
  app\.env.local
  secrets\mqtt.env

Create/fill HUB_MQTT_USERNAME and HUB_MQTT_PASSWORD (hub user, not only VITE_MQTT_*).
"@
}

function ConvertTo-HubMqttsUri {
    param([string]$BrokerUrl)
    if ([string]::IsNullOrWhiteSpace($BrokerUrl)) {
        return "mqtts://your-broker.emqxsl.com:8883"
    }
    if ($BrokerUrl.StartsWith("mqtts://") -or $BrokerUrl.StartsWith("mqtt://")) {
        return $BrokerUrl
    }
    try {
        $u = [Uri]$BrokerUrl
        $hostName = if ($u.Host) { $u.Host } else { "your-broker.emqxsl.com" }
        return "mqtts://${hostName}:8883"
    } catch {
        return "mqtts://your-broker.emqxsl.com:8883"
    }
}

function Find-HubSerialPort {
    $ports = [System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object
    if (-not $ports -or $ports.Count -eq 0) {
        throw "No COM ports found. Plug in the hub (USB) and try again."
    }
    if ($ports.Count -eq 1) {
        Write-Host "[Serial] Using only available port: $($ports[0])"
        return $ports[0]
    }

    $preferred = @()
    try {
        $preferred = @(Get-CimInstance Win32_SerialPort -ErrorAction SilentlyContinue |
            Where-Object {
                $_.Name -match 'USB|UART|CP210|CH340|Espress|Serial Device' -or
                $_.Description -match 'USB|UART|CP210|CH340|Espress'
            } |
            ForEach-Object { $_.DeviceID } |
            Where-Object { $_ -in $ports })
    } catch { }

    if ($preferred.Count -eq 1) {
        Write-Host "[Serial] Auto-selected USB serial: $($preferred[0])"
        return $preferred[0]
    }

    Write-Host "Multiple COM ports found:"
    $ports | ForEach-Object { Write-Host "  - $_" }
    throw "Pass -Port COMx explicitly (e.g. -Port COM5)."
}

function Send-HubCommand {
    param(
        [System.IO.Ports.SerialPort]$Serial,
        [string]$Command,
        [int]$ReadMs = 1500
    )
    Write-Host ">>> $Command"
    $Serial.WriteLine($Command)
    Start-Sleep -Milliseconds $ReadMs
    $chunk = $Serial.ReadExisting()
    if ($chunk) {
        Write-Host $chunk
    }
    return $chunk
}

# --- main --------------------------------------------------------------------

$repoRoot = Get-RepoRoot
$EnvFile = Resolve-MqttEnvFile -RepoRoot $repoRoot -Explicit $EnvFile

Write-Host "=================================================="
Write-Host "  Tappy Heroes — Bake Hub MQTT Auth (USB)"
Write-Host "=================================================="
Write-Host "Env file : $EnvFile"
Write-Host "Baud     : $Baud"

$envMap = Read-MqttEnv -Path $EnvFile
$user = $envMap["HUB_MQTT_USERNAME"]
$pass = $envMap["HUB_MQTT_PASSWORD"]
$brokerRaw = $envMap["HUB_MQTT_BROKER_URL"]
if (-not $brokerRaw) { $brokerRaw = $envMap["VITE_MQTT_BROKER_URL"] }
$brokerUri = ConvertTo-HubMqttsUri -BrokerUrl $brokerRaw

if (-not $StatusOnly) {
    if (-not (Test-RealMqttUser -User $user)) {
        $viteUser = $envMap["VITE_MQTT_USERNAME"]
        $hint = ""
        if (Test-RealMqttUser -User $viteUser) {
            $hint = "`nFound VITE_MQTT_USERNAME in that file — Hub bake needs HUB_MQTT_USERNAME / HUB_MQTT_PASSWORD (hub EMQX user)."
        }
        throw "HUB_MQTT_USERNAME is empty or placeholder in $EnvFile$hint"
    }
    if ([string]::IsNullOrWhiteSpace($pass) -or $pass -eq "replace-me") {
        throw "HUB_MQTT_PASSWORD is empty or still 'replace-me' in $EnvFile"
    }
}

if (-not $Port) {
    $Port = Find-HubSerialPort
}
Write-Host "Port     : $Port"
Write-Host "Broker   : $brokerUri"
if (-not $StatusOnly) {
    Write-Host "User     : $user"
}

Add-Type -AssemblyName System.IO.Ports
$serial = New-Object System.IO.Ports.SerialPort $Port, $Baud
$serial.NewLine = "`n"
$serial.ReadTimeout = 500
$serial.WriteTimeout = 2000
$serial.DtrEnable = $true
$serial.RtsEnable = $true

try {
    $serial.Open()
} catch {
    throw "Could not open $Port : $($_.Exception.Message)`nClose PlatformIO Serial Monitor / other terminals using this port first."
}

try {
    Write-Host "`n[Serial] Waiting ${WaitSeconds}s for hub CLI..."
    Start-Sleep -Seconds $WaitSeconds
    [void]$serial.ReadExisting()

    [void](Send-HubCommand -Serial $serial -Command "STATUS" -ReadMs 2000)

    if (-not $StatusOnly) {
        if (-not $SkipBroker) {
            [void](Send-HubCommand -Serial $serial -Command "MQTT $brokerUri" -ReadMs 1200)
        }
        [void](Send-HubCommand -Serial $serial -Command "MQTTAUTH $user $pass" -ReadMs 1500)
        Write-Host "`n[Serial] Re-checking STATUS..."
        $status = Send-HubCommand -Serial $serial -Command "STATUS" -ReadMs 2500

        $okAuth = $status -match 'MQTT Auth:\s+configured'
        $missing = $status -match 'MQTT Auth:\s+MISSING'
        $mqttUp = $status -match 'MQTT Broker:.*\[CONNECTED\]'

        Write-Host ""
        if ($missing) {
            Write-Host "[FAIL] Hub still reports MQTT Auth MISSING." -ForegroundColor Red
            Write-Host "       Confirm this is a DEV / FACTORY-DEV build (RELEASE has no CLI)."
            exit 2
        }
        if ($okAuth) {
            Write-Host "[OK] MQTT auth is configured in NVS." -ForegroundColor Green
        } else {
            Write-Host "[WARN] Could not parse 'MQTT Auth: configured' from STATUS." -ForegroundColor Yellow
            Write-Host "       If your firmware is older than the Pair-QR PR, look for 'MQTT credentials' / CONNECTED instead."
        }
        if ($mqttUp) {
            Write-Host "[OK] MQTT broker CONNECTED — Pair QR should unlock shortly." -ForegroundColor Green
        } else {
            Write-Host "[INFO] Broker not CONNECTED yet (Wi-Fi / TLS may still be coming up)." -ForegroundColor Cyan
            Write-Host "       Join home Wi-Fi if needed, then re-run with -StatusOnly."
        }
    } else {
        Write-Host "`n[StatusOnly] Done."
    }
} finally {
    if ($serial.IsOpen) { $serial.Close() }
    $serial.Dispose()
}

Write-Host "`nDone."
