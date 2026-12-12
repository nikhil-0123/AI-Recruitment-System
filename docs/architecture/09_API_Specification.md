# AI Recruitment Automation System (ARAS)

# API Specification Document

Version: 1.1 (V1 Parity)

Date: December 2026

API Style: RESTful API

Protocol: HTTPS (HTTP in local development)

Authentication: JWT Bearer Token (`Authorization: Bearer <JWT_TOKEN>`)

Base URL:

```text
Development:
http://localhost:8000/api/v1

Production:
https://api.aras.ai/api/v1
```

Document Status: Synchronized with Implemented V1 Codebase

---

# 1. API Standards

## Request & Response Format

Implemented V1 endpoints use typed Pydantic schemas directly (for example, `UserResponse`, `TokenResponse`, `JobResponse`, `CandidateResponse`, `AISummaryResponse`, `ReportResponse`). Action endpoints such as `POST /auth/logout` and `POST /rankings/generate/{job_id}` return structured status envelopes (`success`, `message`, `data`).

## Error Response

Errors are handled centrally via `register_exception_handlers` (`backend/app/core/exceptions.py`) and FastAPI `HTTPException` (`{"detail": "..."}`).

---

# 2. Health & Root APIs

## API Root

```http
GET /
```

- **Auth:** Public
- **Response (`200 OK`):**

```json
{
  "message": "ARAS API Running"
}
```

## Liveness Check

```http
GET /health
```

- **Auth:** Public (no database round-trip)
- **Response (`200 OK`):**

```json
{
  "status": "healthy"
}
```

## Detailed Health Check

```http
GET /api/v1/health/detailed
```

- **Auth:** Public (performs live PostgreSQL `SELECT 1` ping)
- **Response (`200 OK`):**

```json
{
  "status": "healthy",
  "database": "healthy",
  "version": "1.0.0",
  "environment": "development",
  "timestamp": "2026-12-11T11:00:00+00:00"
}
```

---

# 3. Authentication APIs (`/api/v1/auth`)

## Register User

```http
POST /auth/register
```

- **Auth:** Public (Rate-limited: 10 requests/minute)
- **Request:**

```json
{
  "name": "Nikhil Chaugule",
  "email": "nikhil@example.com",
  "password": "StrongPassword123"
}
```

- **Response (`201 Created`):** `UserResponse`

```json
{
  "id": "uuid",
  "name": "Nikhil Chaugule",
  "email": "nikhil@example.com",
  "role": "recruiter",
  "is_active": true,
  "created_at": "2026-12-11T11:00:00Z",
  "updated_at": "2026-12-11T11:00:00Z"
}
```

- **Status Codes:** `201 Created`, `400 Bad Request`, `409 Conflict`, `422 Validation Error`, `429 Too Many Requests`

---

## Login User

```http
POST /auth/login
```

- **Auth:** Public (Rate-limited: 10 requests/minute)
- **Request:**

```json
{
  "email": "nikhil@example.com",
  "password": "StrongPassword123"
}
```

- **Response (`200 OK`):** `TokenResponse`

```json
{
  "access_token": "jwt_token",
  "refresh_token": "refresh_token",
  "token_type": "bearer"
}
```

- **Status Codes:** `200 OK`, `401 Unauthorized`, `422 Validation Error`, `429 Too Many Requests`

---

## Refresh Token

```http
POST /auth/refresh
```

- **Auth:** Public (valid refresh token required)
- **Request:**

```json
{
  "refresh_token": "refresh_token"
}
```

- **Response (`200 OK`):** `TokenResponse`

```json
{
  "access_token": "new_jwt_token",
  "refresh_token": "refresh_token",
  "token_type": "bearer"
}
```

---

## Logout

```http
POST /auth/logout
```

- **Auth:** Bearer Token required (records `LOGOUT` audit event)
- **Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Logged out"
}
```

---

# 4. User APIs (`/api/v1/users`)

## Get Current User

```http
GET /users/me
```

- **Auth:** Bearer Token required
- **Response (`200 OK`):** `UserResponse`

---

## Update Profile

```http
PUT /users/me
```

- **Auth:** Bearer Token required
- **Request:** `UserUpdate` (e.g. `{"name": "Updated Name"}`)
- **Response (`200 OK`):** `UserResponse`

---

# 5. Job Management & Async Status APIs (`/api/v1/jobs`)

## Create Job

```http
POST /jobs
```

- **Roles:** `admin`, `recruiter` (non-admin recruiters cannot create jobs on behalf of another `recruiter_id`)
- **Request:**

```json
{
  "title": "Backend Developer",
  "description": "FastAPI developer with PostgreSQL experience",
  "experience_required": 2,
  "education_required": "Bachelor Degree",
  "status": "draft"
}
```

- **Response (`201 Created`):**

```json
{
  "job_id": "uuid",
  "status": "created"
}
```

---

## Get All Jobs

```http
GET /jobs
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Query Parameters:** `status` (optional), `page` (default `1`, min `1`), `page_size` (default `25`, range `1..100`)
- **Response (`200 OK`):** `list[JobResponse]`

