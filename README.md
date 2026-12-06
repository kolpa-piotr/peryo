# Peryo

A private cycle tracker for iPhone and iPad. Web app (PWA) on GitHub Pages, everything encrypted on the device.
Spec, design and rule set live in the claude.ai project "Period App".

**Not a medical device and not contraception.**

## Status: Phase 7 – Widget + reminders ✅

Phase 7 adds a Scriptable widget (home screen small/medium, lock screen circular/rectangular/inline) and neutral
local reminders. The app uploads a tiny summary encrypted with a separate widget key (TweetNaCl secretbox) to
`PUT /v1/widget/:vault`; the script reads it from `GET /v1/w/:wid` and works out today itself. The script is
bundled to `/w/peryo-widget.js` (`scripts/build-widget.mjs`); a short loader pasted into Scriptable downloads
it and keeps an offline copy. Tested in a mocked Scriptable runtime (`widget/script.test.ts`).

## Phase 6 – Visual forecasts + AI lines ✅

Phase 6 adds code-computed forecasts (`src/engine/forecast.ts`: next 6 periods with widening ranges, a 30-day
symptom chart from her own past cycles, Today & tomorrow, a plan-ahead list) and AI explanations
(`src/ai/`). The AI runs on Cloudflare Workers AI (`@cf/openai/gpt-oss-120b` for the background lines, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for Ask Peryo) through `POST /v1/ai/:vault` on the
sync Worker — no extra account or key; zero data retention. It gets de-identified facts only (no dates, names or
medicine names), every answer passes a checker (numbers must come from cited facts; no medicines, doses,
conditions, "safe days" or certainty words), else a fixed fallback is shown. Caps: 20 calls/day per vault,
300/month in total.

## Phase 5 – Sync ✅

Phase 5 added the Cloudflare Worker sync relay (`worker/`), encrypted snapshot sync with record-by-record
and field-by-field merging (`src/data/sync.ts`, `merge.ts`), QR pairing for the iPad (key shown for 60 s,
scanned with jsQR, or pasted), encrypted backup / restore, CSV + JSON export, and "Delete everything"
across both devices and the server. The vault id and server token are derived from the data key with HKDF,
so pairing moves only the key. 128 tests + an end-to-end run (two browsers against a local Worker).

### Deploying the sync relay
Add two repository secrets — `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers") and
`CLOUDFLARE_ACCOUNT_ID` — and make sure a workers.dev subdomain exists (Cloudflare → Workers & Pages).
The workflow then creates the `peryo-vault` KV namespace, deploys `peryo-sync`, and builds the app with
its URL in the CSP. Without the secrets the app builds without sync.

### Phase 4 – Rules engine ✅

Phase 4 added the safety layer: health notes (Info / Worth checking / Get checked today) from the rule set with
fixed copy (`src/engine/health.ts`, `t.health`), the full-screen urgent sheet, the crisis screen (112, 116 123,
800 70 2222 — checked on gov.pl 6 Dec 2026) opened by the on-phone note scan or from You, symptom patterns by
phase (C-PASS adaptation, `src/engine/patterns.ts`), the "When things show up" chart, and a golden set of
synthetic histories (`src/engine/testkit.ts`). 108 tests.

### Phase 3 – Pain and painkillers ✅

Phase 3 added: painkiller logging (+ sheet and the Today card), "My medicines" in You (catalog + her own
product from the pack's leaflet), leaflet lines next to what was logged, fixed safety displays (over the
leaflet maximum, two NSAIDs, paracetamol in two products, too many days in a row, metamizole, pregnancy +
NSAID), "did it help?" per dose, and the Pain & relief screen (cramps by period day, what helped).
Only Dolormin für Frauen has leaflet limits so far (checked 6 Dec 2026); other products show
"check your pack's leaflet" until verified. 50 tests.

### Phase 2 – Logging ✅

Phase 2 added: the full + sheet (Period, Pain, Sex, Check-in, Test, Note; Painkiller follows in phase 3),
the 7-step check-in (`src/ui/CheckIn.tsx`), a day summary, sex log, LH and pregnancy tests (a positive LH test
moves the egg-release estimate), discharge raising the fertile label to "likely", Yes/No answers to the
missed-log question, calendar dots for check-ins and sex, and "What Peryo tracks" toggles in You. 34 tests.

### Phase 1 – Foundation ✅

| Part | Where | Notes |
| --- | --- | --- |
| App shell, bottom bar, + sheet | `src/app.tsx`, `src/ui/` | Today · Calendar · [+] · Insights · You |
| 4-step setup | `src/ui/Setup.tsx` | About you → Your cycle → Life stage → What to track |
| Encrypted storage | `src/data/crypto.ts`, `db.ts`, `store.ts` | AES-GCM-256, random key, opaque HMAC ids, AAD per record |
| Prediction engine | `src/engine/predict.ts` | Shrunk recency-weighted median ± spread, confidence, missed-log flag, egg release, fertile window, phases, special states |
| Period logging | `src/ui/LogSheet.tsx` | + → Period → flow (two taps) |
| Calendar | `src/ui/Calendar.tsx` | Logged solid, next period dashed, fertile light blue, egg day ringed |
| Insights (basic) | `src/ui/Insights.tsx` | Cycle-length chart, numbers, prediction accuracy |
| You (basic) | `src/ui/You.tsx` | Life stage, JSON export, delete everything |
| PWA | `public/` | Manifest, pink-dot icon, offline service worker, strict CSP |
| Deploy | `.github/workflows/deploy.yml` | Tests → build → GitHub Pages on every push to `main` |
| Tests | `*.test.ts` | 25 tests: storage leaks nothing readable, golden cycle histories |

All copy is in `src/strings.ts` (English for now).

## Run it on your computer

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run build    # production build in dist/
```

## Deploy (one-time setup)

1. Create a **public** repo on GitHub called `peryo` (it only ever holds code, never data).
2. Push this folder to its `main` branch.
3. Repo → **Settings → Pages → Source: GitHub Actions**.
4. Wait for the Actions run to go green. The app is at `https://<your-user>.github.io/peryo/`.

## Install on the iPhone / iPad

1. Open the Pages URL in **Safari**.
2. Share → **Add to Home Screen** → Add.
3. Open it from the pink dot on the home screen (not from Safari), so iOS gives it persistent storage.

## Next phases

3. Pain and painkillers (verified Polish leaflets first)
4. Rules engine: patterns, health notes, crisis screen
5. Sync: Cloudflare Worker, QR pairing for the iPad, backup
6. AI analysis
7. Scriptable widget and reminders
8. Polish: doctor report, accessibility
