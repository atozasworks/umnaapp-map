@echo off
REM ==========================================================================
REM  upload-env-secrets.bat
REM
REM  Reads every project .env file and adds its variables as GitHub
REM  Environment Secrets in the environment "umnaappMain", using GitHub CLI.
REM
REM   - Only NEW names are added. Names that already exist are skipped.
REM   - Existing secrets are never overwritten or deleted.
REM   - Comments and empty lines are ignored.
REM   - Secret values are never printed (they are sent to gh through stdin).
REM
REM  Usage (from anywhere):
REM     upload-env-secrets.bat                    upload to this repo's origin
REM     upload-env-secrets.bat --dry-run          show what would be added
REM     upload-env-secrets.bat owner/repo         target another repository
REM     upload-env-secrets.bat --dry-run owner/repo
REM     upload-env-secrets.bat --prefix XYZ_      use another prefix
REM     upload-env-secrets.bat --no-prefix        keep the original names
REM
REM  Every name gets the prefix UMNA_ by default, so DATABASE_URL is stored
REM  as UMNA_DATABASE_URL. Names that already start with UMNA_ are kept as is.
REM
REM  Files read (node_modules and .git are ignored):
REM     .env, .env.*  except *.example, *.sample, *.template, *.backup, *.bak
REM  If the same name appears in several files, the first file wins, in this
REM  order: .env.production, .env, then any other .env.* file.
REM
REM  Requires: gh installed and signed in (gh auth login), with admin or
REM  secrets access to the repository, and the "umnaappMain" environment
REM  already created in the repository settings.
REM ==========================================================================
setlocal
cd /d "%~dp0"

set "UES_SCRIPT=%~f0"
set "UES_ROOT=%~dp0"
set "UES_ENVIRONMENT=umnaappMain"
set "UES_DRYRUN=0"
set "UES_REPO="
set "UES_PREFIX=UMNA_"

:parseargs
if "%~1"=="" goto run
if /i "%~1"=="--prefix" (set "UES_PREFIX=%~2" & shift & shift & goto parseargs)
if /i "%~1"=="--no-prefix" (set "UES_PREFIX=" & shift & goto parseargs)
if /i "%~1"=="--dry-run" (set "UES_DRYRUN=1") else (set "UES_REPO=%~1")
shift
goto parseargs

:run
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:UES_SCRIPT); $m='#'+'#POWERSHELL##'; & ([ScriptBlock]::Create($t.Substring($t.IndexOf($m)+$m.Length)))"
set "UES_EXIT=%ERRORLEVEL%"
echo.
pause
exit /b %UES_EXIT%

##POWERSHELL##
$ErrorActionPreference = 'Continue'
$envName = $env:UES_ENVIRONMENT
$root    = $env:UES_ROOT.TrimEnd('\')
$dryRun  = $env:UES_DRYRUN -eq '1'
$prefix  = "$env:UES_PREFIX".Trim()
$repoArg = @()
if ($env:UES_REPO) { $repoArg = @('-R', $env:UES_REPO) }

# Send text to gh as UTF-8 without a BOM.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Write-Line($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

# --- 1. Check gh ------------------------------------------------------------
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    Write-Line 'ERROR: GitHub CLI (gh) was not found. Install it from https://cli.github.com/' Red
    exit 1
}
$null = & gh auth status 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Line 'ERROR: gh is not signed in. Run "gh auth login" first.' Red
    exit 1
}

$repo = $env:UES_REPO
if (-not $repo) {
    $repo = (& gh repo view --json nameWithOwner -q .nameWithOwner 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not $repo) {
        Write-Line 'ERROR: Could not detect the GitHub repository. Pass it as an argument, e.g. upload-env-secrets.bat owner/repo' Red
        exit 1
    }
    $repo = "$repo".Trim()
    $repoArg = @('-R', $repo)
}

Write-Line "Repository : $repo" Cyan
Write-Line "Environment: $envName" Cyan
if ($prefix) { Write-Line "Prefix     : $prefix" Cyan }
if ($dryRun) { Write-Line 'Mode       : DRY RUN (nothing will be uploaded)' Yellow }
Write-Host ''

# --- 2. Check the environment exists and read existing secret names --------
$null = & gh api "repos/$repo/environments/$envName" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Line "ERROR: Environment '$envName' was not found in $repo, or you lack access." Red
    Write-Line "Create it in GitHub: Settings > Environments > New environment." Red
    exit 1
}

$existingRaw = & gh secret list --env $envName @repoArg --json name -q '.[].name' 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Line "ERROR: Could not list secrets of environment '$envName':" Red
    $existingRaw | ForEach-Object { Write-Line "  $_" Red }
    exit 1
}
$existing = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
foreach ($n in @($existingRaw)) { if ("$n".Trim()) { [void]$existing.Add("$n".Trim()) } }
$maxSecrets = 100   # GitHub limit per environment
$capacity   = [Math]::Max(0, $maxSecrets - $existing.Count)
Write-Line "Existing secrets in '$envName': $($existing.Count) of $maxSecrets (room for $capacity more)"
if ($capacity -eq 0) { Write-Line 'WARNING: the environment is full. New names will be listed as skipped.' Yellow }

