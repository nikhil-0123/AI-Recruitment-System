from __future__ import annotations

import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

os.environ.setdefault("GEMINI_API_KEY", "test-gemini-key")

from app.api.deps import get_user_repository  # noqa: E402
from app.api.v1.analytics import get_analytics_service  # noqa: E402
from app.api.v1.analytics import router as analytics_router  # noqa: E402
from app.core.enums import UserRole  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.db.database import get_db  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.analytics_service import (  # noqa: E402
    DASHBOARD_CACHE_KEY,
    FUNNEL_CACHE_KEY,
    SKILLS_CACHE_KEY_PREFIX,
    AnalyticsService,
)


def _scalar_result(value: object) -> MagicMock:
    result = MagicMock()
    result.scalar_one_or_none.return_value = value
    return result


def _rows_result(rows: list[tuple[object, ...]]) -> MagicMock:
    result = MagicMock()
    result.all.return_value = rows
    return result


def _make_user(role: str) -> User:
    uid = uuid4()
    return User(
        id=uid,
        name=f"{role} user",
        email=f"{role}_{uid}@example.com",
        password_hash="hashed",
        role=role,
        is_active=True,
    )


def _auth_headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(subject=str(user.id))}"}


class TestAnalyticsService:
    @pytest.mark.asyncio
    async def test_get_dashboard_cache_miss_queries_db_and_caches(self) -> None:
        mock_db = AsyncMock(spec=AsyncSession)
        mock_db.execute = AsyncMock(
            side_effect=[
                _scalar_result(12),  # total_jobs
                _scalar_result(5),   # active_jobs
                _scalar_result(40),  # total_candidates
                _scalar_result(35),  # total_resumes
                _scalar_result(30),  # parsed_resumes
                _scalar_result(78.456),  # average_final_score
                _rows_result([
                    ("Highly Recommended", 8),
                    ("Recommended", 12),
                    ("Rejected", 4),
                ]),
            ]
        )

        mock_cache = AsyncMock()
        mock_cache.get_json = AsyncMock(return_value=None)
        mock_cache.set_json = AsyncMock()

        service = AnalyticsService(cache=mock_cache)
        result = await service.get_dashboard(mock_db)

        assert result == {
            "total_jobs": 12,
            "active_jobs": 5,
            "total_candidates": 40,
            "total_resumes": 35,
            "parsed_resumes": 30,
            "average_final_score": 78.46,
            "recommendation_distribution": {
                "Highly Recommended": 8,
                "Recommended": 12,
                "Consider": 0,
                "Rejected": 4,
            },
        }
        assert mock_db.execute.await_count == 7
        mock_cache.get_json.assert_awaited_once_with(DASHBOARD_CACHE_KEY)
        mock_cache.set_json.assert_awaited_once_with(DASHBOARD_CACHE_KEY, result)

    @pytest.mark.asyncio
    async def test_get_dashboard_empty_db_defaults_to_zero(self) -> None:
        mock_db = AsyncMock(spec=AsyncSession)
        mock_db.execute = AsyncMock(
            side_effect=[
                _scalar_result(0),
                _scalar_result(0),
                _scalar_result(0),
                _scalar_result(0),
                _scalar_result(0),
                _scalar_result(None),
                _rows_result([]),
            ]
        )
        mock_cache = AsyncMock()
        mock_cache.get_json = AsyncMock(return_value=None)
        mock_cache.set_json = AsyncMock()

        service = AnalyticsService(cache=mock_cache)
        result = await service.get_dashboard(mock_db)

        assert result["average_final_score"] == 0.0
        assert result["recommendation_distribution"] == {
            "Highly Recommended": 0,
            "Recommended": 0,
            "Consider": 0,
            "Rejected": 0,
        }

    @pytest.mark.asyncio
    async def test_get_dashboard_cache_hit_skips_db(self) -> None:
        cached_payload = {
            "total_jobs": 3,
            "active_jobs": 2,
            "total_candidates": 10,
            "total_resumes": 10,
            "parsed_resumes": 9,
            "average_final_score": 81.5,
            "recommendation_distribution": {
                "Highly Recommended": 2,
                "Recommended": 4,
                "Consider": 2,
                "Rejected": 1,
            },
        }
        mock_db = AsyncMock(spec=AsyncSession)
        mock_cache = AsyncMock()
        mock_cache.get_json = AsyncMock(return_value=cached_payload)
        mock_cache.set_json = AsyncMock()

        service = AnalyticsService(cache=mock_cache)
        result = await service.get_dashboard(mock_db)

        assert result == cached_payload
        mock_db.execute.assert_not_awaited()
        mock_cache.set_json.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_get_funnel_cache_miss_and_hit(self) -> None:
        mock_db = AsyncMock(spec=AsyncSession)
        mock_db.execute = AsyncMock(
            side_effect=[
                _scalar_result(50),
                _scalar_result(45),
                _scalar_result(30),
                _scalar_result(12),
            ]
        )
        mock_cache = AsyncMock()
        mock_cache.get_json = AsyncMock(return_value=None)
        mock_cache.set_json = AsyncMock()

        service = AnalyticsService(cache=mock_cache)
        funnel = await service.get_funnel(mock_db)

        assert funnel == {
            "uploaded_resumes": 50,
            "parsed_resumes": 45,
            "ranked_candidates": 30,
            "shortlisted_candidates": 12,
        }
        mock_cache.set_json.assert_awaited_once_with(FUNNEL_CACHE_KEY, funnel)

        mock_db_hit = AsyncMock(spec=AsyncSession)
        mock_cache.get_json = AsyncMock(return_value=funnel)
        cached_funnel = await service.get_funnel(mock_db_hit)
        assert cached_funnel == funnel
        mock_db_hit.execute.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_get_skills_cache_miss_and_hit(self) -> None:
        mock_db = AsyncMock(spec=AsyncSession)
        mock_db.execute = AsyncMock(
            side_effect=[
                _rows_result([("Python", 15), ("FastAPI", 9)]),
                _rows_result([("Python", 6), ("PostgreSQL", 4)]),
            ]
        )
        mock_cache = AsyncMock()
        mock_cache.get_json = AsyncMock(return_value=None)
        mock_cache.set_json = AsyncMock()

        service = AnalyticsService(cache=mock_cache)
        skills = await service.get_skills(mock_db, limit=10)

        assert skills == {
            "top_candidate_skills": [
                {"skill_name": "Python", "count": 15},
                {"skill_name": "FastAPI", "count": 9},
            ],
            "top_job_skills": [
                {"skill_name": "Python", "count": 6},
                {"skill_name": "PostgreSQL", "count": 4},
            ],
        }
        mock_cache.set_json.assert_awaited_once_with(
            f"{SKILLS_CACHE_KEY_PREFIX}:10", skills
        )

        mock_db_hit = AsyncMock(spec=AsyncSession)
        mock_cache.get_json = AsyncMock(return_value=skills)
        cached_skills = await service.get_skills(mock_db_hit, limit=10)
        assert cached_skills == skills
        mock_db_hit.execute.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_get_skills_validates_limit(self) -> None:
        service = AnalyticsService(cache=AsyncMock())
        with pytest.raises(ValueError):
            await service.get_skills(AsyncMock(spec=AsyncSession), limit=0)


