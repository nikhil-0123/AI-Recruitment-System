# AI Recruitment Automation System (ARAS)

> An AI-powered recruitment platform that automates resume screening, candidate ranking, skill gap analysis, and recruitment intelligence using Explainable AI (XAI), semantic search, and Large Language Models.

---

## Project Status

**Current Phase:** V1 Complete (Milestones M0–M4)

**Version:** v1.0.0

**Development Status:**

- ✅ M0 – Project Foundation & DevOps Setup
- ✅ M1 – Core Database Models (15 ORM models), Alembic Migrations, JWT Auth & RBAC, `LocalStorageBackend` (default, with optional S3 backend interface)
- ✅ M2 – Async Celery + Redis Pipeline, Resume Parsing, Job Analysis, Candidate Search, Ranking & AI Services (Summaries, Skill Gap, Interview Questions)
- ✅ M3 – Analytics, PDF/CSV/XLSX Reports, Admin Audit Logs & Full React + TypeScript Frontend Integration
- ✅ M4 – API Specification Parity, Documentation & QA Traceability Sync

---

# Features

## Current (Implemented — V1)

- FastAPI Backend Foundation (`43` REST endpoints under `/api/v1` and health/root)
- PostgreSQL Database + `pgvector` (default port `5433`)
- SQLAlchemy Async ORM (15 models) & Alembic Migrations
- Repository & Clean Architecture with RBAC (`admin`, `recruiter`, `hiring_manager`)
- Authentication & User Management (JWT access/refresh tokens, logout audit logging, Redis rate limiting)
- Single & Bulk Resume Upload API (`LocalStorageBackend` default; optional `S3StorageBackend` interface)
- Async Job Architecture (Celery + Redis with `/api/v1/jobs/status/{job_id}` polling)
- Modular AI Engine (PDF/DOCX parsing, skill/profile extraction, embeddings, matching, ranking)
- AI Candidate Summaries, Skill Gap Analysis & Interview Question Generation (Gemini API with deterministic fallbacks)
- Analytics Dashboard, Hiring Funnel & Skill Trends
- PDF / CSV / XLSX Report Generation & Streaming Downloads
- Admin Audit Logs & System Health Checks
- React + TypeScript Frontend (all 12 feature modules, RBAC `RoleRoute` guards, React Query, TailwindCSS)

## Post-V1 / Planned

- `S3StorageBackend` Cloud Object Storage Implementation
- Production Cloud Deployment & Scaling Hardening

---

# Technology Stack

## Backend

- Python 3.12+
- FastAPI
- SQLAlchemy
- Alembic
- PostgreSQL + pgvector
- Pydantic
- Celery
- Redis

## Frontend

- React
- TypeScript
- Vite

## AI

- Sentence Transformers
- Gemini API
- PyMuPDF
- pdfplumber

## DevOps

- Docker
- Docker Compose
- GitHub Actions

---

# Repository Structure

```text
AI-Recruitment-System/
│
├── ai_engine/          # Modular AI services and parsing pipeline
├── backend/            # FastAPI backend, Celery workers, and async jobs
├── frontend/           # React + TypeScript UI
├── deployment/         # Docker Compose and deployment configs
├── docs/               # Project specifications and architecture
├── tests/              # E2E and integration tests
│
├── CONTRIBUTING.md
├── Makefile
└── README.md
```

---

# Documentation

## Requirements

- Project Vision
- Software Requirements Specification (SRS)
- User Stories
- Use Cases
- Competitor Analysis

## Architecture

- High Level Design
- Low Level Design
- Database Design
- API Specification
- UI/UX Design
- AI Model Design
- Async Job Architecture
- Data Governance

## Project Management

- Project Roadmap
- Risk Assessment
- AI Validation Plan

## Validation

- PROJECT_IMPLEMENTATION_STATUS.md
- AUDIT_CHECKLIST.md

---

# Getting Started

## Clone Repository

```bash
git clone https://github.com/nikhil-0123/AI-Recruitment-System.git
cd AI-Recruitment-System
```

---


## Backend — Local Development

### Prerequisites

- Python 3.12
- Git
- Docker and Docker Compose
- PostgreSQL 16 with pgvector
- Redis 7

### 1. Prepare the environment

Run the following commands from the repository root using Windows PowerShell:

```powershell
Copy-Item .env.example backend/.env
python -c "import secrets; print(secrets.token_hex(32))"
```

Open `backend/.env` and configure:

- `SECRET_KEY` using the generated secret.
- `POSTGRES_PASSWORD` using a unique local development password.
- `DATABASE_URL` using the same database password.
- `GEMINI_API_KEY` for Gemini-powered features. Do not assume all AI features work without a valid key.

Never commit `backend/.env` or real credentials.

### 2. Start PostgreSQL and Redis

From the repository root:

```powershell
docker compose --env-file backend/.env -f deployment/docker-compose.yml up -d db redis
```

Check service status:

```powershell
docker compose -f deployment/docker-compose.yml ps
```

PostgreSQL is exposed on port `5433` and Redis on port `6379`.

Use a trusted local development environment. Do not expose these services to the public internet.

### 3. Install backend dependencies

```powershell
cd backend

python -m venv .venv
.\.venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
pip install -r requirements.txt
```

For Linux or macOS, activate the environment using:

```bash
source .venv/bin/activate
```

### 4. Apply database migrations

From the backend directory:

```powershell
alembic upgrade head
alembic current
```

### 5. Start the backend API

```powershell
uvicorn app.main:app --reload
```

Available endpoints:

- API: http://localhost:8000
- Swagger documentation: http://localhost:8000/docs
- Health check: http://localhost:8000/health

Verify the health endpoint:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

### 6. Start the Celery worker

