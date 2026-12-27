# Starts the server and the app on this laptop, ready for your phone.
# In PowerShell, in this folder:   powershell -ExecutionPolicy Bypass -File .\start.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Need($command, $name, $install) {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        Write-Host "$name is missing. Install it with:  $install" -ForegroundColor Yellow
        Write-Host 'Then open a new PowerShell window and run this again.'
        exit 1
    }
}
Need 'dotnet' '.NET 10 SDK' 'winget install Microsoft.DotNet.SDK.10'
Need 'node' 'Node.js' 'winget install OpenJS.NodeJS.LTS'

# Your number becomes the owner. It is kept in a file that is never committed.
$ownerFile = Join-Path $PSScriptRoot 'owner-phone.txt'
if (-not (Test-Path $ownerFile)) {
    do { $phone = (Read-Host 'Your 10-digit mobile number (you will log in as the owner with it)').Trim() } until ($phone -match '^[6-9][0-9]{9}$')
    Set-Content -Path $ownerFile -Value $phone -Encoding ascii
}
$env:Owner__Phone = (Get-Content $ownerFile -TotalCount 1).Trim()

# PostgreSQL through Docker when it is running. Otherwise a file, which is fine for a first look.
$docker = $false
if (Get-Command 'docker' -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = 'Continue'
    docker info 2>&1 | Out-Null
    $docker = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = 'Stop'
}
if ($docker) {
    docker compose up -d --wait db
    if ($LASTEXITCODE -ne 0) { Write-Host 'PostgreSQL did not start. See the message above.' -ForegroundColor Red; exit 1 }
    $env:ConnectionStrings__Database = 'Host=localhost;Port=5433;Database=isabgol;Username=isabgol;Password=only-for-this-laptop'
    Write-Host 'Data: PostgreSQL' -ForegroundColor Green
} else {
    Write-Host 'Data: a file (api\data). Start Docker Desktop first to use PostgreSQL.' -ForegroundColor Yellow
}

# The phone reaches the laptop by its Wi-Fi address.
$route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
$ip = (Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 | Select-Object -First 1).IPAddress
Set-Content -Path (Join-Path $PSScriptRoot 'mobile\.env') -Value "EXPO_PUBLIC_API_URL=http://${ip}:5080" -Encoding ascii

$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://0.0.0.0:5080'
Start-Process powershell -ArgumentList '-NoExit', '-Command', 'dotnet run --no-launch-profile' -WorkingDirectory (Join-Path $PSScriptRoot 'api')
Write-Host "Server: http://${ip}:5080  (if Windows asks about the firewall, allow private networks)" -ForegroundColor Green
Write-Host "Test it from the phone's browser first: http://${ip}:5080/health" -ForegroundColor Green

Set-Location (Join-Path $PSScriptRoot 'mobile')
if (-not (Test-Path 'node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { exit 1 } }

# On an iPhone, Expo Go opens the app only when both are signed in to the same Expo account.
$ErrorActionPreference = 'Continue'
npx expo whoami 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { npx expo login }
npx expo start --clear
