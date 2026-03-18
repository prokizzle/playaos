# Vercel + Railway Setup — Implementation Plan

**Date:** 2026-03-18
**Design Doc:** `docs/plans/2026-03-17-hybrid-vercel-railway-microfrontends-design.md`
**Goal:** Wire all services together so Vercel frontends talk to Railway backend.

## Current State

- Railway: api ✅, workers ✅, Postgres ✅, Redis ✅, portal (moving to Vercel), platform (moving to Vercel)
- Vercel: only root monolith project — no portal, platform, or marketing projects
- Gaps: API has no DATABASE_URL/REDIS_URL; API has no public domain; no CI/CD for Railway

---

## Phase 1: Wire Railway Backend

### Task 1.1: Wire DATABASE_URL to api service
Set `DATABASE_URL` referencing Postgres private URL on the api service.

### Task 1.2: Wire REDIS_URL to api service
Set `REDIS_URL` referencing Redis private URL on the api service.

### Task 1.3: Wire DATABASE_URL to workers service
Same as 1.1 but for workers.

### Task 1.4: Wire REDIS_URL to workers service
Same as 1.2 but for workers.

### Task 1.5: Generate public domain for api service
Railway public HTTPS domain so Vercel frontends can call the API.

### Task 1.6: Verify API health endpoint
Confirm `GET /health` returns 200 via the public domain.

---

## Phase 2: GitHub Actions CI/CD for Railway

### Task 2.1: Write deploy-railway.yml workflow
Triggers on push to `main` when `services/**` or `packages/db/**` changes.
Deploys api and workers services via Railway CLI.

---

## Phase 3: Vercel Frontend Projects

### Task 3.1: Reconfigure playa-os Vercel project → apps/portal
Change Root Directory from repo root to `apps/portal`.

### Task 3.2: Create Vercel project for apps/platform

### Task 3.3: Create Vercel project for apps/marketing

### Task 3.4: Set NEXT_PUBLIC_API_URL on portal and platform Vercel projects
Point to Railway API public domain.

---

## Phase 4: Update Memory

### Task 4.1: Update project memory to reflect Vercel+Railway direction
Replace outdated AWS migration memory entry.
