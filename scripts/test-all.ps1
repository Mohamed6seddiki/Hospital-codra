# ============================================================
# Full API Test Suite - Resilient Hospital Node
# Tests: Auth, RBAC, Patient, Lab Outage (FR-13), Pharmacy,
#        Radiology, Surgery, Emergency, Admin, Backup, Health
# Usage: .\scripts\test-all.ps1 [-Port 3000]
# ============================================================
param(
    [int]$Port = 3000
)

$base = "http://localhost:$Port/api/v1"
$pass = 0
$fail = 0
$skip = 0

function Write-Section($msg) {
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Magenta
    Write-Host "  $msg" -ForegroundColor Magenta
    Write-Host "============================================================" -ForegroundColor Magenta
}

function Write-Sub($msg) {
    Write-Host ""
    Write-Host "  --- $msg ---" -ForegroundColor Cyan
}

function Assert($condition, $label) {
    if ($condition) {
        Write-Host "    [PASS] $label" -ForegroundColor Green
        $script:pass++
    } else {
        Write-Host "    [FAIL] $label" -ForegroundColor Red
        $script:fail++
    }
}

function Skip($label) {
    Write-Host "    [SKIP] $label" -ForegroundColor Yellow
    $script:skip++
}

function Invoke-Api($method, $path, $body = $null, $headers = @{}) {
    $uri = "$base$path"
    $params = @{ Uri = $uri; Method = $method; UseBasicParsing = $true; TimeoutSec = 10 }
    if ($headers -and $headers.Count -gt 0) { $params.Headers = $headers }
    if ($body) { $params.Body = $body; $params.ContentType = "application/json" }
    try {
        $resp = Invoke-WebRequest @params
        return @{ Status = [int]$resp.StatusCode; Body = $resp.Content; Json = ($resp.Content | ConvertFrom-Json) }
    } catch {
        $status = 0
        $errBody = ""
        if ($_.Exception.Response) {
            $status = [int]$_.Exception.Response.StatusCode
            try {
                $stream = $_.Exception.Response.GetResponseStream()
                $reader = New-Object System.IO.StreamReader($stream)
                $errBody = $reader.ReadToEnd()
                $reader.Close()
                $stream.Close()
            } catch {}
        }
        if (-not $errBody) { $errBody = $_.Exception.Message }
        $json = $null
        if ($errBody) { try { $json = $errBody | ConvertFrom-Json } catch {} }
        return @{ Status = $status; Body = $errBody; Json = $json }
    }
}

# ============================================================
# SETUP: Login all roles
# ============================================================
Write-Section "SETUP: Login all users"

$users = @{}
foreach ($u in @("admin1","clerk1","doctor1","labtech1","labtech2","pharma1","radio1","surgery1","triage1")) {
    $body = '{"username":"' + $u + '","password":"Demo#2026"}'
    $r = Invoke-Api "POST" "/auth/login" $body
    if ($r.Json -and $r.Json.token) {
        $users[$u] = @{ Authorization = "Bearer $($r.Json.token)" }
        Write-Host "  [OK] $u -> $($r.Json.role)" -ForegroundColor Green
    } else {
        Write-Host "  [FAIL] $u login failed" -ForegroundColor Red
    }
}

$hAdmin = $users["admin1"]
$hClerk = $users["clerk1"]
$hDoctor = $users["doctor1"]
$hLab1 = $users["labtech1"]
$hLab2 = $users["labtech2"]
$hPharma = $users["pharma1"]
$hRadio = $users["radio1"]
$hSurgery = $users["surgery1"]
$hTriage = $users["triage1"]

# ============================================================
# TEST 1: AUTH
# ============================================================
Write-Section "TEST 1: Authentication"

Write-Sub "Valid login (admin1)"
$r = Invoke-Api "POST" "/auth/login" '{"username":"admin1","password":"Demo#2026"}'
Assert ($r.Status -eq 200 -and $r.Json.token) "Returns 200 + token"
Assert ($r.Json.role -eq "hospital_admin") "Role is hospital_admin"

Write-Sub "Invalid password"
$r = Invoke-Api "POST" "/auth/login" '{"username":"admin1","password":"wrong"}'
Assert ($r.Status -eq 401) "Returns 401"

Write-Sub "Missing fields"
$r = Invoke-Api "POST" "/auth/login" '{"username":"admin1"}'
Assert ($r.Status -eq 400) "Returns 400"