---

## Get Job By ID

```http
GET /jobs/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `JobResponse`

---

## Update Job

```http
PUT /jobs/{job_id}
```

- **Roles:** `admin`, `recruiter` (owner or `admin`)
- **Request:** `JobUpdateRequest` (`title`, `description`, `experience_required`, `education_required`, `status`)
- **Response (`200 OK`):** `JobResponse`

---

## Delete Job

```http
DELETE /jobs/{job_id}
```

- **Roles:** `admin`, `recruiter` (owner or `admin`)
- **Response (`200 OK`):**

```json
{
  "job_id": "uuid",
  "status": "deleted"
}
```

---

## Analyze Job Description

```http
POST /jobs/{job_id}/analyze
```

- **Roles:** `admin`, `recruiter` (owner or `admin`)
- **Description:** Extracts and persists required skills from the job description using `JobAnalysisService`.
- **Response (`200 OK`):**

```json
{
  "job_id": "uuid",
  "skills": ["Python", "FastAPI", "PostgreSQL"],
  "skill_count": 3
}
```

---

## Get Async Job Status

```http
GET /jobs/status/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Description:** Polls status of any `AsyncJob` (e.g., `parse_resume`, `ranking_generate`, `ai_generation`, `report_generate`).
- **Response (`200 OK`):** `AsyncJobResponse`

```json
{
  "job_id": "uuid",
  "job_type": "parse_resume",
  "status": "COMPLETED",
  "entity_type": "resume",
  "entity_id": "uuid",
  "attempts": 1,
  "max_attempts": 3,
  "payload": {},
  "result": {},
  "error_message": null,
  "created_at": "2026-12-11T11:00:00Z",
  "started_at": "2026-12-11T11:00:01Z",
  "completed_at": "2026-12-11T11:00:03Z"
}
```

---

# 6. Resume APIs (`/api/v1/resumes`)

## Upload Single Resume

```http
POST /resumes/upload
```

- **Roles:** `admin`, `recruiter` (Rate-limited: 20 requests/minute)
- **Content-Type:** `multipart/form-data`
- **Form Fields:** `candidate_id` (UUID, required), `file` (PDF or DOCX, max 10 MB)
- **Response (`202 Accepted`):**

```json
{
  "resume_id": "uuid",
  "status": "uploaded"
}
```

---

## Upload Multiple Resumes (Bulk)

```http
POST /resumes/upload-bulk
```

- **Roles:** `admin`, `recruiter` (Rate-limited: 20 requests/minute)
- **Content-Type:** `multipart/form-data`
- **Form Fields:** `candidate_id` (UUID, optional), `files` (list of PDF/DOCX files, max 100 files per batch)
- **Response (`202 Accepted`):** `BulkResumeUploadResponse`

```json
{
  "parent_job_id": "uuid",
  "queued_count": 2,
  "skipped": [
    {
      "file_name": "invalid.txt",
      "error": "Unsupported file type"
    }
  ],
  "resume_ids": ["uuid-1", "uuid-2"]
}
```

---

## List Resumes

```http
GET /resumes
```

- **Roles:** `admin`, `recruiter`
- **Query Parameters:** `candidate_id` (optional UUID), `page` (default `1`), `page_size` (default `25`, max `100`)
- **Response (`200 OK`):** `list[ResumeResponse]`

---

## Get Resume

```http
GET /resumes/{resume_id}
```

- **Roles:** `admin`, `recruiter`
- **Response (`200 OK`):** `ResumeResponse`

---

## Delete Resume

```http
DELETE /resumes/{resume_id}
```

- **Roles:** `admin`, `recruiter`
- **Description:** Deletes the resume database record and removes the stored file via the configured `StorageBackend` (`LocalStorageBackend` by default).
- **Response (`200 OK`):**

```json
{
  "resume_id": "uuid",
  "status": "deleted"
}
```

