from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from typing import BinaryIO
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import openpyxl  # type: ignore[import-untyped]
import pypdf
import pytest
from celery.exceptions import Retry

from app.core.enums import UserRole
from app.core.exceptions import ConflictError, ValidationError
from app.models.report import Report
from app.repositories.exceptions import NotFoundError
from app.services.report_service import ReportPermissionError, ReportService
from app.services.storage_service import StorageBackend
import app.tasks.tasks as tasks_module


class InMemoryStorageBackend(StorageBackend):
    """In-memory StorageBackend for sandbox-safe unit testing."""

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    async def save_file(self, filename: str, file_obj: BinaryIO) -> str:
        key = f"uploads/{uuid4().hex}_{filename}"
        self.files[key] = file_obj.read()
        return key

    async def delete_file(self, file_url: str) -> None:
        self.files.pop(file_url, None)

    async def get_file(self, file_url: str) -> BinaryIO:
        if file_url not in self.files:
            raise FileNotFoundError(f"File not found: {file_url}")
        return io.BytesIO(self.files[file_url])


def _make_user(role: UserRole, user_id=None) -> SimpleNamespace:
    return SimpleNamespace(
        id=user_id or uuid4(),
        name=f"{role.value} user",
        email=f"{role.value}@example.com",
        role=role.value,
        is_active=True,
    )


def _make_job(job_id=None) -> SimpleNamespace:
    return SimpleNamespace(
        id=job_id or uuid4(),
        recruiter_id=uuid4(),
        title="Senior Backend Engineer",
        description="Python, FastAPI, PostgreSQL",
        experience_required=4,
        education_required="Bachelor's Degree",
        status="active",
    )


def _make_candidate_score_row(
    *,
    rank: int,
    full_name: str,
    email: str,
    final_score: float,
    skill_score: float,
    experience_score: float,
    education_score: float,
    semantic_score: float,
    ai_score: float,
    recommendation: str,
    matched_skills: list[str],
    missing_skills: list[str],
) -> tuple[SimpleNamespace, str, str]:
    score = SimpleNamespace(
        candidate_id=uuid4(),
        rank_position=rank,
        final_score=Decimal(str(final_score)),
        skill_score=Decimal(str(skill_score)),
        experience_score=Decimal(str(experience_score)),
        education_score=Decimal(str(education_score)),
        semantic_score=Decimal(str(semantic_score)),
        ai_score=Decimal(str(ai_score)),
        recommendation=recommendation,
        matched_skills=matched_skills,
        missing_skills=missing_skills,
    )
    return score, full_name, email


def _mock_db_with_rows(rows: list[tuple[SimpleNamespace, str, str]]) -> AsyncMock:
    db = AsyncMock()
    execute_result = MagicMock()
    execute_result.all.return_value = rows
    db.execute = AsyncMock(return_value=execute_result)
    return db


@pytest.mark.asyncio
async def test_create_report_record_validates_job_and_type() -> None:
    recruiter_id = uuid4()
    job_id = uuid4()
    fake_job = _make_job(job_id)

    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=fake_job)

    report_repo = MagicMock()

    async def _fake_create(_db: object, data: dict[str, object]) -> Report:
        return Report(
            id=uuid4(),
            recruiter_id=data["recruiter_id"],  # type: ignore[arg-type]
            job_id=data["job_id"],  # type: ignore[arg-type]
            report_type=str(data["report_type"]),
            status=str(data["status"]),
        )

    report_repo.create = AsyncMock(side_effect=_fake_create)
    service = ReportService(report_repository=report_repo, job_repository=job_repo)
    db = AsyncMock()

    report = await service.create_report_record(db, recruiter_id, job_id, "PDF")
    assert report.recruiter_id == recruiter_id
    assert report.job_id == job_id
    assert report.report_type == "pdf"
    assert report.status == "PENDING"

    with pytest.raises(ValidationError, match="Unsupported report type"):
        await service.create_report_record(db, recruiter_id, job_id, "docx")

    job_repo.get_by_id_or_raise = AsyncMock(side_effect=NotFoundError("Job", job_id))
    with pytest.raises(NotFoundError):
        await service.create_report_record(db, recruiter_id, job_id, "csv")