# --- 3. Find .env files -----------------------------------------------------
$excludeExt = '\.(example|sample|template|backup|bak|orig|old)$'
$files = Get-ChildItem -Path $root -Recurse -Force -File -Filter '.env*' -ErrorAction SilentlyContinue |
    Where-Object {
        $_.FullName -notmatch '\\(node_modules|\.git)\\' -and
        ($_.Name -eq '.env' -or $_.Name -like '.env.*') -and
        $_.Name -notmatch $excludeExt
    } |
    Sort-Object @{ Expression = {
            if ($_.Name -eq '.env.production') { 0 }
            elseif ($_.Name -eq '.env') { 1 }
            else { 2 } } },
        @{ Expression = { $_.FullName } }

if (-not $files) {
    Write-Line 'No .env files found.' Yellow
    exit 0
}
Write-Line 'Files read:'
foreach ($f in $files) { Write-Line ('  ' + $f.FullName.Substring($root.Length + 1)) }
Write-Host ''

# --- 4. Parse and upload ----------------------------------------------------
$added   = New-Object System.Collections.ArrayList
$skipped = New-Object System.Collections.ArrayList
$failed  = New-Object System.Collections.ArrayList
$seen    = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

foreach ($file in $files) {
    $rel = $file.FullName.Substring($root.Length + 1)
    foreach ($rawLine in [IO.File]::ReadAllLines($file.FullName)) {
        $line = $rawLine.Trim()
        if ($line -eq '' -or $line.StartsWith('#')) { continue }
        if ($line -match '^export\s+') { $line = $line -replace '^export\s+', '' }

        $eq = $line.IndexOf('=')
        if ($eq -lt 1) { continue }
        $name  = $line.Substring(0, $eq).Trim()
        if ($prefix -and -not $name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { $name = $prefix + $name }
        $value = $line.Substring($eq + 1).Trim()

        # Quoted value: keep what is inside the quotes. Unquoted: drop " # comment".
        if ($value.Length -ge 2 -and ($value[0] -eq '"' -or $value[0] -eq "'")) {
            $q = $value[0]
            $end = $value.IndexOf($q, 1)
            if ($end -gt 0) { $value = $value.Substring(1, $end - 1) }
        } else {
            $value = ($value -replace '\s+#.*$', '').Trim()
        }

        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = 'invalid secret name'; File = $rel }); continue
        }
        if ($name -match '^GITHUB_') {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = 'GITHUB_ prefix is reserved'; File = $rel }); continue
        }
        if ($seen.Contains($name)) {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = 'duplicate, earlier file used'; File = $rel }); continue
        }
        [void]$seen.Add($name)
        if ($existing.Contains($name)) {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = 'already exists in GitHub'; File = $rel }); continue
        }
        if ($value -eq '') {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = 'empty value'; File = $rel }); continue
        }

        if ($added.Count -ge $capacity) {
            [void]$skipped.Add([pscustomobject]@{ Name = $name; Reason = "environment limit ($maxSecrets secrets) reached"; File = $rel }); continue
        }

        if ($dryRun) {
            [void]$added.Add([pscustomobject]@{ Name = $name; File = $rel })
            continue
        }

        # Value goes through stdin, so it never appears on screen or on the command line.
        $out = $value | & gh secret set $name --env $envName @repoArg 2>&1
        if ($LASTEXITCODE -eq 0) {
            [void]$added.Add([pscustomobject]@{ Name = $name; File = $rel })
            [void]$existing.Add($name)
            Write-Line "  added   $name" Green
        } else {
            $msg = (@($out) | ForEach-Object { "$_" }) -join ' '
            [void]$failed.Add([pscustomobject]@{ Name = $name; Reason = $msg; File = $rel })
            Write-Line "  FAILED  $name" Red
        }
    }
}

# --- 5. Summary -------------------------------------------------------------
Write-Host ''
Write-Line '================ SUMMARY ================' Cyan
$addLabel = if ($dryRun) { 'Would add' } else { 'Added' }
Write-Line "$addLabel ($($added.Count)):" Green
foreach ($a in $added) { Write-Line ("  {0,-40} {1}" -f $a.Name, $a.File) Green }
Write-Line "Skipped ($($skipped.Count)):" Yellow
foreach ($s in $skipped) { Write-Line ("  {0,-40} {1}  [{2}]" -f $s.Name, $s.Reason, $s.File) Yellow }
if ($failed.Count -gt 0) {
    Write-Line "Failed ($($failed.Count)):" Red
    foreach ($x in $failed) { Write-Line ("  {0,-40} {1}  [{2}]" -f $x.Name, $x.Reason, $x.File) Red }
    exit 2
}
exit 0