---

# 7. Candidate APIs (`/api/v1/candidates`)

## Create Candidate

```http
POST /candidates
```

- **Roles:** `admin`, `recruiter`
- **Request:** `CandidateCreateRequest` (`full_name`, optional `email`, `phone`, `linkedin_url`, `experience_years`, `education`)
- **Response (`201 Created`):**

```json
{
  "candidate_id": "uuid",
  "status": "created"
}
```

---

## Get All Candidates

```http
GET /candidates
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Query Parameters:** `page` (default `1`), `page_size` (default `25`, max `100`)
- **Response (`200 OK`):** `list[CandidateResponse]`

---

## Search Candidates

```http
GET /candidates/search
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Query Parameters:** `skill` (optional), `min_experience` (optional float `>= 0`), `q` (optional case-insensitive search on `full_name` or `email`), `page` (default `1`), `page_size` (default `25`, max `100`)
- **Response (`200 OK`):** `list[CandidateResponse]`

---

## Get Candidate Details

```http
GET /candidates/{candidate_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `CandidateDetailResponse` (includes `skills`, `resumes`, and `scores` arrays)

---

# 8. Ranking APIs (`/api/v1/rankings`)

## Generate Ranking

```http
POST /rankings/generate/{job_id}
```

- **Roles:** `admin`, `recruiter`
- **Description:** Idempotently enqueues a `ranking_generate` Celery task via `AsyncJob`.
- **Response (`202 Accepted`):**

```json
{
  "success": true,
  "message": "Job accepted",
  "data": {
    "job_id": "uuid",
    "status": "QUEUED",
    "job_type": "ranking_generate"
  }
}
```

---

## Get Rankings

```http
GET /rankings/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** Ordered list of ranked candidates

```json
[
  {
    "rank": 1,
    "candidate_id": "uuid",
    "final_score": 88.5,
    "recommendation": "Highly Recommended"
  }
]
```

---

## Get Candidate Score Breakdown

```http
GET /rankings/{job_id}/{candidate_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):**

```json
{
  "candidate_id": "uuid",
  "job_id": "uuid",
  "skill_score": 90.0,
  "experience_score": 85.0,
  "education_score": 80.0,
  "semantic_score": 92.0,
  "ai_score": 88.0,
  "final_score": 88.5,
  "rank_position": 1,
  "recommendation": "Highly Recommended"
}
```

---

# 9. AI Services APIs (`/api/v1/ai`)

## Generate AI Artifacts (Summary & Interview Questions)

```http
POST /ai/generate
```

- **Roles:** `admin`, `recruiter` (Rate-limited: 30 requests/minute)
- **Request:** `AIGenerateRequest`

```json
{
  "candidate_id": "uuid",
  "job_id": "uuid"
}
```

- **Description:** Idempotently creates an `AsyncJob` (`ai_generation`) and dispatches `generate_ai_artifacts_task` to generate both the AI candidate summary and tailored interview questions.
- **Response (`202 Accepted`):** `AIGenerateResponse`

```json
{
  "job_id": "uuid",
  "status": "PENDING",
  "status_url": "/api/v1/ai/jobs/uuid"
}
```

---

## Get AI Job Status

```http
GET /ai/jobs/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `AsyncJobResponse`

---

## Get Candidate AI Summary

```http
GET /ai/summary/{candidate_id}/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `AISummaryResponse`

```json
{
  "id": "uuid",
  "candidate_id": "uuid",
  "job_id": "uuid",
  "strengths": ["Python", "FastAPI"],
  "weaknesses": ["Kubernetes"],
  "recommendation": "Recommended",
  "summary_text": "Strong backend engineer with relevant API experience.",
  "is_fallback": false,
  "created_at": "2026-12-11T11:00:00Z",
  "updated_at": "2026-12-11T11:00:00Z"
}
```

---

## Get Interview Questions

```http
GET /ai/interview/{candidate_id}/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `InterviewQuestionResponse`

```json
{
  "questions": [
    {
      "question": "How do you structure async database sessions in FastAPI?",
      "category": "Technical",
      "difficulty": "Medium",
      "expected_skill": "FastAPI"
    }
  ],
  "is_fallback": false
}
```

---

## Get Skill Gap Analysis

```http
GET /ai/skill-gap/{candidate_id}/{job_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `SkillGapResponse`

```json
{
  "matching_skills": ["Python", "FastAPI"],
  "missing_skills": ["Docker"],
  "match_percentage": 66.67
}
```

---

# 10. Analytics APIs (`/api/v1/analytics`)

## Dashboard Overview

```http
GET /analytics/dashboard
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `DashboardAnalyticsResponse`