@pytest.mark.asyncio
async def test_generate_csv_report_saves_and_reads_back() -> None:
    job = _make_job()
    report = Report(
        id=uuid4(),
        recruiter_id=uuid4(),
        job_id=job.id,
        report_type="csv",
        status="PENDING",
    )
    rows = [
        _make_candidate_score_row(
            rank=1,
            full_name="Alice Johnson",
            email="alice@example.com",
            final_score=91.25,
            skill_score=95.0,
            experience_score=90.0,
            education_score=85.0,
            semantic_score=92.0,
            ai_score=90.0,
            recommendation="Highly Recommended",
            matched_skills=["Python", "FastAPI"],
            missing_skills=["Kubernetes"],
        ),
        _make_candidate_score_row(
            rank=2,
            full_name="Bob Smith",
            email="bob@example.com",
            final_score=72.5,
            skill_score=75.0,
            experience_score=70.0,
            education_score=80.0,
            semantic_score=70.0,
            ai_score=70.0,
            recommendation="Recommended",
            matched_skills=["Python"],
            missing_skills=["FastAPI", "Kubernetes"],
        ),
    ]

    storage = InMemoryStorageBackend()
    report_repo = MagicMock()
    report_repo.get_by_id_or_raise = AsyncMock(return_value=report)

    async def _fake_update(_db: object, obj: Report, data: dict[str, object]) -> Report:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    report_repo.update = AsyncMock(side_effect=_fake_update)
    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=job)

    service = ReportService(
        report_repository=report_repo,
        job_repository=job_repo,
        storage_service=storage,
    )
    db = _mock_db_with_rows(rows)

    updated = await service.generate_report(db, report.id)
    assert updated.status == "COMPLETED"
    assert updated.file_url is not None
    assert updated.generated_at is not None

    saved_bytes = storage.files[updated.file_url]
    parsed = list(csv.DictReader(io.StringIO(saved_bytes.decode("utf-8"))))
    assert len(parsed) == 2
    assert parsed[0]["rank"] == "1"
    assert parsed[0]["full_name"] == "Alice Johnson"
    assert parsed[0]["email"] == "alice@example.com"
    assert parsed[0]["final_score"] == "91.25"
    assert parsed[0]["recommendation"] == "Highly Recommended"
    assert parsed[0]["matched_skills"] == "Python, FastAPI"
    assert parsed[1]["full_name"] == "Bob Smith"


@pytest.mark.asyncio
async def test_generate_xlsx_report_reads_back_with_openpyxl() -> None:
    job = _make_job()
    report = Report(
        id=uuid4(),
        recruiter_id=uuid4(),
        job_id=job.id,
        report_type="xlsx",
        status="PENDING",
    )
    rows = [
        _make_candidate_score_row(
            rank=1,
            full_name="Carol Lee",
            email="carol@example.com",
            final_score=88.0,
            skill_score=90.0,
            experience_score=85.0,
            education_score=80.0,
            semantic_score=91.0,
            ai_score=87.0,
            recommendation="Highly Recommended",
            matched_skills=["Python", "PostgreSQL"],
            missing_skills=[],
        ),
    ]

    storage = InMemoryStorageBackend()
    report_repo = MagicMock()
    report_repo.get_by_id_or_raise = AsyncMock(return_value=report)

    async def _fake_update(_db: object, obj: Report, data: dict[str, object]) -> Report:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    report_repo.update = AsyncMock(side_effect=_fake_update)
    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=job)

    service = ReportService(
        report_repository=report_repo,
        job_repository=job_repo,
        storage_service=storage,
    )
    updated = await service.generate_report(_mock_db_with_rows(rows), report.id)
    assert updated.status == "COMPLETED"
    assert updated.file_url is not None

    wb = openpyxl.load_workbook(io.BytesIO(storage.files[updated.file_url]))
    assert "Candidate Rankings" in wb.sheetnames
    assert "Summary" in wb.sheetnames

    rankings_ws = wb["Candidate Rankings"]
    assert rankings_ws["A1"].value == "ARAS Candidate Ranking Report"
    assert rankings_ws["B2"].value == job.title
    assert rankings_ws.cell(row=6, column=2).value == "Candidate Name"
    assert rankings_ws.cell(row=7, column=1).value == 1
    assert rankings_ws.cell(row=7, column=2).value == "Carol Lee"
    assert rankings_ws.cell(row=7, column=4).value == 88.0

    summary_ws = wb["Summary"]
    summary_values = [
        (summary_ws.cell(row=r, column=1).value, summary_ws.cell(row=r, column=2).value)
        for r in range(1, summary_ws.max_row + 1)
    ]
    assert ("Total Candidates Ranked", 1) in summary_values
    assert ("Average Final Score", 88.0) in summary_values


