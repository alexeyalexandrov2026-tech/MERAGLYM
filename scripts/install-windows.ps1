<#
.SYNOPSIS
  Downloads the MERAGLYM desktop app for Windows from GitHub Releases, checks
  its SHA-256 and installs it for the current user.

.DESCRIPTION
  1. Downloads SHA256SUMS.txt and the install archive of the release.
  2. Checks the archive against SHA256SUMS.txt, unpacks it and checks the
     installer against the SHA256SUMS.txt inside the archive.
  3. Runs the installer (per-user, no administrator rights needed) and starts
     MERAGLYM.

  Any mismatch stops the script before anything is installed.

.EXAMPLE
  # Latest release, in PowerShell:
  irm https://raw.githubusercontent.com/alexeyalexandrov2026-tech/MERAGLYM/main/scripts/install-windows.ps1 | iex

.EXAMPLE
  # A specific release, keeping the downloaded files in the Downloads folder:
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/alexeyalexandrov2026-tech/MERAGLYM/main/scripts/install-windows.ps1))) -Version v0.1.3 -KeepFiles
#>
param(
  # Release tag such as v0.1.3, or "latest".
  [string]$Version = 'latest',
  # Show the installer window instead of installing silently.
  [switch]$Interactive,
  # Do not start MERAGLYM after installing.
  [switch]$NoLaunch,
  # Keep the downloaded archive (in your Downloads folder) instead of deleting it.
  [switch]$KeepFiles
)

function Install-Meraglym {
  param([string]$Version, [switch]$Interactive, [switch]$NoLaunch, [switch]$KeepFiles)

  $ErrorActionPreference = 'Stop'
  # Without this, Windows PowerShell 5.1 downloads very slowly.
  $ProgressPreference = 'SilentlyContinue'
  # GitHub needs TLS 1.2; older Windows PowerShell may not offer it by default.
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = 'alexeyalexandrov2026-tech/MERAGLYM'
  $base = if ($Version -eq 'latest') { "https://github.com/$repo/releases/latest/download" } else { "https://github.com/$repo/releases/download/$Version" }

  # Read "<sha256>  <file name>" lines into a name -> hash table.
  function Read-Sums([string]$Path) {
    $sums = @{}
    foreach ($line in @(Get-Content -LiteralPath $Path)) {
      if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') { $sums[$Matches[2]] = $Matches[1].ToLowerInvariant() }
    }
    return $sums
  }
  function Get-Sha256([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }

  $work = Join-Path ([IO.Path]::GetTempPath()) ("MERAGLYM-install-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Path $work -Force | Out-Null
  try {
    Write-Host "MERAGLYM installer: downloading the checksum list ($Version)..."
    $sumsPath = Join-Path $work 'SHA256SUMS.txt'
    Invoke-WebRequest -Uri "$base/SHA256SUMS.txt" -OutFile $sumsPath -UseBasicParsing
    $sums = Read-Sums $sumsPath
    $zipName = @($sums.Keys | Where-Object { $_ -like 'MERAGLYM-*-windows-x64.zip' }) | Select-Object -First 1
    if (-not $zipName) { throw "This release has no Windows install archive listed in SHA256SUMS.txt." }

    Write-Host "Downloading $zipName (about 140 MB)..."
    $zipPath = Join-Path $work $zipName
    Invoke-WebRequest -Uri "$base/$zipName" -OutFile $zipPath -UseBasicParsing
    $zipHash = Get-Sha256 $zipPath
    if ($zipHash -ne $sums[$zipName]) { throw "SHA-256 of $zipName does not match SHA256SUMS.txt (got $zipHash). The download is damaged or was changed; nothing was installed." }
    Write-Host "Archive SHA-256 OK: $zipHash"

    $unpacked = Join-Path $work 'unpacked'
    Expand-Archive -LiteralPath $zipPath -DestinationPath $unpacked -Force
    # "MERAGLYM-Setup-<v>.exe" since 0.2.0, "MERAGLYM Setup <v>.exe" before.
    $setup = Get-ChildItem -LiteralPath $unpacked -Filter 'MERAGLYM*Setup*.exe' | Select-Object -First 1
    if (-not $setup) { throw "No installer found in $zipName." }
    $inner = Read-Sums (Join-Path $unpacked 'SHA256SUMS.txt')
    $setupHash = Get-Sha256 $setup.FullName
    if ($setupHash -ne $inner[$setup.Name]) { throw "SHA-256 of $($setup.Name) does not match the archive's SHA256SUMS.txt; nothing was installed." }
    Write-Host "Installer SHA-256 OK: $setupHash"

    # A running copy would block the update.
    Get-Process -Name MERAGLYM -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

    Write-Host "Installing $($setup.Name)..."
    $installerArgs = if ($Interactive) { @() } else { @('/S') }
    $proc = if ($installerArgs.Count) { Start-Process -FilePath $setup.FullName -ArgumentList $installerArgs -PassThru } else { Start-Process -FilePath $setup.FullName -PassThru }
    $null = $proc.Handle  # keeps ExitCode readable on Windows PowerShell 5.1
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) { throw "The installer exited with code $($proc.ExitCode)." }

    $app = Join-Path $env:LOCALAPPDATA 'Programs\meraglym-open-intelligence\MERAGLYM.exe'
    if (-not (Test-Path -LiteralPath $app)) { throw "MERAGLYM.exe was not found at $app after installing." }
    Write-Host "Installed: $app"

    if ($KeepFiles) {
      $downloads = Join-Path $env:USERPROFILE 'Downloads'
      if (-not (Test-Path -LiteralPath $downloads)) { $downloads = $env:USERPROFILE }
      Copy-Item -LiteralPath $zipPath -Destination $downloads -Force
      Copy-Item -LiteralPath $sumsPath -Destination $downloads -Force
      Write-Host "Archive kept in $downloads"
    }

    if (-not $NoLaunch) {
      # The installer may already have started it.
      Start-Sleep -Seconds 3
      if (-not (Get-Process -Name MERAGLYM -ErrorAction SilentlyContinue)) { Start-Process -FilePath $app | Out-Null }
      Write-Host 'MERAGLYM is starting. Shortcuts are on the Desktop and in the Start menu.'
    }
    Write-Host 'Done. To uninstall: Settings > Apps > Installed apps > MERAGLYM > Uninstall.'
  } finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Install-Meraglym -Version $Version -Interactive:$Interactive -NoLaunch:$NoLaunch -KeepFiles:$KeepFiles