```json
{
  "total_jobs": 12,
  "active_jobs": 8,
  "total_candidates": 245,
  "total_resumes": 260,
  "parsed_resumes": 250,
  "average_final_score": 76.4,
  "recommendation_distribution": {
    "Highly Recommended": 32,
    "Recommended": 70,
    "Consider": 80,
    "Rejected": 63
  }
}
```

---

## Hiring Funnel

```http
GET /analytics/funnel
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `FunnelAnalyticsResponse` (`uploaded_resumes`, `parsed_resumes`, `ranked_candidates`, `shortlisted_candidates`)

---

## Skill Trends

```http
GET /analytics/skills
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `SkillsAnalyticsResponse` (`top_candidate_skills`, `top_job_skills`, top 10 each)

---

# 11. Report APIs (`/api/v1/reports`)

## Generate PDF Report

```http
POST /reports/pdf/{job_id}
```

- **Roles:** `admin`, `recruiter`
- **Response (`202 Accepted`):** `ReportCreateResponse` (`report_id`, `job_id`, `async_job_id`, `report_type`, `status`)

---

## Generate CSV Report

```http
POST /reports/csv/{job_id}
```

- **Roles:** `admin`, `recruiter`
- **Response (`202 Accepted`):** `ReportCreateResponse`

---

## Generate Excel Report

```http
POST /reports/xlsx/{job_id}
```

- **Roles:** `admin`, `recruiter`
- **Response (`202 Accepted`):** `ReportCreateResponse`

---

## List Reports

```http
GET /reports
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Query Parameters:** `job_id` (optional UUID), `limit` (default `50`, range `1..100`), `offset` (default `0`, `>= 0`)
- **Response (`200 OK`):** `list[ReportResponse]`

---

## Download Report

```http
GET /reports/download/{report_id}
```

- **Roles:** `admin`, `recruiter`, `hiring_manager`
- **Response (`200 OK`):** `StreamingResponse` with `Content-Disposition: attachment; filename="report_<id>.<ext>"`

---

# 12. Admin APIs (`/api/v1/admin`)

## Get Audit Logs

```http
GET /admin/audit-logs
```

- **Roles:** `admin`
- **Query Parameters:** `page` (default `1`), `page_size` (default `25`, max `100`), `user_id` (optional UUID), `action` (optional), `entity_type` (optional)
- **Response (`200 OK`):** `AuditLogListResponse` (paginated list of PII-free audit log entries)

---

## Get System Health

```http
GET /admin/health
```

- **Roles:** `admin`
- **Response (`200 OK`):** `AdminHealthResponse`

```json
{
  "status": "healthy",
  "database": "healthy",
  "redis": "healthy",
  "version": "1.0.0",
  "environment": "development",
  "timestamp": "2026-12-11T11:00:00+00:00"
}
```

---

# 13. Common Status Codes

| Code | Meaning |
| ---- | ------- |
| 200 | Success |
| 201 | Created |
| 202 | Accepted (Async job queued) |
| 400 | Bad Request |
| 401 | Unauthorized |
| 403 | Forbidden (RBAC / ownership violation) |
| 404 | Not Found |
| 409 | Conflict |
| 422 | Validation Error |
| 429 | Rate Limited |
| 500 | Internal Server Error |

---

# 14. Authentication & Rate Limiting

- Protected endpoints require `Authorization: Bearer <JWT_TOKEN>` with role-based access control (`admin`, `recruiter`, `hiring_manager`).
- Rate limiters (`backend/app/core/rate_limit.py`, Redis fixed-window with in-memory sliding-window fallback):
  - Authentication (`/auth/register`, `/auth/login`): **10 requests / 60s**
  - Resume Upload (`/resumes/upload`, `/resumes/upload-bulk`): **20 requests / 60s**
  - AI Generation (`/ai/generate`): **30 requests / 60s**

---

# 15. API Summary

| Module | Endpoints |
| ------ | --------- |
| Health & Root | 3 |
| Authentication | 4 |
| Users | 2 |
| Jobs & Async Status | 7 |
| Resumes | 5 |
| Candidates | 4 |
| Rankings | 3 |
| AI Services | 5 |
| Analytics | 3 |
| Reports | 5 |
| Admin | 2 |
| **Total APIs** | **43** |
