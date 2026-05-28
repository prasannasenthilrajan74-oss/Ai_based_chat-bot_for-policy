# ═══════════════════════════════════════════════════════
# Policy Update Script (PowerShell)
# Run this every year when new policy PDFs are ready.
# ═══════════════════════════════════════════════════════

param(
    [string]$VersionName = "",
    [int]$Year = (Get-Date).Year
)

Write-Host "`n📋 Policy Update Script" -ForegroundColor Cyan
Write-Host "═══════════════════════════════════════" -ForegroundColor DarkGray
Write-Host "  Use the Admin Panel for GUI-based updates:" -ForegroundColor White
Write-Host "  http://localhost/admin" -ForegroundColor Yellow
Write-Host ""
Write-Host "  Steps:" -ForegroundColor White
Write-Host "  1. Log in as Admin" -ForegroundColor White
Write-Host "  2. Go to Admin Panel → Policy Versions" -ForegroundColor White
Write-Host "  3. Enter version name (e.g. '2026 Policy Pack') and year" -ForegroundColor White
Write-Host "  4. Drag and drop your new PDF files" -ForegroundColor White
Write-Host "  5. Click 'Upload & Ingest'" -ForegroundColor White
Write-Host "  6. Wait for ingestion to complete (watch the progress bar)" -ForegroundColor White
Write-Host "  7. Click 'Activate' on the new version" -ForegroundColor White
Write-Host "  8. Click 'Purge' on the old archived version" -ForegroundColor White
Write-Host ""
Write-Host "  ⚠  IMPORTANT: Purging is IRREVERSIBLE." -ForegroundColor Red
Write-Host "  The AI will immediately stop using the old policies." -ForegroundColor DarkGray
Write-Host "═══════════════════════════════════════`n" -ForegroundColor DarkGray
