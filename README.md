# EcoPulse + EcoPulse AI (Local MVP)

EcoPulse is the existing React 18 + TypeScript + Vite + Tailwind + shadcn/ui smart-electricity demo. **Ask EcoPulse** now connects to a separate **Node.js/Express API** that uses **Qwen3 4B via Ollama**. The rest of the routes, layout, mock services and chat history remain in place.

**Data integrity:** Your existing `MockEnergyService` generates simulated readings and stores user changes in browser localStorage. These are NOT actual energy-meter/ESP32 readings. The new API labels all results as simulated. A real sensor connection, authenticated accounts and MongoDB are **not implemented** yet.

## Prerequisites

- Windows 10/11, Node.js 20 or later, npm, and VS Code (optional)
- Ollama installed from [ollama.com/download](https://ollama.com/download)
- Sufficient memory/disk space for the `qwen3:4b` model

## Local setup (Windows PowerShell or Command Prompt)

Run these commands **in the folder containing this README and package.json**.

### 1. Install frontend dependencies

```powershell
npm ci
```

### 2. Download the local AI model

```powershell
ollama pull qwen3:4b
```

### 3. Run Ollama

Open the Ollama desktop app, or run this command in a dedicated terminal:

```powershell
ollama serve
```

If Ollama is already running, **do not run `ollama serve` a second time** (it may report the port is in use). Check with:

```powershell
ollama list
```

The model API should be reachable at `http://127.0.0.1:11434`.

### 4. Configure and run the AI backend (new terminal)

```powershell
cd server
npm install
copy .env.example .env
npm start
```

Keep this terminal running. The backend listens on `127.0.0.1:8787`.

### 5. Run the existing EcoPulse frontend (another terminal)

Return to the project root (the folder containing this README):

```powershell
npm run dev
```

Open the URL Vite prints, usually `http://localhost:5173`. Navigate to **Ask EcoPulse** and ask **"Which appliance consumed the most energy in the last 30 days?"**. The Vite `/api/ai` proxy routes browser requests to Express. The browser never calls Ollama directly.

### 6. Test the backend and chatbot

```powershell
# PowerShell: check both backend and Ollama status
Invoke-RestMethod http://127.0.0.1:8787/api/ai/health

# Confirm scope guard rejects unrelated questions, even without demo data
$body = @{ message = 'Who won the FIFA World Cup?'; history = @(); data = @{ mode = 'demo' } } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8787/api/ai/chat -ContentType 'application/json' -Body $body

# Run automated numeric and scope tests
cd server
npm test
```

For **actual Qwen-generated answers**, use the **Ask EcoPulse** page after starting all three services. The frontend collects relevant simulated readings and sends them with the question. The backend rejects and displays errors if Ollama is offline or generates unsupported figures. It never returns fake AI success text.

### Optional checks

From project root:

```powershell
npm run typecheck
npm run build
npm run lint
npm test
```

## Architecture

```text
React AskEcoPulse page (src/pages/AskEcoPulse.tsx)
  -> src/services/aiDemoContext.ts
     -> existing MockEnergyService + browser localStorage
  -> POST /api/ai/chat (Vite proxy)
     -> Express validation, rate limit, topic guard
     -> normalized demo snapshot (not trusted as real meter data)
     -> application-code calculations (energyAnalysisService.mjs)
     -> keyword-matched EcoPulse Guide / route knowledge
     -> Ollama /api/chat (qwen3:4b, non-streamed JSON mode)
     -> numeric-output validation
  -> chat response -> existing getChatHistory/addChatMessage
```

The new server code is organized under `server/routes`, `server/services`, `server/prompts`, `server/knowledge` and `server/test`.

The demo snapshot includes only data types useful for the current question: up to 61 daily totals, 30-day appliance aggregates, simulated current readings, selected bills, budgets, alerts and device statuses. The server strips extra properties and rejects oversized inputs. The server does not trust user IDs provided by the browser.

### What can it answer?

**EcoPulse AI is now project-wide, not consumption-only.** Ask about every website screen,
features, how charts or calculations work, errors, React and backend development,
Qwen/Ollama integration, ESP32 hardware plans, ML choices, mock data, and energy concepts.
Short follow-ups such as "Why?" or "How can I change it?" are treated as project-related in
context. The backend rejects clearly unrelated requests and lets Qwen handle ambiguous
cases using the conversation and EcoPulse project references. These topic protections are
best effort rather than a guaranteed semantic filter.


- Most recent modeled daily consumption and recent period comparisons, including percentage changes
- 30-day appliance rankings and approximate tariff-based costs
- Last 7 days vs previous 7 days and simple rule-based deviation flags
- Historical stored demo bills and estimated 30-day energy costs (not official bills)
- Electricity terminology from the existing Electricity Guide and explanations of the EcoPulse navigation/pages
- Follow-up questions using up to 8 recent chat turns

Notes: Today's simulated kWh is accumulated through the current local hour, never including future hours. This is still **simulated**, not an actual ESP32 or meter reading. Week and month charts use calendar weeks and months (the current period is incomplete). Explicit rolling 7-day and 30-day analysis uses completed days, while the daily, weekly, and monthly baseline comparisons use equivalent elapsed-time portions from prior periods. Historical stored bills may be older than today. Tiered tariff calculations are supported for household energy charges when configured; per-appliance cost allocation and extra fixed charges remain estimates.

### Configuration

`server/.env` (copy from `server/.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind only to local loopback for demo security |
| `PORT` | `8787` | REST API port |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama server base URL |
| `OLLAMA_MODEL` | `qwen3:4b` | Installed Ollama model tag |
| `OLLAMA_TIMEOUT_MS` | `90000` | Model request deadline |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | CORS allowlist |
| `DATA_MODE` | `demo` | Only demo provider is implemented. `real` intentionally returns 501. |

Project-root `.env` (optional, create from `.env.example`):

```dotenv
# Leave empty to use Vite's dev proxy.
VITE_AI_API_BASE=
```

For an externally hosted API, `VITE_AI_API_BASE` can point to your HTTPS REST endpoint. However, **do not expose the present demo API to the public internet**. It accepts browser-supplied demo data, does not support user accounts and has only basic per-IP rate limiting.

### Bolt cloud preview limitation

Bolt's hosted preview cannot directly access Ollama on your personal laptop's `localhost`. You can use Bolt to edit the exported code, but to test a true Qwen reply you must run the app and backend locally as above, or configure a separately hosted and appropriately secured Ollama and authenticated backend. **No AI response is mocked or fabricated to make Bolt's preview appear functional.**

## Simulated data controls and history

The **Settings > Display & data** section now lets you choose Normal, High (+40%), or Low (-35%) consumption, set a completed day's total kWh, exclude an old daily record, restore excluded dates, and remove manual overrides. Existing **Appliances**, **Rooms**, **Settings**, and **Budgets** screens still edit the relevant configuration. Use the existing **Reset demo data** button to restore defaults (chat and locally saved demo data are also cleared).

Completed historical records are generated deterministically and stored in your browser. Later appliance changes or scenario changes **do not rewrite completed days**. Current-day and future simulated readings use the latest configuration. The initial history contains 119 completed days; older days are generated and then frozen on first request. Custom historical totals proportionally scale stored hourly/appliance readings. Dates omitted using the history controls are excluded from analysis. The demo does not support live multi-device synchronization or actual sensor input.

For the source audit, fixes, known limitations, and test results, see `CHANGES_AND_TESTING.md`.

## Security and limitations

- The backend uses a project-wide system prompt, a permissive first-pass guard that rejects clearly unrelated prompts, minimal validated demo data, Qwen context-based scope checks, and conservative numeric validation. These are **best-effort controls**, not guaranteed defenses against all prompt-injection techniques or hallucinations.
- The backend does not expose model configuration to frontend code. Environment variables stay server-side.
- Demo data belongs to the local browser and is not verified. There is no user authentication in this version.
- Numeric claims about household data must be present in precomputed facts; otherwise the server returns an explicit error, which may require rephrasing.
- No real ESP32 telemetry, DB ingestion, login, cross-user isolation or production hosting is implemented. To add those, authenticate users server-side, authorize every household lookup from trusted session context, store their data securely (e.g. MongoDB), and fetch readings server-side instead of trusting client snapshots.
- Energy calculations are deterministic; no ML training is necessary for comparisons. Qwen is only used to explain precomputed facts and suggest energy-saving actions.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `'vite' is not recognized` | Run `npm ci` in the project root first. |
| Express `Cannot find package 'express'` | Run `cd server` then `npm install`. |
| `Qwen model not downloaded` | Run `ollama pull qwen3:4b`, verify `ollama list`, then reload. |
| `Ollama is offline` | Start the Ollama desktop app or `ollama serve`, check port 11434. |
| Bolt preview says backend offline | Expected when backend runs only on your PC; test locally. |
| Qwen generated an unsupported number | Ask a narrower question; numeric assertion was blocked instead of shown. |
| Slow Qwen replies | Initial model load can take time. 4B may need RAM/CPU offload on smaller GPUs. |
| CORS errors | Confirm frontend origin is in `ALLOWED_ORIGINS`; for local dev use Vite proxy. |

## Source provenance

Existing energy services and calculation conventions come from `src/services/MockEnergyService.ts`, `src/lib/energy.ts`, `src/lib/insights.ts`. Energy terms come from `src/pages/Guide.tsx`, and navigation paths from `src/App.tsx`. No external dataset or model fine-tuning is used in this MVP.