Open another terminal, navigate to the backend directory and activate the virtual environment.

Windows:

```powershell
celery -A app.tasks.celery_app worker -P solo -Q default,ai,exports --loglevel=info
```

Linux or macOS:

```bash
celery -A app.tasks.celery_app worker -Q default,ai,exports --loglevel=info
```

### 7. Validate the installation

- Confirm the database and Redis services are running.
- Confirm Alembic migrations completed.
- Confirm the backend health endpoint responds.
- Confirm the Celery worker connects to Redis.
- Use synthetic resume and candidate data for testing.

Never use production credentials or real candidate records during local testing.

---


## Frontend

```bash
cd frontend

npm install

npm run dev
```

---

## Docker

```bash
docker compose -f deployment/docker-compose.yml up --build
```

---

# Architecture

```text
Frontend
      │
      ▼
FastAPI API Layer  <───> Redis (Message Broker)
      │                     │
      ▼                     ▼
Services              Celery Workers
      │                     │
      ▼                     ▼
Repositories          AI Engine (Resume Parsing)
      │
      ▼
PostgreSQL + pgvector
```

---

# Development Workflow

```text
main
│
develop
│
feature/*
│
fix/*
```

Follow the [contribution guide](CONTRIBUTING.md) before opening a pull request.

## Community

- [Report bugs or request features](https://github.com/nikhil-0123/AI-Recruitment-System/issues/new/choose)
- [Contribution guide](CONTRIBUTING.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md) — report vulnerabilities privately, not in public issues.

Use synthetic resumes and job descriptions when reporting or testing issues. Never upload real candidate data, credentials, or confidential hiring records.

---

# Frontend Architecture

The frontend application strictly adheres to a **Feature-Driven Clean Architecture**:
- **Features**: Highly cohesive, decoupled modules (e.g., `auth`, `jobs`, `candidates`, `resumes`). Features do not import from other features.
- **Shared Infrastructure**: Centralized UI components, layouts, hooks, API clients, and routing utilities.
- **Routing**: Client-side routing managed by React Router.
- **State**: Server-state handled by React Query. Auth state handled natively via React Context.
- **Design System**: A shared atomic design system utilizing TailwindCSS and Lucide Icons.

### Folder Structure

```text
frontend/src/
├── features/          # Self-contained feature modules
│   ├── admin/         # Admin audit logs
│   ├── ai-insights/   # AI summaries, skill gaps, and interview questions
│   ├── analytics/     # Funnel and skill trend visualizations
│   ├── auth/          # Authentication flows
│   ├── candidates/    # Candidate directory and detail views
│   ├── dashboard/     # Dashboard KPIs and overview
│   ├── jobs/          # Job management and creation
│   ├── rankings/      # Candidate ranking and score breakdowns
│   ├── reports/       # PDF/CSV/XLSX report generation and downloads
│   ├── resumes/       # Single and bulk resume upload
│   └── settings/      # User profile settings
├── shared/            # Shared infrastructure
│   ├── components/    # Atomic UI (buttons, inputs, cards)
│   ├── hooks/         # Reusable custom hooks
│   ├── layouts/       # Route layouts (DashboardLayout, AuthLayout)
│   ├── lib/           # Third-party instance wrappers (React Query)
│   ├── services/      # Axios instance, Token Management
│   ├── types/         # Global types
│   └── utils/         # Helper functions (cn)
└── routes/            # Global App Router (ProtectedRoute, PublicRoute, RoleRoute)
```

### Authentication Flow

Authentication is deeply integrated into the frontend shell:
- **Registration**: Routes to backend `POST /api/v1/auth/register`. Payload strictly mandates `name`, `email`, and `password`.
- **Login**: Acquires `access_token` and `refresh_token`. Tokens are persisted safely using the singleton `TokenManager`.
- **Axios Interceptor**: `apiClient.ts` intercepts all requests, appending `Authorization: Bearer <token>`. 
- **Session Persistence**: On hard refresh, `AuthContext` asynchronously rehydrates by pinging `/api/v1/users/me`. If a `401 Unauthorized` is encountered, tokens are purged locally and the user is redirected safely to `/login`.

---

# Testing

Backend (note: live PostgreSQL DB integration tests require PostgreSQL + `pgvector` running on port `5433`):

```bash
cd backend
pytest tests/unit
pytest tests/integration
ruff check .
mypy .
```

AI Engine:

```bash
cd ai_engine
pytest tests
```

Frontend:

```bash
cd frontend
npx vitest run
```

---

# Development Phase

Milestones M0–M4 (V1) are complete across the backend API, AI engine, async Celery pipeline, frontend SPA, and QA/architecture documentation.

---

# Roadmap

- ✅ M0 – Foundation & DevOps Setup
- ✅ M1 – Core Data Models, Auth & Storage (`LocalStorageBackend` default, optional S3 interface)
- ✅ M2 – Async Pipeline & AI Services Integration
- ✅ M3 – Analytics, Reports, Admin & Frontend Feature Integration
- ✅ M4 – Documentation & QA Traceability Sync
- ⏳ Post-V1 – Production Deployment & S3 Cloud Storage Implementation

---

## License

Copyright © 2026 Nikhil Chaugule.

ARAS is licensed under the Apache License, Version 2.0 (Apache-2.0). See the [LICENSE](LICENSE) file for the full license text.

Third-party components remain subject to their respective licenses and notices.

---

# Author

**Nikhil Chaugule**

Bachelor of Engineering (Artificial Intelligence & Data Science)

Savitribai Phule Pune University

---

## Acknowledgements

This project is being developed as a production-oriented AI Recruitment Automation System with a strong emphasis on software engineering best practices, explainable AI, and scalable architecture.
