import threading
import time
from collections import deque

import redis.asyncio as aioredis
from fastapi import HTTPException, Request, status

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

RATE_LIMIT_DETAIL = "Rate limit exceeded. Try again later."


class RateLimiter:
    """
    FastAPI dependency implementing fixed-window Redis rate limiting (INCR + EXPIRE)
    with a thread-safe in-memory sliding-window fallback when Redis is unavailable.
    """

    def __init__(
        self,
        max_requests: int,
        window_seconds: int,
        scope: str = "default",
        *,
        redis_url: str | None = None,
        client: aioredis.Redis | None = None,
    ) -> None:
        if max_requests < 1:
            raise ValueError("max_requests must be at least 1")
        if window_seconds < 1:
            raise ValueError("window_seconds must be at least 1")

        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.scope = scope
        self.redis_url = redis_url if redis_url is not None else settings.REDIS_URL
        self._client = client
        self._lock = threading.Lock()
        self._memory_windows: dict[str, deque[float]] = {}

    def reset(self) -> None:
        """Clear in-memory fallback buckets (useful for test isolation)."""
        with self._lock:
            self._memory_windows.clear()

    @staticmethod
    def _extract_identifier(request: Request) -> str:
        state = getattr(request, "state", None)
        if state is not None:
            user_id = getattr(state, "user_id", None)
            if user_id is not None:
                return str(user_id)
            user = getattr(state, "user", None)
            if user is not None:
                uid = getattr(user, "id", None)
                if uid is not None:
                    return str(uid)

        client = getattr(request, "client", None)
        host = getattr(client, "host", None) if client is not None else None
        if host:
            return str(host)
        return "unknown"

    def build_key(self, request: Request) -> str:
        """Build the rate-limit key formatted as '{scope}:{user_or_ip}'."""
        return f"{self.scope}:{self._extract_identifier(request)}"

    def _acquire_client(self) -> tuple[aioredis.Redis, bool]:
        if self._client is not None:
            return self._client, False
        if not self.redis_url or not self.redis_url.startswith(("redis://", "rediss://")):
            raise RuntimeError("Redis URL is not configured")
        client: aioredis.Redis = aioredis.from_url(  # type: ignore[no-untyped-call]
            self.redis_url,
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
        )
        return client, True

    async def _increment_redis(self, key: str) -> int:
        client: aioredis.Redis | None = None
        owns_client = False
        try:
            client, owns_client = self._acquire_client()
            count = int(await client.incr(key))
            if count == 1:
                await client.expire(key, self.window_seconds)
            return count
        finally:
            if owns_client and client is not None:
                try:
                    await client.aclose()
                except Exception:
                    pass

    def _check_memory_sliding_window(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            timestamps = self._memory_windows.setdefault(key, deque())
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if len(timestamps) >= self.max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=RATE_LIMIT_DETAIL,
                )
            timestamps.append(now)

    async def __call__(self, request: Request) -> None:
        """Enforce rate limiting for the incoming FastAPI request."""
        if not settings.RATE_LIMIT_ENABLED:
            return

        key = self.build_key(request)
        try:
            count = await self._increment_redis(key)
        except Exception as exc:
            logger.warning(
                "rate_limit_redis_fallback",
                scope=self.scope,
                key=key,
                error=str(exc),
            )
            self._check_memory_sliding_window(key)
            return

        if count > self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=RATE_LIMIT_DETAIL,
            )


def create_auth_rate_limiter() -> RateLimiter:
    """Create rate limiter for authentication endpoints (10 requests / 60s)."""
    return RateLimiter(max_requests=10, window_seconds=60, scope="auth")


def create_upload_rate_limiter() -> RateLimiter:
    """Create rate limiter for resume upload endpoints (20 requests / 60s)."""
    return RateLimiter(max_requests=20, window_seconds=60, scope="upload")


def create_ai_rate_limiter() -> RateLimiter:
    """Create rate limiter for AI endpoints (30 requests / 60s)."""
    return RateLimiter(max_requests=30, window_seconds=60, scope="ai")


# Preconfigured shared dependencies per 09_API_Specification.md Section 17
auth_rate_limiter = create_auth_rate_limiter()
upload_rate_limiter = create_upload_rate_limiter()
ai_rate_limiter = create_ai_rate_limiter()
