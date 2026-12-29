# GradeWise — VVITU Student Grade Estimator & Analyzer

> **Unofficial student tool notice:** GradeWise is an unofficial, local-first student calculator prototype designed for tracking assessment marks, estimating semester grades and SGPA, planning target grades, and comparing predictions against official results. It is **not** endorsed by, affiliated with, or an official service of Vasireddy Venkatadri International Technological University (VVITU). Expected grades and SGPA shown in this app are **estimates only** — always verify final results on the official university portal.

---

## Features

- **Clean Local Onboarding (No Pre-Filled Examples)**
  - Sign in via local **Google email profile**, **VVITU Email** (with `scrypt`-hashed passwords), or **Continue as Guest**.
  - Blank college details form on every new profile: **Branch** defaults to `"Select your branch"`, **Present Semester** defaults to `"Select semester"`, **Full Name** and **Roll Number / Hall Ticket No** automatically convert to **UPPERCASE**, and **Class / Section** plus year fields accept **digits only**.
  - Strictly displays semesters **`1` through `Present Semester`** — completed semesters are labeled *Results out*, the current semester is labeled *Current*, and future semesters stay hidden.

- **Manual Subject Management & Assessment Modes**
  - Starts completely empty with **no pre-populated subjects**.
  - Opening an empty semester in **Overview** automatically opens the **Add subject** form so students enter their own **Course Code**, **Subject Name**, **Credits**, and exam type.
  - Every subject card can be edited or deleted at any time, with strict **numeric-only sanitization** and **automatic clamping** to each component's maximum mark (and `10` max credits).
  - Mutually exclusive **Regular** vs **Lab** modes:
    - **Regular:** `CAT 1` (max **45 → 15 wt**), `CAT 2` (max **45 → 15 wt**), `ABL` (max **30 → 30 raw marks, no reduction**), `SEM` (max **100 → 60 wt**) — earned total out of **120** scaled proportionally to **100%** for grading.
    - **Lab:** `Lab Internals` (max **40 → 40 wt**), `SEM` (max **100 → 60 wt**) — total **100**.
  - Each assessment score can be toggled independently between **Actual** and **Expected**, with **All Actual / All Expected** quick toggles per subject.
  - Debounced autosave and instant flush when switching screens keep **Grade Predictor** always in sync.

- **6 Focused Student Views**
  1. **Overview** — Dynamic semester selector (`1..Present Semester`), manual subject creation, Regular/Lab switching, live marks entry, clamping, and instant SGPA preview.
  2. **Target Grade** — Safe what-if scratchpad calculator with an SGPA target slider and per-subject grade pickers (does not overwrite saved Overview marks), plus *Where to improve* and *Already strong* highlights.
  3. **Performance Analyzer** — Interactive Recharts charts comparing **Current vs Target Grade Points**, **Expected vs Actual Official Grades** (*Right*, *Est. too high*, *Scored higher*), and multi-semester **SGPA Trend**.
  4. **Grade Predictor** — Printable, academic-style **Expected Grade Sheet** showing Student Name, Hall Ticket No, Program, Branch, per-subject Grade / Grade Points / Credits, and estimated **SGPA**.
  5. **Estimate vs Actual** — Record official university grades and official SGPA after results release without overwriting original Overview estimates.
  6. **Rules of Grading** — Plain-English bell-curve (relative) visual guide, active grade scale table, and switchable **Fixed Scale (Absolute)** vs **Bell-Curve (Relative)** modes.

- **Grade Scale (No `O` Grade)**

  | Grade | Grade Points | Fixed Scale Cutoff (Illustrative) |
  | :--- | :---: | :---: |
  | **A+** | **10** | ≥ 90% |
  | **A** | **9** | ≥ 80% |
  | **B+** | **8** | ≥ 70% |
  | **B** | **7** | ≥ 60% |
  | **C+** | **6** | ≥ 50% |
  | **C** | **5** | ≥ 40% |
  | **D** | **3** | ≥ 35% |
  | **E** | **2** | ≥ 30% |
  | **F** | **0** | < 30% (or SEM < 35%) |

