# TODO

## Phase 0 — Project scaffolding
- [x] Create `AGENT_CONFIG/` folder and docs
- [x] Repo `.gitignore`, `README.md`, backend/frontend skeleton
- [x] Validate toolchain
- [x] Commit: project scaffolding

## Phase 1 — Backend auth & DB
- [x] FastAPI + SQLAlchemy + SQLite models
- [x] JWT register/login/me
- [x] bcrypt password hashing
- [x] Tests + commit

## Phase 2 — Frontend foundation
- [x] React + TS + Vite + Tailwind + React Router
- [x] Login / Register / Dashboard pages
- [x] Auth API + localStorage token
- [x] Commit: frontend scaffold and auth pages

## Phase 3 — Hackathons & problem statements
- [x] Backend CRUD routers
- [x] Problem statement file upload
- [x] Frontend list / create / detail pages
- [x] Commit

## Phase 4 — Teams & submissions
- [x] Team create/join per hackathon
- [x] Tech (GitHub) and non-tech (document) submissions with optional PPT
- [x] Frontend team/submit pages
- [x] Commit

## Phase 5 — Tech evaluation API
- [x] GitHub client (tree, README, commits)
- [x] 8-category hackathon rubric
- [x] Admissibility + authenticity + discrete scoring
- [x] Commit

## Phase 6 — Non-tech evaluation API
- [x] Document extractor (PDF/DOCX/PPTX/XLSX)
- [x] 7-category rubric + optional PPT merge
- [x] Admissibility + authenticity + discrete scoring
- [x] Commit

## Phase 7 — Leaderboard & discrete scoring
- [x] `GET /api/leaderboard/{hackathon_id}`
- [x] Anti-clustering / deterministic jitter per team
- [x] Frontend leaderboard page
- [x] Commit

## Phase 8 — Integration, E2E, polish
- [x] One-command startup scripts (`start-dev.sh`, `start-dev.ps1`)
- [x] `validate_flow.py` browserless full-flow test
- [x] README setup + API docs
- [x] Commit

## Phase 9 — UI/UX theme pass (ZECATHON landing page)
- [x] ZECATHON landing page with hero, stats, features, how-it-works, CTA, footer
- [x] Dark space/pixel theme across all screens
- [x] Shared `SpaceBackground`, `Navbar`, `PageLayout`, `ErrorBoundary`, `Footer`
- [x] Custom purple cursor from `pngegg.png` with trail and hover/click feedback
- [x] Micro-interactions and scroll reveal
- [x] Easter-egg controller on landing page
- [x] Dashboard cleaned up — Leaderboards card removed
- [x] Build passes
- [x] Full-flow validation passes
- [x] Commit

## Phase 10 — RBAC + Gemini 2.5 Flash
- [x] Add UserRole enum and role column
- [x] RBAC dependencies and route protection
- [x] Admin endpoint + set_role script
- [x] Gemini REST API client integration
- [x] GEMINI_API_KEY / GEMINI_MODEL env config
- [x] Frontend role-aware UI
- [x] pytest and validate_flow.py pass
- [x] Commit

## Phase 11 — Deployment-ready hardening
- [x] Admin dashboard and role-specific UI
- [x] Registration role selector (Student / Organizer only; no admin)
- [x] Dynamic per-hackathon rubrics (default + editable)
- [x] Judge questions in evaluation reports
- [x] Non-tech optional GitHub URL
- [x] Evaluation retry endpoint + UI button
- [x] Stronger login security (password policy, bcrypt rounds, rate limiting)
- [x] Shareable public leaderboard link
- [x] Easter eggs throughout the app
- [x] GCP deployment artifacts (Dockerfiles, docker-compose, README)
- [x] Full E2E validation with generated reports
- [x] Commit

## Phase 12 — Visible Easter Egg Hunt + Gemini key check
- [x] Verify `GEMINI_API_KEY` in `backend/.env` (key is present but invalid; report to user).
- [x] Build global `EasterEggHunt` panel in navbar with hints, progress, secret codes, and reset.
- [x] Add floating `EggMascot` (Z-bot) and make the controller button global in `PageLayout`.
- [x] Wire into `Navbar` and `LandingPage`, add Tailwind animations for bob/wobble/slide/shake.
- [x] Validate: `npm run build` ✅, `pytest backend/tests` ✅ 12 passed, `validate_flow.py` ✅ all flows passed.
- [x] Commit.

