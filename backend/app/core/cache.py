from __future__ import annotations

import json
from typing import Any

import redis.asyncio as aioredis

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class CacheService:
    """
    Fail-open asynchronous Redis JSON cache service.

    If Redis is unconfigured, unreachable, or raises any error, methods log
    a warning and degrade gracefully (return None / no-op) without failing
    the caller's request.
    """

    def __init__(
        self,
        redis_url: str | None = None,
        default_ttl: int | None = None,
        client: aioredis.Redis | None = None,
    ) -> None:
        self.redis_url = redis_url if redis_url is not None else settings.REDIS_URL
        self.default_ttl = (
            default_ttl if default_ttl is not None else settings.CACHE_TTL_SECONDS
        )
        self._client = client

    def _acquire_client(self) -> tuple[aioredis.Redis | None, bool]:
        if self._client is not None:
            return self._client, False
        if not self.redis_url or not self.redis_url.startswith(("redis://", "rediss://")):
            return None, False
        client: aioredis.Redis = aioredis.from_url(  # type: ignore[no-untyped-call]
            self.redis_url,
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
        )
        return client, True

    @staticmethod
    async def _release_client(client: aioredis.Redis | None, owns_client: bool) -> None:
        if owns_client and client is not None:
            try:
                await client.aclose()
            except Exception:
                pass

    async def get_json(self, key: str) -> Any | None:
        """Retrieve and JSON-decode a cached value, returning None on miss or error."""
        client: aioredis.Redis | None = None
        owns_client = False
        try:
            client, owns_client = self._acquire_client()
            if client is None:
                return None
            raw = await client.get(key)
            if raw is None:
                return None
            return json.loads(raw)
        except Exception as exc:
            logger.warning("cache_get_failed", key=key, error=str(exc))
            return None
        finally:
            await self._release_client(client, owns_client)

    async def set_json(self, key: str, value: Any, ttl: int | None = None) -> None:
        """JSON-encode and store a value in Redis with an optional TTL override."""
        client: aioredis.Redis | None = None
        owns_client = False
        try:
            client, owns_client = self._acquire_client()
            if client is None:
                return
            payload = json.dumps(value, default=str)
            effective_ttl = ttl if ttl is not None else self.default_ttl
            if effective_ttl > 0:
                await client.set(key, payload, ex=effective_ttl)
            else:
                await client.set(key, payload)
        except Exception as exc:
            logger.warning("cache_set_failed", key=key, error=str(exc))
        finally:
            await self._release_client(client, owns_client)

    async def delete(self, key: str) -> None:
        """Delete a cached key from Redis, ignoring errors."""
        client: aioredis.Redis | None = None
        owns_client = False
        try:
            client, owns_client = self._acquire_client()
            if client is None:
                return
            await client.delete(key)
        except Exception as exc:
            logger.warning("cache_delete_failed", key=key, error=str(exc))
        finally:
            await self._release_client(client, owns_client)


def get_cache_service() -> CacheService:
    """FastAPI dependency returning a CacheService instance."""
    return CacheService()
