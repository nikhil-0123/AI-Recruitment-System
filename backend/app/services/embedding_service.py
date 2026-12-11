from __future__ import annotations

import hashlib
import math
import re
import sys
import time
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.candidate import Candidate
from app.models.candidate_embedding import CandidateEmbedding
from app.models.job import Job
from app.models.job_embedding import JobEmbedding
from app.repositories.embedding_repository import EmbeddingRepository
from app.repositories.exceptions import NotFoundError

_TOKEN_RE = re.compile(r"[a-z0-9_+#.]+")


class EmbeddingService:
    """Generate and persist semantic embeddings for candidates and jobs."""

    def __init__(self, repository: EmbeddingRepository | None = None) -> None:
        self.repository = repository or EmbeddingRepository()
        self.model_name = settings.EMBEDDING_MODEL
        self.embedding_dim = 384
        self.model_version = "1.0"

    async def generate_candidate_embedding(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
        text: str,
        regenerate: bool = False,
    ) -> CandidateEmbedding:
        candidate = await self._get_candidate_or_raise(db, candidate_id)
        if not regenerate:
            existing = await self.repository.get_candidate_embedding(db, candidate_id)
            if existing is not None and existing.embedding is not None:
                return existing
        embedding = await self._generate_embedding(text)
        return await self.repository.upsert_candidate_embedding(
            db,
            candidate.id,
            embedding,
            self.model_name,
            self.model_version,
        )

    async def generate_job_embedding(
        self,
        db: AsyncSession,
        job_id: uuid.UUID,
        text: str,
        regenerate: bool = False,
    ) -> JobEmbedding:
        job = await self._get_job_or_raise(db, job_id)
        if not regenerate:
            existing = await self.repository.get_job_embedding(db, job_id)
            if existing is not None and existing.embedding is not None:
                return existing
        embedding = await self._generate_embedding(text)
        return await self.repository.upsert_job_embedding(
            db,
            job.id,
            embedding,
            self.model_name,
            self.model_version,
        )

    async def get_candidate_embedding(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
    ) -> CandidateEmbedding | None:
        return await self.repository.get_candidate_embedding(db, candidate_id)

    async def get_job_embedding(
        self,
        db: AsyncSession,
        job_id: uuid.UUID,
    ) -> JobEmbedding | None:
        return await self.repository.get_job_embedding(db, job_id)

    async def measure_embedding_generation(self, text: str) -> dict[str, Any]:
        started = time.perf_counter()
        embedding = await self._generate_embedding(text)
        duration_ms = (time.perf_counter() - started) * 1000.0
        return {
            "dimension": len(embedding),
            "model_name": self.model_name,
            "duration_ms": round(duration_ms, 3),
        }

    async def _generate_embedding(self, text: str) -> list[float]:
        backend = (settings.EMBEDDING_BACKEND or "stub").strip().lower()
        if backend == "sentence_transformers":
            project_root = Path(__file__).resolve().parents[3]
            if str(project_root) not in sys.path:
                sys.path.insert(0, str(project_root))

            from ai_engine.embeddings.embedding_service import EmbeddingService as AIEmbeddingService

            ai_service = AIEmbeddingService(model_name=self.model_name)
            return [float(value) for value in ai_service.embed_text(text)]

        return self._generate_stub_embedding(text)

    def _generate_stub_embedding(self, text: str) -> list[float]:
        """Generate a deterministic L2-normalized vector via feature hashing."""
        cleaned = (text or "").strip().lower()
        vector = [0.0] * self.embedding_dim
        if not cleaned:
            return vector

        tokens = _TOKEN_RE.findall(cleaned)
        features: list[tuple[str, float]] = [(token, 1.0) for token in tokens]
        for token in tokens:
            if len(token) >= 3:
                for idx in range(len(token) - 2):
                    features.append((f"tri:{token[idx : idx + 3]}", 0.35))
        if not features:
            features = [(ch, 1.0) for ch in cleaned]

        for feature, weight in features:
            digest = hashlib.sha256(feature.encode("utf-8")).digest()
            bucket = int.from_bytes(digest[:4], "big") % self.embedding_dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vector[bucket] += sign * weight

        norm = math.sqrt(sum(val * val for val in vector))
        if norm == 0.0:
            return vector
        return [val / norm for val in vector]

    async def _get_candidate_or_raise(self, db: AsyncSession, candidate_id: uuid.UUID) -> Candidate:
        candidate = await db.get(Candidate, candidate_id)
        if candidate is None:
            raise NotFoundError("Candidate", candidate_id)
        return candidate

    async def _get_job_or_raise(self, db: AsyncSession, job_id: uuid.UUID) -> Job:
        job = await db.get(Job, job_id)
        if job is None:
            raise NotFoundError("Job", job_id)
        return job