- **Official B.Tech Branch Options (Configurable)**
  - Computer Science and Engineering (`CSE`)
  - CSE — Artificial Intelligence and Machine Learning (`CAI`)
  - CSE — Artificial Intelligence and Data Science (`CAD`)
  - CSE — IoT and Cyber Security including Blockchain Technology (`CIC`)
  - Electronics and Communication Engineering (`ECE`)
  - Electrical and Electronics Engineering (`EEE`)
  - Mechanical Engineering (`ME`)
  - Civil Engineering (`CE`)

- **Polished, Accessible Interface**
  - Dark and light theme toggle, responsive desktop sidebar & mobile drawer, printable result sheets, and a slim disclaimer notice ticker.

---

## Project Structure

```text
GradeWise/
├── web/                # React + TypeScript + Tailwind CSS + Recharts frontend
├── api/
│   ├── index.ts        # Single Vercel serverless Express entrypoint
│   └── sql/schema.sql  # Optional future PostgreSQL schema
├── backend/            # Express API router, grading engine & unit tests (outside /api scanner)
│   ├── config/         # Branch list, Regular/Lab schemes, A+(10)..F(0) grading rules
│   ├── store/          # Local JSON store (falls back to /tmp on Vercel)
│   ├── gradingEngine.ts
│   ├── gradingEngine.test.ts
│   ├── index.ts        # Standalone local API entrypoint (npm run start:api)
│   └── router.ts
├── predictor/          # Optional Python FastAPI provisional prediction service
├── public/             # Static assets
├── server.ts           # Full-stack entrypoint (Express API + Vite middleware on port 3000)
├── vercel.json         # Forces root Vite build & routes /api/* to api/index.ts
└── package.json
```

---

## Getting Started Locally

### Prerequisites
- **Node.js** 18+ (20+ recommended)
- **npm**

### 1. Install & Run

```bash
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser. All accounts, semesters, subjects, and marks are stored locally in `api/data/gradewise.local.json` (excluded from Git via `.gitignore`).

### 2. Optional Environment Variables

Copy `.env.example` to `.env` if you want to customize local settings:

- `SESSION_SECRET` — Optional secret used to sign local session tokens (generated per runtime if omitted).
- `PREDICTOR_URL` — Optional URL for the Python predictor microservice (defaults to `http://127.0.0.1:8000`; the app automatically falls back to the local grading engine when offline).

### 3. Run Tests, Type-Check & Build

```bash
npm test      # Runs unit tests for clamping, weights, grade scale, SGPA/CGPA & comparisons
npm run lint  # Runs TypeScript type-checking (tsc --noEmit)
npm run build # Builds the production frontend bundle
```

### 4. Optional Python Predictor Microservice (Port 8000)

```bash
cd predictor
python -m venv .venv
source .venv/bin/activate   # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

---

## Deploying to Vercel

This repository includes `vercel.json` and `api/index.ts` so Vercel deploys the root Vite + Express app cleanly (ignoring the optional `predictor/` Python folder).

1. Import the GitHub repository in Vercel.
2. In **Configure Project**:
   - **Root Directory:** `./` (leave at the repo root — do **not** select `predictor`)
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. *(Optional)* Add an Environment Variable:
   - `SESSION_SECRET` — any random string of 16+ characters so signed sessions stay valid across serverless restarts.
4. Click **Deploy**.

> **Storage note on Vercel:** Serverless functions have a read-only filesystem, so GradeWise writes its JSON store to `/tmp/gradewise-data` when running on Vercel. `/tmp` data is **temporary** and resets on cold starts or separate instances. For permanent multi-device student accounts, connect a hosted database (for example PostgreSQL/Neon using `api/sql/schema.sql`).

---

## Data & Privacy

- **Continue with Google** uses **Firebase Authentication** (`signInWithPopup`) with cryptographic server-side ID token verification and saves Google users' profile and semester records privately in **Cloud Firestore** under strict owner-only security rules (`firestore.rules`).
- Remember to add your live Vercel domain (or custom domain) under **Firebase Console → Authentication → Settings → Authorized domains** so the Google popup works on production URLs.
- Guest and local VVITU Email sessions use the local JSON store (`api/data/*.local.json`, gitignored) with `crypto.scryptSync` password hashing.
- `.env` and `.env.local` are ignored in `.gitignore` so secrets are never committed to GitHub.

---

## Disclaimer

GradeWise is built as an independent student planning tool. Grading cutoffs, pass rules, and bell-curve visuals are illustrative defaults and may differ from official university moderation or exam valuation regulations.
