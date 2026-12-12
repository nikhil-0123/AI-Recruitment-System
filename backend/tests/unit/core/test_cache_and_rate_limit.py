from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI, HTTPException, Request
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

os.environ.setdefault("GEMINI_API_KEY", "test-gemini-key")

from app.core import rate_limit as rate_limit_module  # noqa: E402
from app.core.cache import CacheService  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.rate_limit import (  # noqa: E402
    RATE_LIMIT_DETAIL,
    RateLimiter,
    ai_rate_limiter,
    auth_rate_limiter,
    upload_rate_limiter,
)


def _make_request(
    host: str | None = "127.0.0.1",
    *,
    user_id: str | None = None,
    with_client: bool = True,
) -> Request:
    req = MagicMock(spec=Request)
    req.client = SimpleNamespace(host=host) if with_client else None
    req.state = SimpleNamespace()
    if user_id is not None:
        req.state.user_id = user_id
    return req


class TestConfigSettings:
    def test_redis_cache_and_rate_limit_defaults(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("GEMINI_API_KEY", "dummy-key")
        cfg = Settings(_env_file=None)  # type: ignore[call-arg]
        assert cfg.REDIS_URL == "redis://localhost:6379/0"
        assert cfg.CACHE_TTL_SECONDS == 60
        assert cfg.RATE_LIMIT_ENABLED is True

    def test_cache_ttl_must_be_positive(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("GEMINI_API_KEY", "dummy-key")
        monkeypatch.setenv("CACHE_TTL_SECONDS", "0")
        with pytest.raises(ValidationError):
            Settings(_env_file=None)  # type: ignore[call-arg]

    def test_gemini_api_key_remains_required(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)
        with pytest.raises(ValidationError):
            Settings(_env_file=None)  # type: ignore[call-arg]


class TestCacheService:
    @pytest.mark.asyncio
    async def test_get_set_delete_with_mock_client(self) -> None:
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(side_effect=['{"total": 5}', None])
        mock_client.set = AsyncMock()
        mock_client.delete = AsyncMock()

        cache = CacheService(default_ttl=120, client=mock_client)

        hit = await cache.get_json("analytics:dashboard")
        miss = await cache.get_json("analytics:missing")
        await cache.set_json("analytics:dashboard", {"total": 5})
        await cache.set_json("analytics:custom", {"ok": True}, ttl=30)
        await cache.delete("analytics:dashboard")

        assert hit == {"total": 5}
        assert miss is None
        mock_client.set.assert_any_await("analytics:dashboard", '{"total": 5}', ex=120)
        mock_client.set.assert_any_await("analytics:custom", '{"ok": true}', ex=30)
        mock_client.delete.assert_awaited_once_with("analytics:dashboard")

    @pytest.mark.asyncio
    async def test_fail_open_when_redis_raises(self) -> None:
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(side_effect=ConnectionError("Redis down"))
        mock_client.set = AsyncMock(side_effect=ConnectionError("Redis down"))
        mock_client.delete = AsyncMock(side_effect=TimeoutError("Redis timeout"))

        cache = CacheService(client=mock_client)

        assert await cache.get_json("k1") is None
        await cache.set_json("k1", {"a": 1})
        await cache.delete("k1")

    @pytest.mark.asyncio
    async def test_fail_open_on_invalid_json_or_unconfigured_url(self) -> None:
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value="not-valid-json{")
        cache_bad_json = CacheService(client=mock_client)
        assert await cache_bad_json.get_json("bad") is None

        cache_no_url = CacheService(redis_url="")
        assert await cache_no_url.get_json("k") is None
        await cache_no_url.set_json("k", {"v": 1})
        await cache_no_url.delete("k")

    @pytest.mark.asyncio
    async def test_owned_client_opened_and_closed(self) -> None:
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value='{"cached": true}')
        mock_client.aclose = AsyncMock()

        with patch("app.core.cache.aioredis.from_url", return_value=mock_client):
            cache = CacheService(redis_url="redis://localhost:6379/0")
            value = await cache.get_json("test:key")

        assert value == {"cached": True}
        mock_client.aclose.assert_awaited_once()