# ============================================================
# TEST 2: RBAC
# ============================================================
Write-Section "TEST 2: RBAC (Role-Based Access Control)"

Write-Sub "Admin cannot propose patient (should be 400 FORBIDDEN)"
# RBAC: patient_demographics.propose = [admission_clerk, triage_nurse]
# Admin is NOT in the list, so registerPatient throws FORBIDDEN -> 400
$r = Invoke-Api "POST" "/patients" '{"mrn":"RBAC-TEST-1","sex":"male"}' $hAdmin
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

Write-Sub "Clerk CAN propose patient (should be 201)"
$mrn = "RBAC-TEST-" + (Get-Date -Format "HHmmssfff")
$body = '{"mrn":"' + $mrn + '","sex":"male"}'
$r = Invoke-Api "POST" "/patients" $body $hClerk
Assert ($r.Status -eq 201) "Returns 201 Created (got $($r.Status))"
$patientId = $r.Json.patientId

Write-Sub "Lab tech cannot propose patient (should be 400 FORBIDDEN)"
$r = Invoke-Api "POST" "/patients" '{"mrn":"RBAC-TEST-2","sex":"male"}' $hLab1
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

Write-Sub "No token (should be 401)"
$r = Invoke-Api "GET" "/patients/$patientId" $null @{}
Assert ($r.Status -eq 401) "Returns 401 without token (got $($r.Status))"

# ============================================================
# TEST 3: PATIENTS & ADMISSION
# ============================================================
Write-Section "TEST 3: Patients & Admission"

Write-Sub "Create patient (clerk1)"
$mrn = "PAT-" + (Get-Date -Format "HHmmssfff")
$body = '{"mrn":"' + $mrn + '","sex":"female","birth_date":"1990-05-15"}'
$r = Invoke-Api "POST" "/patients" $body $hClerk
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$patientId = $r.Json.patientId
Assert ($patientId) "Patient ID returned: $patientId"

Write-Sub "Read patient (doctor1)"
$r = Invoke-Api "GET" "/patients/$patientId" $null $hDoctor
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"

Write-Sub "Create encounter (doctor1)"
# admitPatient requires: patient_id, ward_id, attending_id
$body = '{"patient_id":"' + $patientId + '","ward_id":"WARD-A","attending_id":"doctor1"}'
$r = Invoke-Api "POST" "/encounters" $body $hDoctor
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$encounterId = $r.Json.encounterId
Assert ($encounterId) "Encounter ID returned: $encounterId"

Write-Sub "Update bed (clerk1)"
# No GET /beds endpoint; use PATCH /beds/:id directly
$r = Invoke-Api "PATCH" "/beds/bed-001" '{"status":"occupied"}' $hClerk
Assert ($r.Status -eq 200) "Bed updated (got $($r.Status))"

# ============================================================
# TEST 4: LAB & DEPARTMENT OUTAGE (FR-13)
# ============================================================
Write-Section "TEST 4: Lab & Department Outage (FR-13)"

Write-Sub "Create lab order (doctor1)"
$body = '{"patient_id":"' + $patientId + '","test_codes":["CBC","GLUCOSE"],"priority":"routine"}'
$r = Invoke-Api "POST" "/lab/orders" $body $hDoctor
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$orderId = $r.Json.orderId
Assert ($r.Json.status -eq "awaiting_lab") "Status is awaiting_lab (got $($r.Json.status))"

Write-Sub "Lab order by lab_tech (should be 400 FORBIDDEN)"
# RBAC: lab_order.propose = [triage_nurse, physician, secondary_participant]
# lab_tech is NOT in the list
$body = '{"patient_id":"' + $patientId + '","test_codes":["XRAY"],"priority":"routine"}'
$r = Invoke-Api "POST" "/lab/orders" $body $hLab1
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

Write-Sub "Submit lab result (labtech1)"
$body = '{"order_id":"' + $orderId + '","values_json":"{\"wbc\":5.2,\"rbc\":4.8}"}'
$r = Invoke-Api "POST" "/lab/results" $body $hLab1
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$resultId = $r.Json.resultId
Assert ($resultId) "Result ID returned: $resultId"

Write-Sub "Verify result by SAME author (should fail - FR-41)"
$r = Invoke-Api "POST" "/lab/results/$resultId/verify" $null $hLab1
Assert ($r.Status -eq 400) "Returns 400 (got $($r.Status))"

