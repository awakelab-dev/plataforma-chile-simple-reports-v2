# AGENTS.md

This file provides guidance to WARP (warp.dev) when working with code in this repository.

## Overview

Two-node app layout:
- server/ — Express API for Moodle course statistics, with MongoDB caching and simple username/password auth.
- client/ — React (Vite) dashboard that reads cached stats from the API and can trigger a full refresh from Moodle.

High-level flow:
1) Client hits API (fast): GET /api/stats/global and /api/stats/courses read from MongoDB cache if present.
2) Manual refresh (slow): POST /api/stats/refresh makes batched calls to Moodle Web Services, recomputes stats, and overwrites the cache. The UI shows “Actualizando…” during this step; it can take minutes on large datasets.
3) Last updated: GET /api/stats/last-updated exposes the cache timestamp, shown in the UI.

## Common commands

Install dependencies (one-time):
- API: cd server && npm install
- UI: cd client && npm install

Environment configuration:
- API: copy server/.env.example to server/.env and set MOODLE_URL, MOODLE_WSTOKEN, MONGO_URI, ADMIN_USER, ADMIN_PASSWORD, PORT.
- UI: create client/.env.local with VITE_API_URL (e.g., VITE_API_URL=http://localhost:3001).

Run in development (two terminals):
- API (watch mode, default port 3001): cd server && npm run dev
- UI (Vite dev server): cd client && npm run dev

Build and preview the UI:
- Build: cd client && npm run build
- Preview locally: cd client && npm run preview

Lint (UI only):
- cd client && npm run lint

Tests:
- No test runner is configured in either app as of February 26, 2026.

## API surface (quick reference)

Auth
- POST /api/auth/login  { username, password } → { success, user, role } on success

Stats
- GET  /api/stats/global       (optional query: courseIds=1,2,3)
- GET  /api/stats/courses      (optional query: courseIds=1,2,3)
- GET  /api/stats/last-updated
- POST /api/stats/refresh      (recomputes and updates the MongoDB cache)

Health
- GET /api/health → { status: 'ok', timestamp }

Example (trigger a refresh):
- curl -X POST http://localhost:3001/api/stats/refresh

## Architecture notes

Client (React + Vite)
- Entry: client/src/main.jsx → App.jsx. Auth is client-side only: a successful login sets sessionStorage['auth']='true'.
- Data access: client/src/services/api.js wraps axios with baseURL from VITE_API_URL (defaults to http://localhost:3001).
- Top-level page: client/src/components/Dashboard.jsx orchestrates:
  - Fast load from cache (fetchGlobalStats, fetchCourseStats, fetchLastUpdated).
  - Manual refresh (refreshAllStats) and shows a “last updated” timestamp.
- Visuals: Chart.js is used directly for Doughnut and Bar charts. Cleanup uses ChartJS.getChart(canvas) before re-instantiating.

Server (Express)
- Entry: server/src/index.js — loads dotenv, sets up CORS + JSON, mounts /api/auth and /api/stats, and starts after:
  - connectMongo() (server/src/mongoCache.js): connects to MongoDB and defines a StatsCache { key, data, updatedAt } model. If Mongo is unavailable, the server continues running (cache disabled).
  - seedAdmin() (server/src/userModel.js): ensures an admin user exists using ADMIN_USER/ADMIN_PASSWORD.
- Stats endpoints (server/src/routes/stats.js):
  - Try cache first (getCachedStats). On miss, compute via dataHelper and write through setCachedStats.
  - Caching keys: 'global' and 'courses' (plus parameterized variants when courseIds is provided).
  - POST /refresh recomputes both global and per-course in parallel and returns { global, courses, updatedAt }.
- Moodle integration (server/src/moodleWsClient.js): wraps the official REST endpoint (webservice/rest/server.php) with helpers:
  - getCourses(), getEnrolledUsers(courseId), getCourseCompletionStatus(courseId, userId), getGradeItems(courseId, userId).
- Computation (server/src/dataHelper.js):
  - Fetch visible courses (excluding id=1) via Moodle WS; optional filtering via courseIds.
  - For each course, compute counts: approved, not_approved, in_progress, not_started.
  - Approved vs not_approved is decided by comparing final grade to gradepass on the course grade item.
  - Batching: courses are processed in batches of 3; per-course user work in batches of 15 with brief delays to avoid throttling.
- Users (server/src/userModel.js): simple Mongoose model with bcrypt hashing and a seed step on startup.
- MySQL (server/src/db.js): a mysql2/promise pool and table prefix helper exist but are not used in the current WS-based flow.

Configuration
- API requires: MOODLE_URL, MOODLE_WSTOKEN, MONGO_URI, ADMIN_USER, ADMIN_PASSWORD, PORT (see server/.env.example).
- UI reads: VITE_API_URL to point at the API base URL.

Operational characteristics & gotchas
- Long-running refresh: End-to-end Moodle recomputation can be slow; the client axios instance uses a 10-minute timeout by default.
- Cache-optional mode: If MongoDB is unreachable, cache reads/writes are no-ops — GETs will compute on demand and may be slow. Enabling MongoDB is strongly recommended in real deployments.
- Client auth is session-only; there is no token/JWT. If you change server auth responses, mirror the change in client/src/services/api.js and App.jsx.