@pytest.fixture
def analytics_test_app():
    test_app = FastAPI()
    test_app.include_router(analytics_router, prefix="/api/v1")

    users_by_id: dict[str, User] = {}
    mock_db = AsyncMock(spec=AsyncSession)
    mock_user_repo = AsyncMock()

    async def _get_by_id_or_raise(_db: AsyncSession, user_id: str) -> User:
        return users_by_id[str(user_id)]

    mock_user_repo.get_by_id_or_raise.side_effect = _get_by_id_or_raise

    mock_service = AsyncMock(spec=AnalyticsService)
    mock_service.get_dashboard.return_value = {
        "total_jobs": 4,
        "active_jobs": 2,
        "total_candidates": 20,
        "total_resumes": 18,
        "parsed_resumes": 16,
        "average_final_score": 74.25,
        "recommendation_distribution": {
            "Highly Recommended": 3,
            "Recommended": 7,
            "Consider": 4,
            "Rejected": 2,
        },
    }
    mock_service.get_funnel.return_value = {
        "uploaded_resumes": 18,
        "parsed_resumes": 16,
        "ranked_candidates": 12,
        "shortlisted_candidates": 10,
    }
    mock_service.get_skills.return_value = {
        "top_candidate_skills": [{"skill_name": "Python", "count": 11}],
        "top_job_skills": [{"skill_name": "FastAPI", "count": 5}],
    }

    test_app.dependency_overrides[get_db] = lambda: mock_db
    test_app.dependency_overrides[get_user_repository] = lambda: mock_user_repo
    test_app.dependency_overrides[get_analytics_service] = lambda: mock_service

    yield SimpleNamespace(
        app=test_app,
        users_by_id=users_by_id,
        mock_service=mock_service,
    )

    test_app.dependency_overrides = {}


class TestAnalyticsEndpoints:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "role",
        [UserRole.ADMIN.value, UserRole.RECRUITER.value, UserRole.HIRING_MANAGER.value],
    )
    async def test_allowed_roles_can_access_all_analytics_endpoints(
        self, analytics_test_app, role: str
    ) -> None:
        user = _make_user(role)
        analytics_test_app.users_by_id[str(user.id)] = user
        headers = _auth_headers(user)

        transport = ASGITransport(app=analytics_test_app.app)  # type: ignore[arg-type]
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            dash = await client.get("/api/v1/analytics/dashboard", headers=headers)
            funnel = await client.get("/api/v1/analytics/funnel", headers=headers)
            skills = await client.get("/api/v1/analytics/skills", headers=headers)

        assert dash.status_code == 200
        assert dash.json()["total_jobs"] == 4
        assert dash.json()["recommendation_distribution"]["Highly Recommended"] == 3

        assert funnel.status_code == 200
        assert funnel.json()["shortlisted_candidates"] == 10

        assert skills.status_code == 200
        assert skills.json()["top_candidate_skills"] == [
            {"skill_name": "Python", "count": 11}
        ]
        assert skills.json()["top_job_skills"] == [
            {"skill_name": "FastAPI", "count": 5}
        ]

    @pytest.mark.asyncio
    async def test_unauthenticated_and_forbidden_roles_rejected(
        self, analytics_test_app
    ) -> None:
        unauthorized_user = _make_user("guest")
        analytics_test_app.users_by_id[str(unauthorized_user.id)] = unauthorized_user
        forbidden_headers = _auth_headers(unauthorized_user)

        transport = ASGITransport(app=analytics_test_app.app)  # type: ignore[arg-type]
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for endpoint in (
                "/api/v1/analytics/dashboard",
                "/api/v1/analytics/funnel",
                "/api/v1/analytics/skills",
            ):
                unauth = await client.get(endpoint)
                assert unauth.status_code == 401

                forbidden = await client.get(endpoint, headers=forbidden_headers)
                assert forbidden.status_code == 403
