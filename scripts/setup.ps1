# ================================================================
# Policy Chatbot -- First-Time Setup Script (PowerShell)
# Run this ONCE on the server after copying the project files.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
# ================================================================

Write-Host ""
Write-Host "  Policy Assistant -- Setup Script" -ForegroundColor Cyan
Write-Host "  ================================" -ForegroundColor DarkGray
Write-Host ""

# ---- Step 1: Check .env file ----------------------------------

Write-Host "[1/4] Checking configuration..." -ForegroundColor Yellow

if (-Not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "  Created .env from template." -ForegroundColor Green
    Write-Host ""
    Write-Host "  IMPORTANT: You must edit .env before continuing!" -ForegroundColor Red
    Write-Host "  Open the file and set your passwords:" -ForegroundColor White
    Write-Host "    notepad .env" -ForegroundColor DarkGray
    Write-Host ""
    Read-Host "  Press ENTER after saving .env to continue"
} else {
    Write-Host "  .env already exists -- skipping." -ForegroundColor Green
}

# ---- Step 2: Start infrastructure services --------------------

Write-Host ""
Write-Host "[2/4] Starting database, Redis, and ChromaDB..." -ForegroundColor Yellow

docker compose up -d postgres redis chromadb

if ($LASTEXITCODE -ne 0) {
    Write-Host "  ERROR: Failed to start infrastructure services." -ForegroundColor Red
    Write-Host "  Make sure Docker is running and try again." -ForegroundColor White
    exit 1
}

Write-Host "  Waiting 15 seconds for services to be ready..." -ForegroundColor DarkGray
Start-Sleep -Seconds 15
Write-Host "  Infrastructure ready." -ForegroundColor Green

# ---- Step 3: Start Ollama and pull AI models ------------------

Write-Host ""
Write-Host "[3/4] Starting Ollama and pulling AI models..." -ForegroundColor Yellow
Write-Host "  This may take 5-20 minutes on first run (downloading model files)." -ForegroundColor DarkGray
Write-Host ""

docker compose up -d ollama
Start-Sleep -Seconds 10

# Read model names from .env
$LLM_MODEL = ""
$EMBED_MODEL = ""

if (Test-Path ".env") {
    foreach ($line in Get-Content ".env") {
        if ($line -match "^LLM_MODEL=(.+)") {
            $LLM_MODEL = $Matches[1].Trim()
        }
        if ($line -match "^EMBED_MODEL=(.+)") {
            $EMBED_MODEL = $Matches[1].Trim()
        }
    }
}

if (-Not $LLM_MODEL)   { $LLM_MODEL   = "llama3.1:8b" }
if (-Not $EMBED_MODEL) { $EMBED_MODEL = "nomic-embed-text" }

Write-Host "  Pulling LLM model: $LLM_MODEL" -ForegroundColor White
docker exec chatbot_ollama ollama pull $LLM_MODEL

if ($LASTEXITCODE -ne 0) {
    Write-Host "  WARNING: LLM model pull may have failed. Check Ollama logs." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "  Pulling embedding model: $EMBED_MODEL" -ForegroundColor White
docker exec chatbot_ollama ollama pull $EMBED_MODEL

if ($LASTEXITCODE -ne 0) {
    Write-Host "  WARNING: Embedding model pull may have failed." -ForegroundColor Yellow
}

Write-Host "  Models ready." -ForegroundColor Green

# ---- Step 4: Start all remaining services ---------------------

Write-Host ""
Write-Host "[4/4] Starting all services (backend, frontend, worker, nginx)..." -ForegroundColor Yellow

docker compose up -d

if ($LASTEXITCODE -ne 0) {
    Write-Host "  ERROR: Failed to start all services." -ForegroundColor Red
    Write-Host "  Check logs: docker compose logs" -ForegroundColor White
    exit 1
}

Write-Host "  Waiting 20 seconds for application to initialize..." -ForegroundColor DarkGray
Start-Sleep -Seconds 20

# ---- Health check --------------------------------------------

Write-Host ""
Write-Host "  Running health check..." -ForegroundColor Yellow

try {
    $response = Invoke-WebRequest -Uri "http://localhost/health" -TimeoutSec 15 -UseBasicParsing
    if ($response.StatusCode -eq 200) {
        Write-Host "  Application is healthy and running!" -ForegroundColor Green
    }
} catch {
    Write-Host "  Health check failed -- the app may still be starting up." -ForegroundColor Yellow
    Write-Host "  Wait another 30 seconds then visit http://localhost" -ForegroundColor DarkGray
    Write-Host "  To check logs: docker compose logs backend" -ForegroundColor DarkGray
}

# ---- Summary -------------------------------------------------

$ADMIN_EMAIL = "admin@company.com"
if (Test-Path ".env") {
    foreach ($line in Get-Content ".env") {
        if ($line -match "^FIRST_ADMIN_EMAIL=(.+)") {
            $ADMIN_EMAIL = $Matches[1].Trim()
        }
    }
}

Write-Host ""
Write-Host "  ================================" -ForegroundColor DarkGray
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "  ================================" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  App URL  :  http://localhost" -ForegroundColor Cyan
Write-Host "  API Docs :  http://localhost/api/docs" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Admin login:" -ForegroundColor White
Write-Host "    Email    : $ADMIN_EMAIL" -ForegroundColor Yellow
Write-Host "    Password : (the FIRST_ADMIN_PASSWORD you set in .env)" -ForegroundColor Yellow
Write-Host ""
Write-Host "  Next steps:" -ForegroundColor White
Write-Host "    1. Log in as admin at http://localhost" -ForegroundColor DarkGray
Write-Host "    2. Go to Admin Panel" -ForegroundColor DarkGray
Write-Host "    3. Upload your policy PDFs" -ForegroundColor DarkGray
Write-Host "    4. Click 'Ingest' then 'Activate'" -ForegroundColor DarkGray
Write-Host "    5. Create employee accounts in the Users tab" -ForegroundColor DarkGray
Write-Host "    6. Share http://localhost with your team" -ForegroundColor DarkGray
Write-Host ""