@pytest.mark.asyncio
async def test_generate_pdf_report_parses_cleanly_with_pypdf_including_multipage() -> None:
    job = _make_job()
    report = Report(
        id=uuid4(),
        recruiter_id=uuid4(),
        job_id=job.id,
        report_type="pdf",
        status="PENDING",
    )
    rows = [
        _make_candidate_score_row(
            rank=idx,
            full_name=f"Candidate {idx} (Senior)",
            email=f"cand{idx}@example.com",
            final_score=round(95.0 - idx * 1.5, 2),
            skill_score=90.0,
            experience_score=85.0,
            education_score=80.0,
            semantic_score=88.0,
            ai_score=86.0,
            recommendation="Highly Recommended" if idx <= 5 else "Recommended",
            matched_skills=["Python", "C++ \\ Rust"],
            missing_skills=["AWS"],
        )
        for idx in range(1, 22)
    ]

    storage = InMemoryStorageBackend()
    report_repo = MagicMock()
    report_repo.get_by_id_or_raise = AsyncMock(return_value=report)

    async def _fake_update(_db: object, obj: Report, data: dict[str, object]) -> Report:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    report_repo.update = AsyncMock(side_effect=_fake_update)
    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=job)

    service = ReportService(
        report_repository=report_repo,
        job_repository=job_repo,
        storage_service=storage,
    )
    updated = await service.generate_report(_mock_db_with_rows(rows), report.id)
    assert updated.status == "COMPLETED"
    assert updated.file_url is not None

    pdf_bytes = storage.files[updated.file_url]
    assert pdf_bytes.startswith(b"%PDF-1.4")

    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    assert len(reader.pages) > 1
    extracted = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "ARAS Candidate Ranking Report" in extracted
    assert "Senior Backend Engineer" in extracted
    assert "Total Ranked Candidates: 21" in extracted
    assert "Candidate 1 (Senior)" in extracted
    assert "Candidate 21 (Senior)" in extracted
    assert "cand21@example.com" in extracted


@pytest.mark.asyncio
async def test_generate_report_sets_failed_status_on_error() -> None:
    job = _make_job()
    report = Report(
        id=uuid4(),
        recruiter_id=uuid4(),
        job_id=job.id,
        report_type="pdf",
        status="PENDING",
    )

    storage = MagicMock()
    storage.save_file = AsyncMock(side_effect=OSError("disk full"))
    report_repo = MagicMock()
    report_repo.get_by_id_or_raise = AsyncMock(return_value=report)

    async def _fake_update(_db: object, obj: Report, data: dict[str, object]) -> Report:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    report_repo.update = AsyncMock(side_effect=_fake_update)
    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=job)

    service = ReportService(
        report_repository=report_repo,
        job_repository=job_repo,
        storage_service=storage,
    )
    with pytest.raises(OSError, match="disk full"):
        await service.generate_report(_mock_db_with_rows([]), report.id)

    assert report.status == "FAILED"


@pytest.mark.asyncio
async def test_get_report_for_download_rbac_and_status() -> None:
    owner_id = uuid4()
    other_recruiter_id = uuid4()
    storage = InMemoryStorageBackend()
    file_url = await storage.save_file("report.csv", io.BytesIO(b"rank,full_name\n1,Alice\n"))

    completed_report = Report(
        id=uuid4(),
        recruiter_id=owner_id,
        job_id=uuid4(),
        report_type="csv",
        status="COMPLETED",
        file_url=file_url,
        generated_at=datetime.now(timezone.utc),
    )

    report_repo = MagicMock()
    report_repo.get_by_id_or_raise = AsyncMock(return_value=completed_report)
    service = ReportService(report_repository=report_repo, storage_service=storage)
    db = AsyncMock()

    # Owner recruiter, admin, and hiring manager can download
    for user in (
        _make_user(UserRole.RECRUITER, owner_id),
        _make_user(UserRole.ADMIN),
        _make_user(UserRole.HIRING_MANAGER),
    ):
        rep, stream = await service.get_report_for_download(db, completed_report.id, user)
        try:
            assert rep.id == completed_report.id
            assert stream.read() == b"rank,full_name\n1,Alice\n"
        finally:
            stream.close()

    # Another recruiter is denied
    with pytest.raises(ReportPermissionError):
        await service.get_report_for_download(
            db, completed_report.id, _make_user(UserRole.RECRUITER, other_recruiter_id)
        )

    # Non-completed report raises ConflictError
    pending_report = Report(
        id=uuid4(),
        recruiter_id=owner_id,
        job_id=uuid4(),
        report_type="pdf",
        status="PENDING",
    )
    report_repo.get_by_id_or_raise = AsyncMock(return_value=pending_report)
    with pytest.raises(ConflictError):
        await service.get_report_for_download(
            db, pending_report.id, _make_user(UserRole.ADMIN)
        )