class TestRateLimiter:
    @pytest.mark.asyncio
    async def test_key_building_uses_user_or_ip_safely(self) -> None:
        limiter = RateLimiter(max_requests=5, window_seconds=60, scope="auth")

        req_ip = _make_request("10.0.0.5")
        assert limiter.build_key(req_ip) == "auth:10.0.0.5"

        uid = str(uuid4())
        req_user = _make_request("10.0.0.5", user_id=uid)
        assert limiter.build_key(req_user) == f"auth:{uid}"

        req_no_client = _make_request(with_client=False)
        assert limiter.build_key(req_no_client) == "auth:unknown"

    @pytest.mark.asyncio
    async def test_redis_incr_and_expire_enforces_limit(self) -> None:
        mock_client = AsyncMock()
        mock_client.incr = AsyncMock(side_effect=[1, 2, 3])
        mock_client.expire = AsyncMock()

        limiter = RateLimiter(
            max_requests=2,
            window_seconds=60,
            scope="ai",
            client=mock_client,
        )
        req = _make_request("192.168.1.10")

        await limiter(req)
        await limiter(req)
        with pytest.raises(HTTPException) as exc_info:
            await limiter(req)

        assert exc_info.value.status_code == 429
        assert exc_info.value.detail == RATE_LIMIT_DETAIL
        mock_client.expire.assert_awaited_once_with("ai:192.168.1.10", 60)

    @pytest.mark.asyncio
    async def test_disabled_rate_limiter_allows_immediately(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(rate_limit_module.settings, "RATE_LIMIT_ENABLED", False)
        mock_client = AsyncMock()
        limiter = RateLimiter(
            max_requests=1,
            window_seconds=60,
            scope="auth",
            client=mock_client,
        )
        req = _make_request("127.0.0.1")

        await limiter(req)
        await limiter(req)
        mock_client.incr.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_in_memory_sliding_window_fallback_and_expiry(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        mock_client = AsyncMock()
        mock_client.incr = AsyncMock(side_effect=ConnectionError("Redis offline"))

        now = [100.0]
        monkeypatch.setattr(rate_limit_module.time, "monotonic", lambda: now[0])

        limiter = RateLimiter(
            max_requests=2,
            window_seconds=10,
            scope="upload",
            client=mock_client,
        )
        req = _make_request("10.10.0.1")

        await limiter(req)
        now[0] = 102.0
        await limiter(req)
        now[0] = 105.0

        with pytest.raises(HTTPException) as exc_info:
            await limiter(req)
        assert exc_info.value.status_code == 429

        # Advance past first request's 10s window (100.0 + 10.0 < 111.0)
        now[0] = 111.0
        await limiter(req)

    def test_in_memory_fallback_is_thread_safe(self) -> None:
        limiter = RateLimiter(max_requests=5, window_seconds=60, scope="sync")
        key = "sync:127.0.0.1"

        def _hit() -> int:
            try:
                limiter._check_memory_sliding_window(key)
                return 200
            except HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: _hit(), range(20)))

        assert results.count(200) == 5
        assert results.count(429) == 15

    def test_preconfigured_rate_limiters_match_spec(self) -> None:
        assert (auth_rate_limiter.max_requests, auth_rate_limiter.window_seconds, auth_rate_limiter.scope) == (10, 60, "auth")
        assert (upload_rate_limiter.max_requests, upload_rate_limiter.window_seconds, upload_rate_limiter.scope) == (20, 60, "upload")
        assert (ai_rate_limiter.max_requests, ai_rate_limiter.window_seconds, ai_rate_limiter.scope) == (30, 60, "ai")

    @pytest.mark.asyncio
    async def test_fastapi_dependency_returns_429(self) -> None:
        limiter = RateLimiter(max_requests=2, window_seconds=60, scope="ep", redis_url="")
        test_app = FastAPI()

        @test_app.get("/ping", dependencies=[Depends(limiter)])
        async def _ping() -> dict[str, str]:
            return {"ok": "yes"}

        transport = ASGITransport(app=test_app)  # type: ignore[arg-type]
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            assert (await client.get("/ping")).status_code == 200
            assert (await client.get("/ping")).status_code == 200
            resp = await client.get("/ping")
            assert resp.status_code == 429
            assert resp.json()["detail"] == RATE_LIMIT_DETAIL
