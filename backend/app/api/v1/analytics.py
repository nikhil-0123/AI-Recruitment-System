from __future__ import annotations

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_roles
from app.core.cache import CacheService, get_cache_service
from app.core.enums import UserRole
from app.db.database import get_db
from app.models.user import User
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/analytics", tags=["Analytics"])


class DashboardAnalyticsResponse(BaseModel):
    total_jobs: int
    active_jobs: int
    total_candidates: int
    total_resumes: int
    parsed_resumes: int
    average_final_score: float
    recommendation_distribution: dict[str, int]


class FunnelAnalyticsResponse(BaseModel):
    uploaded_resumes: int
    parsed_resumes: int
    ranked_candidates: int
    shortlisted_candidates: int


class SkillCountItem(BaseModel):
    skill_name: str
    count: int


class SkillsAnalyticsResponse(BaseModel):
    top_candidate_skills: list[SkillCountItem]
    top_job_skills: list[SkillCountItem]


def get_analytics_service(
    cache: CacheService = Depends(get_cache_service),
) -> AnalyticsService:
    """FastAPI dependency providing AnalyticsService wired with CacheService."""
    return AnalyticsService(cache=cache)


@router.get(
    "/dashboard",
    response_model=DashboardAnalyticsResponse,
    status_code=status.HTTP_200_OK,
)
async def get_dashboard_analytics(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    service: AnalyticsService = Depends(get_analytics_service),
) -> DashboardAnalyticsResponse:
    """Return aggregated recruitment dashboard KPIs and recommendation distribution."""
    data = await service.get_dashboard(db)
    return DashboardAnalyticsResponse.model_validate(data)


@router.get(
    "/funnel",
    response_model=FunnelAnalyticsResponse,
    status_code=status.HTTP_200_OK,
)
async def get_funnel_analytics(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    service: AnalyticsService = Depends(get_analytics_service),
) -> FunnelAnalyticsResponse:
    """Return hiring funnel counts across upload, parsing, ranking, and shortlisting."""
    data = await service.get_funnel(db)
    return FunnelAnalyticsResponse.model_validate(data)


@router.get(
    "/skills",
    response_model=SkillsAnalyticsResponse,
    status_code=status.HTTP_200_OK,
)
async def get_skills_analytics(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    service: AnalyticsService = Depends(get_analytics_service),
) -> SkillsAnalyticsResponse:
    """Return top 10 candidate skills and top 10 job skills by frequency."""
    data = await service.get_skills(db, limit=10)
    return SkillsAnalyticsResponse.model_validate(data)