@pytest.mark.asyncio
async def test_list_reports_scopes_by_role() -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    admin = _make_user(UserRole.ADMIN)
    hm = _make_user(UserRole.HIRING_MANAGER)
    job_id = uuid4()

    recruiter_reports = [
        Report(id=uuid4(), recruiter_id=recruiter.id, job_id=job_id, report_type="csv", status="COMPLETED")
    ]
    all_reports = recruiter_reports + [
        Report(id=uuid4(), recruiter_id=uuid4(), job_id=job_id, report_type="pdf", status="COMPLETED")
    ]

    report_repo = MagicMock()
    report_repo.list_by_recruiter = AsyncMock(return_value=recruiter_reports)

    db = AsyncMock()
    scalars_mock = MagicMock()
    scalars_mock.all.return_value = all_reports
    execute_result = MagicMock()
    execute_result.scalars.return_value = scalars_mock
    db.execute = AsyncMock(return_value=execute_result)

    service = ReportService(report_repository=report_repo)

    res_recruiter = await service.list_reports(db, recruiter, job_id=job_id)
    assert res_recruiter == recruiter_reports
    report_repo.list_by_recruiter.assert_awaited_once_with(
        db,
        recruiter_id=recruiter.id,
        job_id=job_id,
        limit=50,
        offset=0,
    )

    assert await service.list_reports(db, admin, job_id=job_id) == all_reports
    assert await service.list_reports(db, hm, job_id=job_id) == all_reports


@pytest.mark.asyncio
async def test_generate_report_task_success_retry_and_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert tasks_module.generate_report_task.max_retries == 2
    assert tasks_module.generate_report_task.queue == "exports"

    async_job_id = str(uuid4())
    report_id = uuid4()
    job_obj = SimpleNamespace(
        id=async_job_id,
        status="PENDING",
        attempts=0,
        started_at=None,
        completed_at=None,
        celery_task_id=None,
        error_message=None,
        result_json=None,
    )
    fake_db = AsyncMock()
    fake_db.get = AsyncMock(return_value=job_obj)
    fake_db.flush = AsyncMock()

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return fake_db

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    fake_report = SimpleNamespace(id=report_id, file_url="uploads/report.pdf", status="COMPLETED")
    fake_report_svc = MagicMock()
    fake_report_svc.generate_report = AsyncMock(return_value=fake_report)

    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.report_service.ReportService", lambda: fake_report_svc)
    monkeypatch.setattr(
        tasks_module,
        "asyncio",
        SimpleNamespace(get_event_loop=lambda: DummyLoop()),
    )

    res = await tasks_module.generate_report_task(async_job_id, str(report_id))
    assert res["status"] == "completed"
    assert job_obj.status == "COMPLETED"
    assert job_obj.result_json == {
        "report_id": str(report_id),
        "file_url": "uploads/report.pdf",
        "status": "COMPLETED",
    }

    # Retry branch
    failing_svc = MagicMock()
    failing_svc.generate_report = AsyncMock(side_effect=RuntimeError("transient error"))
    retry_mock = MagicMock(side_effect=Retry("retry report"))
    monkeypatch.setattr("app.services.report_service.ReportService", lambda: failing_svc)
    monkeypatch.setattr(tasks_module.generate_report_task, "retry", retry_mock)

    with pytest.raises(Retry):
        await tasks_module.generate_report_task(async_job_id, str(report_id))

    assert job_obj.status == "RETRYING"
    assert job_obj.error_message == "transient error"
    assert retry_mock.call_args.kwargs["countdown"] == 30

    # Exhausted retries branch -> FAILED
    monkeypatch.setattr(tasks_module, "_get_retry_state", lambda _self: (2, 2))
    with pytest.raises(RuntimeError, match="transient error"):
        await tasks_module.generate_report_task(async_job_id, str(report_id))

    assert job_obj.status == "FAILED"
    assert job_obj.attempts == 3


@pytest.mark.asyncio
async def test_generate_reports_with_no_candidates() -> None:
    job = _make_job()
    storage = InMemoryStorageBackend()
    job_repo = MagicMock()
    job_repo.get_by_id_or_raise = AsyncMock(return_value=job)
    report_repo = MagicMock()

    async def _fake_update(_db: object, obj: Report, data: dict[str, object]) -> Report:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    report_repo.update = AsyncMock(side_effect=_fake_update)
    service = ReportService(
        report_repository=report_repo,
        job_repository=job_repo,
        storage_service=storage,
    )

    for report_type in ("csv", "xlsx", "pdf"):
        report = Report(
            id=uuid4(),
            recruiter_id=uuid4(),
            job_id=job.id,
            report_type=report_type,
            status="PENDING",
        )
        report_repo.get_by_id_or_raise = AsyncMock(return_value=report)
        updated = await service.generate_report(_mock_db_with_rows([]), report.id)
        assert updated.status == "COMPLETED"
        assert updated.file_url is not None
        raw = storage.files[updated.file_url]
        if report_type == "pdf":
            reader = pypdf.PdfReader(io.BytesIO(raw))
            text = "\n".join(p.extract_text() or "" for p in reader.pages)
            assert "No ranked candidates found for this job." in text
        elif report_type == "xlsx":
            wb = openpyxl.load_workbook(io.BytesIO(raw))
            assert "Candidate Rankings" in wb.sheetnames
        else:
            assert raw.decode("utf-8").startswith("rank,candidate_id,full_name")
