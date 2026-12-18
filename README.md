# NextUp

**AI-powered personal movie & series recommendation add-on for Nuvio, Stremio, and DebridUI.**

NextUp learns automatically from your [SIMKL](https://simkl.com/) watch history (both completed titles and what you're currently watching) and serves two personalized Stremio-protocol catalog rows — **For You – Series** and **For You – Movies** — right below Continue Watching, with **zero AI calls when opening your player**.

![NextUp Preview](docs/preview.jpg)

---

## Features

- **Hybrid AI + TMDB Recommendation Engine** — Combines your full SIMKL watch history (completed, watching with episode counts, ratings, and dropped titles) with TMDB discovery, then lets **OpenAI** or **Google Gemini** curate and rank Series and Movies separately with spoiler-free 1-line reasons.
- **Future-Proof Recent Releases** — Automatically fetches verified releases from a rolling 24-month TMDB window with short blurbs so the AI can recommend brand-new shows and movies even beyond its training cutoff.
- **Smart Exclusions & Filtering** — Automatically excludes watched, currently watching, dropped, held, and Plan to Watch titles (without using Plan to Watch as a taste signal), blocks unstarted movie mid-sequels via TMDB collections, dampens one-off family/kids watches, and includes an instant **Show anime** toggle.
- **Zero-Latency Home & Daily Auto-Refresh** — Recommendations are precomputed and cached. Opening Nuvio/Stremio serves cached rows instantly (0 AI calls), checks SIMKL for changes in the background (30-minute cooldown), and refreshes daily via a Vercel Cron Job.
- **Real IMDb Ratings** — Automatically enriches titles with cached IMDb scores via zero-key Cinemeta (or optional MDBList batch API) and links directly to IMDb from the dashboard.
- **Built-in Live Model Picker** — Paste a Gemini or OpenAI API key in Settings to fetch live available models directly from the provider, with automatic recommendations and encrypted server-side key storage.
- **Lightweight Controls** — **More like this**, **Hide** (with instant reserve replacement + dedicated searchable **Hidden titles** panel), **Regenerate AI picks**, and revocable private manifest URLs.

<p align="center">
  <img src="docs/ai-picker.jpg" alt="NextUp AI Model Picker" width="420" />
</p>

---

## How It Works

```text
SIMKL (read-only OAuth) ──▶ Full watch profile (completed + watching + ratings)
                                     │
TMDB Discovery + 24-mo Recent ───────┼──▶ AI Curation (OpenAI / Gemini)
                                     │       └─▶ TMDB verification + sequel & exclusion checks
                                     │       └─▶ IMDb ratings (Cinemeta / optional MDBList)
                                     ▼
                       Encrypted Snapshot (Postgres / local)
                                     │
                                     ▼
            Stremio Add-on Catalogs (/addon/<token>/manifest.json)
                 ├─▶ For You - Series (20 picks + reserves)
                 └─▶ For You - Movies (20 picks + reserves)
```

- **Local fallback:** Works even without an AI key using multi-signal local ranking (long-term taste, recent activity decay, TMDB similarity, and explicit feedback).
- **Cancelled shows:** Shows stay eligible, with a small ranking penalty only for documented unresolved cliffhangers (e.g. *1899*, *The OA*).

---

## Quick Start (Local)

Requires **Node.js 22+**.

```bash
git clone https://github.com/helbetmathias/nextup.git
cd nextup
npm ci
npm run dev
```

Open [http://127.0.0.1:3180](http://127.0.0.1:3180). Out of the box it loads with synthetic sample history so you can explore the UI immediately.

### Connect Your Accounts

1. Copy `.env.example` to `.env.local` (never commit `.env.local`).
2. Create an **AUTH V2** server app in [SIMKL Developer Settings](https://simkl.com/settings/developer/) with Redirect URL:
   ```text
   http://127.0.0.1:3180/api/callback
   ```
   Add `SIMKL_CLIENT_ID` and `SIMKL_CLIENT_SECRET` to `.env.local`. NextUp only requests `media:read` with PKCE.
3. Add your [TMDB API key or Read Access Token](https://www.themoviedb.org/settings/api) as `TMDB_TOKEN` in `.env.local`.
4. Restart the server, open **Settings → Connect SIMKL**, and optionally configure **OpenAI** or **Gemini** under **Settings → AI model**.

---

## Self-Hosting on Vercel

NextUp is built for **Next.js + Postgres** and fits cleanly on **Vercel Hobby (Free)** with a free **Neon** or **Supabase** Postgres database.

### Environment Variables

| Variable | Required | Description |
| --- | :---: | --- |
| `APP_URL` | Yes | Your live HTTPS origin, e.g. `https://recs.example.com` (no trailing slash). Also add `<APP_URL>/api/callback` to your SIMKL app. |
| `DATABASE_URL` | Yes | Postgres connection string with TLS (`nextup_state` table is created automatically). |
| `STATE_KEY` | Yes | 32-byte base64 key used for AES-256-GCM encryption of tokens & state. Keep stable. |
| `ADMIN_SECRET` | Yes | Owner dashboard password (minimum 32 characters). |
| `CRON_SECRET` | Yes | Random secret automatically sent by Vercel to authenticate `/api/daily`. |
| `SIMKL_CLIENT_ID` | Yes | From SIMKL Developer Settings. |
| `SIMKL_CLIENT_SECRET` | Yes | From SIMKL Developer Settings. |
| `TMDB_TOKEN` | Yes | TMDB v3 API key or v4 Read Access Token. |
| `MDBLIST_API_KEY` | No | Optional MDBList API key for batch IMDb ratings (falls back to free Cinemeta if unset). |
| `AI_PROVIDER` / `AI_MODEL` / `OPENAI_API_KEY` / `GEMINI_API_KEY` | No | Optional env-based AI config. Configuring in **Settings → AI model** is recommended instead. |

Generate independent random secrets with Node:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### Daily Cron

`vercel.json` schedules `/api/daily` once per day at `04:00 UTC`, syncing SIMKL changes, discovering fresh releases, rotating stale picks, and running AI curation.

---

## Installing in Your Player

Open **Install add-on → Copy link** on your NextUp dashboard, then paste the private manifest URL into:

- **Nuvio:** Settings → Addons → Add manifest URL. Reorder **For You – Series** and **For You – Movies** right below **Continue Watching** under *Settings → Media → Catalogs*.
- **Stremio:** Addons → Add Addon URL, then place NextUp first in Addon Manager.
- **DebridUI:** Add the manifest URL and enable both catalogs in Dashboard Catalogs.

---

## Privacy & Security

- All state (SIMKL OAuth tokens, AI API key, watch profile, and install token) is encrypted at rest with **AES-256-GCM** using `STATE_KEY`.
- The add-on manifest URL uses a random revocable token (**Install add-on → Replace link** invalidates old installs immediately).
- Your SIMKL grant is **read-only** (`media:read`) — NextUp never modifies your SIMKL library.
- AI providers only receive title names, statuses, genres, likes/hides, and candidates — never account identifiers, tokens, or Plan to Watch entries.

---

## Development

```bash
npm run check   # TypeScript typecheck
npm test        # Automated unit & integration tests
npm run build   # Production build
```

---

*This product uses the TMDB API but is not endorsed or certified by TMDB.*