## Phase 13 — Usability fixes: panel size, no typing eggs, cursor performance
- [x] Redesign `EasterEggHunt` as a large centered modal (`max-w-2xl`, `max-h-[85vh]`) with a scrollable two-column grid.
- [x] Remove all typing/keyboard eggs from hints and triggers (Konami, secret words, username hacker, shortcut M, secret-code panel).
- [x] Add click-based `sound-toggle` egg on the navbar music button.
- [x] Fix `CustomCursor`: remove trailing image and `requestAnimationFrame` loop, use direct transform updates via refs.
- [x] Validate: `npm run build` ✅, `pytest backend/tests` ✅ 12 passed, `validate_flow.py` ✅ all flows passed.
- [x] Commit.

## Phase 14 — Gemini model fallback + real resource pages + portal fix
- [x] Verify the Gemini key is valid; the issue was the configured model `gemini-2.5-flash` is no longer available for new users on `generateContent`.
- [x] Add automatic model fallback in `LLMClient` to `gemini-flash-latest` / `gemini-3.5-flash` / `gemini-3.7-flash`.
- [x] Update default `GEMINI_MODEL` in `backend/.env.example` and `backend/app/config.py` to `gemini-flash-latest`.
- [x] Render the Easter Egg Hunt modal through a React portal to `document.body` so it is not clipped by the navbar.
- [x] Create real footer resource pages: `/docs`, `/api-docs`, `/rubrics`, `/support`, and update footer links.
- [x] Validate: `npm run build` ✅, `pytest backend/tests` ✅ 12 passed, `validate_flow.py` ✅ all flows passed with real Gemini output.
- [x] Commit.

## Phase 15 — Switch default Gemini model to gemini-3.5-flash-lite
- [x] Confirm `gemini-3.5-flash-lite` works for `generateContent` with the configured key.
- [x] Set `GEMINI_MODEL` default to `gemini-3.5-flash-lite` in `backend/app/config.py` and `backend/.env.example`.
- [x] Reorder `LLMClient` fallback list to prefer `gemini-3.5-flash-lite`.
- [x] Validate: `pytest backend/tests` ✅ 12 passed, real Gemini call ✅, `validate_flow.py` ✅ all flows passed.
- [x] Commit.

## Phase 16 — Reports, global sound system, README diagrams, and push
- [x] Create `backend/app/routers/reports.py` with `GET /api/reports` and `GET /api/reports/{hackathon_id}` protected to organisers/admins.
- [x] Add `HackathonReportSummary`, `HackathonReportDetail`, `TeamReportEntry` schemas.
- [x] Wire `/reports` route in `frontend/src/App.tsx` behind a new `OrganizerRoute` guard.
- [x] Add "Reports" card to `Dashboard.tsx` and nav link for organisers/admins.
- [x] Build `ReportsPage.tsx` with summary grid and detail breakdown.
- [x] Extend `MusicProvider` with a master `enabled` toggle and a `ClickEngine` that plays a short click on every button/link/role=button interaction.
- [x] Make the navbar speaker icon toggle the entire sound system (music + effects).
- [x] Add Mermaid architecture/auth/lifecycle/evaluation/RBAC diagrams to `README.md` and update env var docs for Gemini.
- [x] Validate: `npm run build` ✅, `pytest backend/tests` ✅ 12 passed, `validate_flow.py` ✅ all flows passed, reports endpoints verified.
- [x] Commit.
- [x] Push to `https://github.com/Zethetaprojects/Zecathon.git` branch `main` (done in later phases).

## Phase 18 — Counts, RBAC cleanup, deletions, per-team reports, UI polish, and upload path resolution
- [x] Backend counts on `GET /api/hackathons`
- [x] Role-based team/submission actions (participants + managers can create teams/submit on behalf of teams)
- [x] Delete hackathon and team endpoints with cascade
- [x] Per-team printable report (`/reports/submission/:id`) with judge questions
- [x] Admin role select arrow style fix
- [x] README RBAC/API updates and `seed_dev.py` idempotency
- [x] Upload path fix: `save_upload` → `/uploads/{filename}`; `document_extractor` resolves `/uploads/...` back to local `upload_dir`
- [x] `pytest backend/tests` ✅ 13 passed
- [x] `npm run build` ✅
- [x] `seed_dev.py` idempotency ✅
- [x] Commit and push

## Phase 19 — Reports availability, admin team management, navigation, and PWA polish
- [x] Identify stale backend processes hiding the `/api/reports/submission/{id}` route
- [x] Allow admins/organizers to create teams and submit on behalf of teams (backend + frontend)
- [x] Reorder navbar: Dashboard before Hackathons
- [x] Add mobile hamburger menu
- [x] Add `BackButton` component and back buttons to all submenu pages
- [x] Add PWA manifest, service worker, and mobile-friendly meta tags
- [x] `pytest backend/tests` ✅ 13 passed
- [x] `npm run build` ✅
- [x] Admin create-team/submit and reports verified via API on a fresh backend process
- [x] Commit and push
- [x] User fully restarts the dev stack to clear stale port 8002 processes

