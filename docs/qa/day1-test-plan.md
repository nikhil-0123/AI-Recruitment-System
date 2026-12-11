# ARAS Test Plan (V1 Foundation to Milestone 4)

**Project:** AI Recruitment Automation System (ARAS)  
**Scope:** Backend API, Async Celery Pipeline, AI Engine, Database/Migrations, and Frontend SPA  
**Last Updated:** 2026-12-11

---

## 1. Test Environments & Prerequisites

| Component | Requirement | Notes |
| --- | --- | --- |
| Backend Unit & Mocked Tests | Python 3.12+, `pytest` | Run in `backend/` without external DB |
| Backend Live DB Integration Tests | PostgreSQL + `pgvector` on **port `5433`** | Configured via `DATABASE_URL` in `backend/app/core/config.py` |
| Async Queue & Rate-Limit Cache | Redis on port `6379` | Rate limiter falls back to in-memory sliding window when Redis is unavailable |
| AI Engine Unit Tests | Python 3.12+, `pytest` | Run in `ai_engine/` (uses deterministic fallbacks when Gemini key is absent) |
| Frontend Unit & Router Tests | Node.js, `vitest` | Run in `frontend/` (`npm test` / `npx vitest run`) |

---

## 2. Test Suites & Execution Commands

### Backend (`backend/`)
- **Unit tests:** `pytest tests/unit`
  - Core & Security: `tests/unit/core/test_security.py`, `tests/unit/core/test_cache_and_rate_limit.py`
  - Repositories: `tests/unit/repositories/test_*.py`
  - Services: `tests/unit/services/test_*.py`
  - API & RBAC: `tests/unit/api/test_rbac_and_routes_unit.py`, `tests/unit/api/test_reports_api.py`
  - Celery Tasks: `tests/unit/tasks/test_tasks.py`, `test_parse_resume_task.py`, `test_ai_tasks.py`
- **Integration tests (requires PostgreSQL on port `5433`):** `pytest tests/integration`
  - `tests/integration/api/test_auth.py`, `test_users.py`, `test_jobs.py`, `test_jobs_status.py`, `test_resumes.py`, `test_ai_api.py`, `test_rbac.py`
  - `tests/integration/test_rankings_async.py`
- **Static checks:** `ruff check .` and `mypy .`

### AI Engine (`ai_engine/`)
- `pytest tests`
  - `tests/test_parsers.py`, `test_extractors.py`, `test_profile_extractor.py`, `test_skill_gap.py`, `test_summary_service.py`, `test_interview_service.py`

### Frontend (`frontend/`)
- `npx vitest run`
  - `src/test/smoke.test.tsx`
  - `src/routes/__tests__/AppRouter.test.tsx`
  - `src/features/**/__tests__/*.test.tsx` (12 feature page test suites)
- Type-check & lint: `npm run build` / `npm run lint`

---

## 3. Exit Criteria

1. All unit tests in `backend/tests/unit`, `ai_engine/tests`, and `frontend/src` pass.
2. Live PostgreSQL integration tests in `backend/tests/integration` pass against PostgreSQL (`pgvector`) on port `5433` with Alembic migrations at head (`5bc2f97fb9b7`).
3. RBAC enforcement verified across `admin`, `recruiter`, and `hiring_manager` roles on both API and frontend `RoleRoute` guards.
