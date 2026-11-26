---
status: partial
phase: 04-packaging-e2e
source: [04-VERIFICATION.md]
started: 2026-11-26T17:51:16Z
updated: 2026-11-26T17:51:16Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Windows start/stop scripts on a real Windows machine (OPS-04)
expected: On Windows with Docker Desktop, `powershell -ExecutionPolicy Bypass -File scripts\start_windows.ps1` builds the image if needed, replaces the container, waits for /api/health, prints `FinAlly is running at http://localhost:8000` and opens the browser. `scripts\stop_windows.ps1` prints `FinAlly stopped (data volume finally-data kept).` Messages, flags (`--build`) and step order match the bash scripts, and data persists across stop/start. Verified so far only by pwsh 7 container parse/branch checks; Windows PowerShell 5.1 was never run.
result: [pending]

## Summary

total: 1
passed: 0
issues: 0
pending: 1
skipped: 0
blocked: 0

## Gaps