## Phase 20 — Production hardening

- [x] 20.1 Backend PDF reports + category explanations + frontend download (committed)
- [x] 20.2 PostgreSQL in Docker Compose (committed)
- [x] 20.3 Structured logging with rotation (committed)
- [x] 20.4 Harden organizer/admin scope
- [x] 20.5 Deployment-ready Docker/nginx/GCP docs
- [x] 20.6 PWA and mobile navbar polish
- [x] 20.7 Tests, validation, and commits

## Phase 21 — Scheduling, banners, team join codes, public homepage

- [x] 21.1 Backend models: `duration_hours`, `banner_path`, `join_code`; migration helper for missing columns
- [x] 21.2 Backend scheduling: compute `end_date` from `duration_hours`; public hackathon + stats endpoints
- [x] 21.3 Backend team management: unique join code, `POST /teams/join-by-code`, `POST /teams/{id}/members`
- [x] 21.4 Backend tests updated for scheduling, join codes, and add-member
- [x] 21.5 Frontend types + `Countdown` component + API wrappers
- [x] 21.6 Frontend `CreateHackathon` with start date/time, duration, banner upload
- [x] 21.7 Frontend `Hackathons` + `HackathonDetail` with banners, status badges, and countdowns
- [x] 21.8 Frontend `LandingPage` with upcoming hackathons and live stats
- [x] 21.9 Frontend `HackathonTeams` with copyable join codes, join-by-code, and add-member UI
- [x] 21.10 `seed_dev.py` and README updated
- [x] 21.11 Validation: `pytest` ✅ 20 passed, `npm run build` ✅, `seed_dev.py` ✅, `validate_flow.py` ✅

## Phase 24 — GCP deployment artifact
- [x] 24.1 Fix `backend/Dockerfile` for current Debian `python:3.11-slim` base (correct WeasyPrint package names)
- [x] 24.2 Remove obsolete `version: "3.8"` from `docker-compose.yml`
- [x] 24.3 Create `gcp/deploy.sh` one-click deploy script for GCP
- [x] 24.4 Create `gcp/cloudbuild.yaml` CI/CD pipeline
- [x] 24.5 Update `gcp/README.md` with quick deploy and CI/CD docs
- [x] 24.6 Validation: `bash -n gcp/deploy.sh` ✅, `npm run build` ✅, `pytest backend/tests` ✅ 22 passed

## Phase 25 — Self-hosted GCP VM deployment (no managed services)
- [x] 25.1 Add `gunicorn` to `backend/requirements.txt`
- [x] 25.2 Create `backend/gunicorn.conf.py` for production workers
- [x] 25.3 Create `gcp/docker-compose.vm.yml` (PostgreSQL + backend with gunicorn)
- [x] 25.4 Create `gcp/nginx-zecathon.conf` host nginx template
- [x] 25.5 Create `gcp/deploy-vm.sh` single-script VM deployment
- [x] 25.6 Update `gcp/README.md` with VM deployment instructions
- [x] 25.7 Validation: `bash -n gcp/deploy-vm.sh` ✅, `npm run build` ✅, `pytest backend/tests` ✅ 22 passed

## Phase 26 — Sound mixer, admin confirmation modal, and footer security cleanup
- [x] 26.1 Refactor `MusicProvider` to persistent engines and gain-node volume control
- [x] 26.2 Add `musicVolume`/`effectsVolume` states and master mute toggle
- [x] 26.3 Build navbar `SoundMixer` popover with two volume sliders and master mute button
- [x] 26.4 Add themed confirmation modal to `AdminDashboard` for role changes and password resets
- [x] 26.5 Remove **API Reference** link from footer and restrict `/api-docs` to admins
- [x] 26.6 Validation: `npm run build` ✅, `pytest backend/tests` ✅ 22 passed, `validate_flow.py` ✅ all flows passed
- [x] 26.7 Commit and push to `https://github.com/Zethetaprojects/Zecathon.git` branch `main`

## Phase 27 — Superadmin role, API docs lockdown, and platform stats
- [x] 27.1 Add `superadmin` role to backend/frontend with all admin privileges
- [x] 27.2 Restrict superadmin-sensitive actions (create superadmin, manage admin roles) to superadmin only
- [x] 27.3 Restrict `/api-docs` frontend route and footer visibility to superadmin only
- [x] 27.4 Add `GET /api/auth/admin/stats` endpoint and superadmin dashboard stats panel
- [x] 27.5 Add PostgreSQL enum migration for `superadmin` role value
- [x] 27.6 Validation: `npm run build` ✅, `pytest backend/tests` ✅ 29 passed, `validate_flow.py` ✅ all flows passed
- [x] 27.7 Commit and push to `https://github.com/Zethetaprojects/Zecathon.git` branch `main`

