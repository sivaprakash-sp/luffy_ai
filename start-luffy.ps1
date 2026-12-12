$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting Luffy AI Backend (FastAPI on http://127.0.0.1:8000)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

Write-Host "Starting Luffy AI Frontend (Vite on http://localhost:5173)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\frontend'; npm run dev -- --host"

Write-Host "Open http://localhost:5173/ in your browser." -ForegroundColor Green
