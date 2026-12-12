# ============================================================
# Department Outage Test (FR-13)
# Simulates lab module going down, orders queue, then drain.
# Usage: .\scripts\test-dept-outage.ps1 [-Port 3000]
# ============================================================
param(
    [int]$Port = 3000
)

$base = "http://localhost:$Port/api/v1"
$ErrorActionPreference = "Stop"

function Write-Step($msg) {
    Write-Host ""
    Write-Host "============================================" -ForegroundColor Cyan
    Write-Host "  $msg" -ForegroundColor Cyan
    Write-Host "============================================" -ForegroundColor Cyan
}

function Invoke-Api($method, $path, $body = $null, $headers = @{}) {
    $uri = "$base$path"
    $params = @{
        Uri = $uri
        Method = $method
        Headers = $headers
        UseBasicParsing = $true
        TimeoutSec = 10
    }
    if ($body) {
        $params.Body = $body
        $params.ContentType = "application/json"
    }
    try {
        $resp = Invoke-WebRequest @params
        Write-Host "  [$($resp.StatusCode)] $method $path" -ForegroundColor Green
        if ($resp.Content) {
            $json = $resp.Content | ConvertFrom-Json
            Write-Host "  Response: $($resp.Content)" -ForegroundColor White
            return $json
        }
    } catch {
        $status = $_.Exception.Response.StatusCode.value__
        $reader = [System.IO.StreamReader]::new($_.Exception.Response.GetResponseStream())
        $errBody = $reader.ReadToEnd()
        Write-Host "  [$status] $method $path" -ForegroundColor Red
        Write-Host "  Error: $errBody" -ForegroundColor Red
        return $null
    }
}

# --- Step 1: Login ---
Write-Step "STEP 1: Login (admin1 + clerk1 + doctor1)"
$login = Invoke-Api "POST" "/auth/login" '{"username":"admin1","password":"Demo#2026"}'
if (-not $login -or -not $login.token) {
    Write-Host "FATAL: Login failed. Is the server running on port $Port?" -ForegroundColor Red
    exit 1
}
$hAdmin = @{ Authorization = "Bearer $($login.token)" }
Write-Host "  Admin: $($login.role) | Dept: $($login.department)" -ForegroundColor Yellow

$login2 = Invoke-Api "POST" "/auth/login" '{"username":"clerk1","password":"Demo#2026"}'
$hClerk = @{ Authorization = "Bearer $($login2.token)" }
Write-Host "  Clerk: $($login2.role) | Dept: $($login2.department)" -ForegroundColor Yellow

$login3 = Invoke-Api "POST" "/auth/login" '{"username":"doctor1","password":"Demo#2026"}'
$hDoctor = @{ Authorization = "Bearer $($login3.token)" }
Write-Host "  Doctor: $($login3.role) | Dept: $($login3.department)" -ForegroundColor Yellow

# --- Step 2: Check module flags ---
Write-Step "STEP 2: Current module flags"
$modules = Invoke-Api "GET" "/admin/modules" $null $hAdmin

# --- Step 3: Toggle lab OFF ---
Write-Step "STEP 3: Toggle LAB module OFF (simulate outage)"
$toggle = Invoke-Api "POST" "/admin/modules/lab/toggle" '{"enabled":false}' $hAdmin
Write-Host "  Lab module is now: $($toggle.enabled)" -ForegroundColor Yellow

# --- Step 4: Create a patient ---
Write-Step "STEP 4: Register a patient (as clerk1)"
$mrn = "MRN-OUTAGE-" + (Get-Date -Format "HHmmss")
$patientBody = '{"mrn":"' + $mrn + '","sex":"male","notes":"Outage test patient"}'
$patient = Invoke-Api "POST" "/patients" $patientBody $hClerk
if (-not $patient -or -not $patient.patientId) {
    Write-Host "FATAL: Patient creation failed" -ForegroundColor Red
    exit 1
}
$patientId = $patient.patientId
Write-Host "  Patient ID: $patientId" -ForegroundColor Yellow

# --- Step 5: Create lab order while lab is DOWN ---
Write-Step "STEP 5: Create lab order (lab is DOWN, as doctor1)"
$orderBody = '{"patient_id":"' + $patientId + '","test_codes":["CBC","GLUCOSE"],"priority":"routine"}'
$order = Invoke-Api "POST" "/lab/orders" $orderBody $hDoctor
if ($order) {
    Write-Host "  Order ID: $($order.orderId)" -ForegroundColor Yellow
    Write-Host "  Status:   $($order.status)" -ForegroundColor Yellow
    if ($order.status -eq "awaiting_lab") {
        Write-Host "  [OK] Order accepted but QUEUED (lab down) - FR-13 working!" -ForegroundColor Green
    }
}

# --- Step 6: Check health / queue depth ---
Write-Step "STEP 6: System health (check queue depth)"
$health = Invoke-Api "GET" "/system/health" $null $hAdmin
if ($health) {
    Write-Host "  Queue depth: $($health.queue_depths.event_queue)" -ForegroundColor Yellow
    Write-Host "  Chain verified: local=$($health.chain_status.local_verified) share=$($health.chain_status.share_verified)" -ForegroundColor Yellow
}

# --- Step 7: Toggle lab BACK ON ---
Write-Step "STEP 7: Toggle lab module BACK ON (recovery)"
$toggle2 = Invoke-Api "POST" "/admin/modules/lab/toggle" '{"enabled":true}' $hAdmin
Write-Host "  Lab module is now: $($toggle2.enabled)" -ForegroundColor Green

# --- Step 8: Wait for queue drain ---
Write-Step "STEP 8: Waiting 3s for event bus to drain queue..."
Start-Sleep -Seconds 3
$health2 = Invoke-Api "GET" "/system/health" $null $hAdmin
if ($health2) {
    Write-Host "  Queue depth after drain: $($health2.queue_depths.event_queue)" -ForegroundColor Yellow
}

# --- Step 9: Check audit log ---
Write-Step "STEP 9: Audit log (last 5 entries)"
$audit = Invoke-Api "GET" "/admin/audit?limit=5" $null $hAdmin
if ($audit -and $audit.entries) {
    foreach ($entry in $audit.entries) {
        Write-Host "  [$($entry.type)] by $($entry.authorId) at $($entry.createdAt)" -ForegroundColor White
    }
}

# --- Summary ---
Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  TEST COMPLETE" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Expected behavior (FR-13):" -ForegroundColor White
Write-Host "  1. Lab order accepted even when lab is down" -ForegroundColor White
Write-Host "  2. Order stays 'awaiting_lab' in the queue" -ForegroundColor White
Write-Host "  3. No data loss - event persists in event_queue" -ForegroundColor White
Write-Host "  4. When lab comes back, queue drains (no duplicates)" -ForegroundColor White
Write-Host ""
