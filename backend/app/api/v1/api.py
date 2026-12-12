from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.admin import router as admin_router
from app.api.v1.ai import router as ai_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.candidates import router as candidates_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.jobs_status import router as jobs_status_router
from app.api.v1.rankings import router as rankings_router
from app.api.v1.reports import router as reports_router
from app.api.v1.resumes import router as resumes_router
from app.api.v1.users import router as users_router

api_router = APIRouter()

api_router.include_router(auth_router)
api_router.include_router(users_router)
api_router.include_router(jobs_status_router)
api_router.include_router(jobs_router)
api_router.include_router(candidates_router)
api_router.include_router(resumes_router)
api_router.include_router(rankings_router)
api_router.include_router(ai_router)
api_router.include_router(analytics_router)
api_router.include_router(reports_router)
api_router.include_router(admin_router)