Write-Sub "Verify result by DIFFERENT lab tech (labtech2)"
$r = Invoke-Api "POST" "/lab/results/$resultId/verify" $null $hLab2
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"

Write-Sub "Queue depth check"
$r = Invoke-Api "GET" "/system/health" $null $hAdmin
Assert ($r.Status -eq 200) "Health endpoint works"
Assert ($r.Json.chain_status.local_verified -eq $true) "LOCAL chain verified"
Assert ($r.Json.chain_status.share_verified -eq $true) "SHARE chain verified"

# ============================================================
# TEST 5: PHARMACY
# ============================================================
Write-Section "TEST 5: Pharmacy"

Write-Sub "Create medication request (doctor1)"
$body = '{"patient_id":"' + $patientId + '","medication_code":"AMOXICILLIN-500","quantity":10,"unit":"unit"}'
$r = Invoke-Api "POST" "/pharmacy/requests" $body $hDoctor
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$medRequestId = $r.Json.requestId

Write-Sub "Dispense medication (pharma1)"
if ($medRequestId) {
    $body = '{"request_id":"' + $medRequestId + '","quantity":10}'
    $r2 = Invoke-Api "POST" "/pharmacy/dispense" $body $hPharma
    Assert ($r2.Status -eq 200) "Dispense successful (got $($r2.Status))"
} else {
    Skip "No request ID returned"
}

Write-Sub "Dispense by non-pharmacist (should be 400 FORBIDDEN)"
# RBAC: medication_request.dispense = [pharmacist] only
$r = Invoke-Api "POST" "/pharmacy/dispense" '{"request_id":"fake","quantity":1}' $hDoctor
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

# ============================================================
# TEST 6: RADIOLOGY
# ============================================================
Write-Section "TEST 6: Radiology"

Write-Sub "Create imaging order (doctor1)"
$body = '{"patient_id":"' + $patientId + '","modality":"XRAY","body_part":"chest"}'
$r = Invoke-Api "POST" "/radiology/orders" $body $hDoctor
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$imgOrderId = $r.Json.orderId

Write-Sub "Submit imaging report (radio1)"
if ($imgOrderId) {
    $body = '{"order_id":"' + $imgOrderId + '","findings":"No acute pathology"}'
    $r2 = Invoke-Api "POST" "/radiology/reports" $body $hRadio
    Assert ($r2.Status -eq 201) "Report submitted (got $($r2.Status))"
} else {
    Skip "No order ID"
}

# ============================================================
# TEST 7: SURGERY
# ============================================================
Write-Section "TEST 7: Surgery"

Write-Sub "Schedule procedure (surgery1)"
# scheduleProcedure requires: patient_id, procedure_name, or_room, scheduled_at
$body = '{"patient_id":"' + $patientId + '","procedure_name":"Appendectomy","or_room":"OR-1","scheduled_at":"2026-12-12T09:00:00Z"}'
$r = Invoke-Api "POST" "/surgery/schedules" $body $hSurgery
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
$procedureId = $r.Json.procedureId

Write-Sub "Post-op handover (surgery1)"
if ($procedureId) {
    $body = '{"procedure_id":"' + $procedureId + '","outcome":"success","handover_notes":"Patient stable, transferred to ward"}'
    $r2 = Invoke-Api "POST" "/surgery/handover" $body $hSurgery
    Assert ($r2.Status -eq 201) "Handover complete (got $($r2.Status))"
} else {
    Skip "No procedure ID"
}

# ============================================================
# TEST 8: EMERGENCY INTAKE (FR-30, FR-31)
# ============================================================
Write-Section "TEST 8: Emergency Intake (3-field unknown patient)"

Write-Sub "Emergency intake (triage1)"
# emergencyIntake requires: sex, approx_age_or_notes, triage_level
$r = Invoke-Api "POST" "/emergency/intake" '{"sex":"male","approx_age_or_notes":"~45 years, found unconscious","triage_level":"red"}' $hTriage
Assert ($r.Status -eq 201) "Returns 201 (got $($r.Status))"
Assert ($r.Json.mrn -like "EMG-*") "MRN is EMG-prefixed (got $($r.Json.mrn))"
$emergencyPatientId = $r.Json.patientId

