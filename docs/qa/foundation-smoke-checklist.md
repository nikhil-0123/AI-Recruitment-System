# ARAS Foundation & V1 Smoke Checklist

**Last Updated:** 2026-12-11

---

## 1. Backend & Database Smoke Checks

- [x] `GET /` returns `200 OK` with `{"message": "ARAS API Running"}` (`backend/tests/test_main.py`).
- [x] `GET /health` returns `200 OK` with `{"status": "healthy"}` without DB dependency (`backend/app/api/v1/health.py`).
- [x] `GET /api/v1/health/detailed` performs live `SELECT 1` database check (`backend/app/api/v1/health.py`).
- [x] Alembic migrations (`001` through `5bc2f97fb9b7`) align with all 15 ORM models in `backend/app/models/__init__.py`.
- [x] `LocalStorageBackend` (`uploads/`) is configured as default `STORAGE_BACKEND=local` (`backend/app/services/storage_service.py`).
- [ ] Live PostgreSQL (`pgvector`) integration suite verified on target host (requires PostgreSQL running on **port `5433`**).

---

## 2. Authentication & RBAC Smoke Checks

- [x] `POST /api/v1/auth/register` creates user and records `REGISTER` audit log (`backend/app/api/v1/auth.py`).
- [x] `POST /api/v1/auth/login` issues `access_token` + `refresh_token` and records `LOGIN` audit log.
- [x] `POST /api/v1/auth/refresh` exchanges valid refresh token for a new access token.
- [x] `POST /api/v1/auth/logout` requires Bearer token and records `LOGOUT` audit log.
- [x] Role-based guards (`admin`, `recruiter`, `hiring_manager`) enforced on all protected routes (`backend/tests/unit/api/test_rbac_and_routes_unit.py`).

---

## 3. Core Pipeline & V1 Feature Smoke Checks

- [x] Jobs CRUD + `POST /api/v1/jobs/{job_id}/analyze` skill extraction (`backend/app/api/v1/jobs.py`).
- [x] Resumes single & bulk upload (`POST /api/v1/resumes/upload`, `/upload-bulk`), list, get, delete (`backend/app/api/v1/resumes.py`).
- [x] Candidates create, list, detail, and search (`GET /api/v1/candidates/search`) (`backend/app/api/v1/candidates.py`).
- [x] Async job polling via `GET /api/v1/jobs/status/{job_id}` and `GET /api/v1/ai/jobs/{job_id}`.
- [x] Rankings generation (`POST /api/v1/rankings/generate/{job_id}`), list, and score breakdown (`backend/app/api/v1/rankings.py`).
- [x] AI artifacts generation (`POST /api/v1/ai/generate`), summary, interview questions, and skill-gap (`backend/app/api/v1/ai.py`).
- [x] Analytics (`/analytics/dashboard`, `/funnel`, `/skills`) and Reports (`/reports/pdf/{job_id}`, `/csv/{job_id}`, `/xlsx/{job_id}`, `/reports`, `/reports/download/{report_id}`).
- [x] Admin audit logs (`GET /api/v1/admin/audit-logs`) and system health (`GET /api/v1/admin/health`).

---

## 4. Frontend SPA Smoke Checks

- [x] App shell renders and smoke test passes (`frontend/src/test/smoke.test.tsx`).
- [x] Router & `RoleRoute` guards verified (`frontend/src/routes/__tests__/AppRouter.test.tsx`).
- [x] All 12 feature page test suites pass (`frontend/src/features/**/__tests__/*.test.tsx`).