## Phase 28 — Page title and tab attention
- [x] 28.1 Page title + meta description
- [x] 28.2 `TabAttention` component wired into `App.tsx`
- [x] 28.3 Validation and push

## Phase 29 — Role permission toggles, registration switch, participation limits
- [x] 29.1 `GlobalSettings` model, `require_permission`, settings endpoints
- [x] 29.2 `max_participants` / `max_team_members` enforced
- [x] 29.3 `SuperadminSettings.tsx` and limit inputs
- [x] 29.4 Validation and push

## Phase 30 — Production hardening after the VM outage
- [x] 30.1 Safe redeploys: secrets file, migration from the old unit, `update-vm.sh`, unit without `--build`/`down`, disk check, pre-update backup, log rotation, healthchecks
- [x] 30.2 Security: no SVG uploads, upload CSP/nosniff, DB-backed rate limiter on `X-Real-IP`, production startup checks, admin password-reset guard, inactive login block, no `eval`
- [x] 30.3 Evaluation integrity: 503 on LLM failure, no silent mock scores, `llm_source` + legacy backfill, safe retry, timeouts, threadpool routes
- [x] 30.4 Superadmin access via `is_platform_admin`
- [x] 30.5 Permission matrix consistency: merged defaults, `/auth/me/permissions`, `can()` + `PermissionRoute`, `delete_team`, judge reports, enforced toggles
- [x] 30.6 Docs, scripts (`create_superadmin`, `set_role`), AGENT_CONFIG
- [x] 30.7 Validation: pytest 54 ✅, `npm run build` ✅, `validate_flow.py` ✅
- [x] 30.8 Commit and push
- [x] 30.9 VM: freed disk (ops-agent log flood, images), moved Docker to the 50 GB data disk, `sudo bash gcp/update-vm.sh`, `/api/health` ok, reboot test passed
- [x] 30.10 VM: superadmin exists; Gemini auth key added and verified
- [ ] 30.11 Optional: GCP uptime check on `/api/health`; strong superadmin password; fix ops agent IAM or leave disabled

## Phase 31 — Gemini auth keys and model refresh
- [x] 31.1 Verify auth (`AQ.`) keys work with `x-goog-api-key` on the native endpoint
- [x] 31.2 Replace deprecated fallback models; readable key errors without leaking the key
- [x] 31.3 `scripts/check_llm.py`; docs and deploy prompts mention `AQ.` keys
- [x] 31.4 Tests: 58 passed
- [x] 31.5 Commit and push; Gemini key verified on the VM

## Phase 32 — UX fixes from live testing
- [x] 32.1 Clipboard fallback for HTTP + CopyButton
- [x] 32.2 Role-aware hackathon actions; redesigned hackathon, teams, submit, register pages
- [x] 32.3 Problem statement edit/delete (locked after first submission)
- [x] 32.4 Organiser lock + themed confirmations; type-to-confirm deletes
- [x] 32.5 Rubric table editor; backend rejects rubrics not totalling 1000
- [x] 32.6 Hide team invite codes from non-members
- [x] 32.7 Validation: pytest 68, build, validate_flow
- [x] 32.8 Commit and push

## Phase 33 — Deadline and bulk evaluation
- [x] 33.1 UTC timestamps with "Z" (fixes local-time display shift)
- [x] 33.2 Submission deadline (model, migration, enforcement, organiser late submit, UI)
- [x] 33.3 Serial bulk evaluation with progress/stop/503 auto-pause
- [x] 33.4 ExpandableText for problem statements
- [x] 33.5 Validation: pytest 74, build, validate_flow
- [ ] 33.6 Commit and push (awaiting user approval), deploy, browser test

## Phase 39 — New public site, ZeTheta sign-in, assessment games
- [x] Port mockup public pages; Terms/Privacy; support form backend
- [x] Sign in with ZeTheta (OIDC + PKCE), account linking, employer role, Terms gate
- [x] Games: webhook, profile, play hand-off, staff tools, hackathon toggle + team scores
- [x] ZeTheta repo: Google/LinkedIn/GitHub login, results webhook (branch feat/new-db-schema)
- [ ] Fill env (docs/zetheta-and-games.md), register Zeckathon client on ZeTheta, add game URLs + client ids in Admin → Games
- [ ] Password reset pages once an email provider is chosen