Write-Sub "Emergency intake by non-triage (should be 400 FORBIDDEN)"
# RBAC: patient_demographics.propose = [admission_clerk, triage_nurse]
# physician is NOT in the list
$r = Invoke-Api "POST" "/emergency/intake" '{"sex":"female","approx_age_or_notes":"test","triage_level":"green"}' $hDoctor
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

# ============================================================
# TEST 9: ADMIN & AUDIT
# ============================================================
Write-Section "TEST 9: Admin & Audit"

Write-Sub "Get module flags (admin1)"
$r = Invoke-Api "GET" "/admin/modules" $null $hAdmin
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"

Write-Sub "Get audit log (admin1)"
$r = Invoke-Api "GET" "/admin/audit?limit=10" $null $hAdmin
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"
Assert ($r.Json.entries.Count -gt 0) "Audit entries exist (got $($r.Json.entries.Count))"

Write-Sub "Get break-glass queue (admin1)"
$r = Invoke-Api "GET" "/admin/break-glass" $null $hAdmin
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"

Write-Sub "Audit by non-admin (should be 400 FORBIDDEN)"
# RBAC: local_audit_break_glass.read = [hospital_admin] only
$r = Invoke-Api "GET" "/admin/audit" $null $hClerk
Assert ($r.Status -eq 400) "Returns 400 FORBIDDEN (got $($r.Status))"

# ============================================================
# TEST 10: BREAK-GLASS (FR-93)
# ============================================================
Write-Section "TEST 10: Break-Glass Override (FR-93)"

Write-Sub "Invoke break-glass (doctor1)"
# RBAC: local_audit_break_glass.break_glass = [physician, radiology_or_staff]
$body = '{"patient_id":"' + $patientId + '","reason":"Emergency access needed for critical patient"}'
$r = Invoke-Api "POST" "/break-glass" $body $hDoctor
Assert ($r.Status -eq 200) "Returns 200 (got $($r.Status))"
Assert ($r.Json.allowed -eq $true) "Break-glass granted"

Write-Sub "Break-glass by non-permitted role (should be 403)"
# clerk1 has no break_glass permission; invokeBreakGlass returns allowed=false -> 403
$body = '{"patient_id":"' + $patientId + '","reason":"test"}'
$r = Invoke-Api "POST" "/break-glass" $body $hClerk
Assert ($r.Status -eq 403) "Returns 403 (got $($r.Status))"

# ============================================================
# TEST 11: SYSTEM HEALTH
# ============================================================
Write-Section "TEST 11: System Health"

Write-Sub "Health check"
$r = Invoke-Api "GET" "/system/health" $null $hAdmin
Assert ($r.Status -eq 200) "Returns 200"
Assert ($r.Json.modules) "Modules reported"
Assert ($r.Json.queue_depths) "Queue depths reported"
Assert ($r.Json.chain_status.local_verified -eq $true) "LOCAL chain verified"
Assert ($r.Json.chain_status.share_verified -eq $true) "SHARE chain verified"
Assert ($r.Json.read_only -eq $false) "Not in read-only mode"

# ============================================================
# TEST 12: BACKUP
# ============================================================
Write-Section "TEST 12: Encrypted Backup"

Write-Sub "Create backup (admin1)"
$r = Invoke-Api "POST" "/admin/backup" '{"passphrase":"TestBackup123!","output_dir":"./test-backups"}' $hAdmin
Assert ($r.Status -eq 200) "Backup created"
if ($r.Json -and $r.Json.file) {
    Write-Host "    File: $($r.Json.file)" -ForegroundColor Yellow
}

# ============================================================
# SUMMARY
# ============================================================
Write-Host ""
Write-Host "============================================================" -ForegroundColor Magenta
Write-Host "  TEST SUMMARY" -ForegroundColor Magenta
Write-Host "============================================================" -ForegroundColor Magenta
Write-Host ""
Write-Host "  PASSED: $pass" -ForegroundColor Green
Write-Host "  FAILED: $fail" -ForegroundColor $(if ($fail -gt 0) { "Red" } else { "Green" })
Write-Host "  SKIPPED: $skip" -ForegroundColor Yellow
Write-Host "  TOTAL:  $($pass + $fail + $skip)" -ForegroundColor White
Write-Host ""

if ($fail -eq 0) {
    Write-Host "  ALL TESTS PASSED!" -ForegroundColor Green
} else {
    Write-Host "  $fail test(s) failed. Check output above." -ForegroundColor Red
}
Write-Host ""
