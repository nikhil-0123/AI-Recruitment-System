from __future__ import annotations

import csv
import io
import textwrap
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from typing import BinaryIO, Sequence
from uuid import UUID

import openpyxl  # type: ignore[import-untyped]
from openpyxl.styles import Font  # type: ignore[import-untyped]
from openpyxl.utils import get_column_letter  # type: ignore[import-untyped]
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import RecommendationType, UserRole
from app.core.exceptions import ARASBaseException, ConflictError, ValidationError
from app.core.logging import get_logger
from app.models.candidate import Candidate
from app.models.candidate_score import CandidateScore
from app.models.job import Job
from app.models.report import Report
from app.models.user import User
from app.repositories.exceptions import NotFoundError
from app.repositories.job_repository import JobRepository
from app.repositories.report_repository import ReportRepository
from app.services.storage_service import StorageBackend, get_storage_service

logger = get_logger(__name__)

SUPPORTED_REPORT_TYPES: frozenset[str] = frozenset({"pdf", "csv", "xlsx"})

REPORT_CONTENT_TYPES: dict[str, str] = {
    "pdf": "application/pdf",
    "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

_RECOMMENDATION_ORDER: tuple[str, ...] = (
    RecommendationType.HIGHLY_RECOMMENDED.value,
    RecommendationType.RECOMMENDED.value,
    RecommendationType.CONSIDER.value,
    RecommendationType.REJECTED.value,
)


class ReportPermissionError(ARASBaseException):
    """Raised when a user lacks permission to access a report."""

    def __init__(self, message: str = "Insufficient permissions to access this report.") -> None:
        super().__init__(message=message, status_code=403)


@dataclass(frozen=True)
class _RankedCandidateRow:
    rank: int | None
    candidate_id: str
    full_name: str
    email: str
    final_score: float
    skill_score: float
    experience_score: float
    education_score: float
    semantic_score: float
    ai_score: float
    recommendation: str
    matched_skills: list[str]
    missing_skills: list[str]


@dataclass(frozen=True)
class _ReportSummaryStats:
    total_candidates: int
    average_final_score: float
    highest_final_score: float
    recommendation_counts: dict[str, int]


def _to_float(value: Decimal | float | int | None) -> float:
    if value is None:
        return 0.0
    return float(value)


def _sanitize_pdf_text(text: str) -> str:
    """Convert arbitrary text into WinAnsi-safe escaped PDF literal string content."""
    normalized = " ".join(text.replace("\r", " ").replace("\n", " ").replace("\t", " ").split())
    latin_safe = normalized.encode("latin-1", errors="replace").decode("latin-1")
    return latin_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_pdf_document(pages_lines: Sequence[Sequence[tuple[str, int, int, int, str]]]) -> bytes:
    """Build a valid multi-page PDF 1.4 document using built-in Type1 Helvetica fonts."""
    if not pages_lines:
        pages_lines = [[]]

    # Object numbering:
    # 1 = Catalog, 2 = Pages, 3 = Helvetica (/F1), 4 = Helvetica-Bold (/F2)
    # Then for each page i: Content object = 5 + 2*i, Page object = 6 + 2*i
    num_pages = len(pages_lines)
    page_obj_ids = [6 + (2 * idx) for idx in range(num_pages)]
    kids_ref = " ".join(f"{pid} 0 R" for pid in page_obj_ids)

    objects: dict[int, bytes] = {
        1: b"<< /Type /Catalog /Pages 2 0 R >>",
        2: f"<< /Type /Pages /Kids [{kids_ref}] /Count {num_pages} >>".encode("ascii"),
        3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        4: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    }

    for idx, lines in enumerate(pages_lines):
        content_id = 5 + (2 * idx)
        page_id = 6 + (2 * idx)

        stream_parts: list[bytes] = []
        for font_ref, font_size, x, y, text in lines:
            escaped = _sanitize_pdf_text(text)
            cmd = (
                f"BT\n"
                f"/{font_ref} {font_size} Tf\n"
                f"1 0 0 1 {x} {y} Tm\n"
                f"({escaped}) Tj\n"
                f"ET\n"
            ).encode("latin-1")
            stream_parts.append(cmd)

        stream_bytes = b"".join(stream_parts)
        objects[content_id] = (
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"endstream"
        )
        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")

    total_objects = 4 + (2 * num_pages)
    buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []

    for obj_id in range(1, total_objects + 1):
        offsets.append(len(buf))
        buf.extend(f"{obj_id} 0 obj\n".encode("ascii"))
        buf.extend(objects[obj_id])
        buf.extend(b"\nendobj\n")

    xref_offset = len(buf)
    buf.extend(f"xref\n0 {total_objects + 1}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))

    buf.extend(
        (
            f"trailer\n"
            f"<< /Size {total_objects + 1} /Root 1 0 R >>\n"
            f"startxref\n"
            f"{xref_offset}\n"
            f"%%EOF\n"
        ).encode("ascii")
    )
    return bytes(buf)


class ReportService:
    """Service for creating, generating, listing, and downloading candidate ranking reports."""

    def __init__(
        self,
        report_repository: ReportRepository | None = None,
        job_repository: JobRepository | None = None,
        storage_service: StorageBackend | None = None,
    ) -> None:
        self.report_repository = report_repository or ReportRepository()
        self.job_repository = job_repository or JobRepository()
        self.storage_service = storage_service

    def _get_storage(self) -> StorageBackend:
        return self.storage_service or get_storage_service()

    async def create_report_record(
        self,
        db: AsyncSession,
        recruiter_id: UUID,
        job_id: UUID,
        report_type: str,
    ) -> Report:
        """Validate job existence and report format, then create a PENDING Report record."""
        normalized_type = report_type.strip().lower()
        if normalized_type not in SUPPORTED_REPORT_TYPES:
            raise ValidationError(
                f"Unsupported report type '{report_type}'. Must be one of: pdf, csv, xlsx."
            )

        await self.job_repository.get_by_id_or_raise(db, job_id)

        return await self.report_repository.create(
            db,
            {
                "recruiter_id": recruiter_id,
                "job_id": job_id,
                "report_type": normalized_type,
                "status": "PENDING",
            },
        )

    async def generate_report(self, db: AsyncSession, report_id: UUID) -> Report:
        """Render a report artifact (CSV/XLSX/PDF), store it, and mark the Report COMPLETED."""
        report = await self.report_repository.get_by_id_or_raise(db, report_id)
        try:
            if report.job_id is None:
                raise ValidationError(f"Report '{report_id}' has no associated job_id.")

            job = await self.job_repository.get_by_id_or_raise(db, report.job_id)
            ranked_rows = await self._load_ranked_candidates(db, report.job_id)
            stats = self._compute_summary_stats(ranked_rows)

            normalized_type = report.report_type.strip().lower()
            if normalized_type == "csv":
                payload = self._render_csv(job, stats, ranked_rows)
            elif normalized_type == "xlsx":
                payload = self._render_xlsx(job, stats, ranked_rows)
            elif normalized_type == "pdf":
                payload = self._render_pdf(job, stats, ranked_rows)
            else:
                raise ValidationError(f"Unsupported report type '{report.report_type}'.")

            filename = f"report_{report.id}.{normalized_type}"
            file_url = await self._get_storage().save_file(filename, io.BytesIO(payload))
            now = datetime.now(timezone.utc)

            await self.report_repository.update(
                db,
                report,
                {
                    "status": "COMPLETED",
                    "file_url": file_url,
                    "generated_at": now,
                },
            )
            logger.info(
                "report_generated",
                report_id=str(report.id),
                job_id=str(report.job_id),
                report_type=normalized_type,
                candidate_count=stats.total_candidates,
            )
            return report
        except Exception as exc:
            logger.error(
                "report_generation_failed",
                report_id=str(report_id),
                error=str(exc),
            )
            await self.report_repository.update(db, report, {"status": "FAILED"})
            raise

    async def get_report_for_download(
        self,
        db: AsyncSession,
        report_id: UUID,
        current_user: User,
    ) -> tuple[Report, BinaryIO]:
        """Verify report access and completion, then return the Report and open file stream."""
        report = await self.report_repository.get_by_id_or_raise(db, report_id)

        role = (current_user.role or "").lower()
        is_privileged = role in {UserRole.ADMIN.value, UserRole.HIRING_MANAGER.value}
        if not is_privileged and report.recruiter_id != current_user.id:
            raise ReportPermissionError("You do not have permission to download this report.")

        if report.status != "COMPLETED" or not report.file_url:
            raise ConflictError(
                f"Report '{report_id}' is not ready for download (status={report.status})."
            )

        try:
            file_obj = await self._get_storage().get_file(report.file_url)
        except FileNotFoundError as exc:
            raise NotFoundError("ReportFile", report_id) from exc

        return report, file_obj

    async def list_reports(
        self,
        db: AsyncSession,
        current_user: User,
        job_id: UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[Report]:
        """List reports visible to the current user, optionally filtered by job_id."""
        role = (current_user.role or "").lower()
        if role in {UserRole.ADMIN.value, UserRole.HIRING_MANAGER.value}:
            query = select(Report)
            if job_id is not None:
                query = query.where(Report.job_id == job_id)
            query = query.order_by(Report.created_at.desc()).limit(limit).offset(offset)
            result = await db.execute(query)
            return list(result.scalars().all())

        return await self.report_repository.list_by_recruiter(
            db,
            recruiter_id=current_user.id,
            job_id=job_id,
            limit=limit,
            offset=offset,
        )

    async def _load_ranked_candidates(
        self,
        db: AsyncSession,
        job_id: UUID,
    ) -> list[_RankedCandidateRow]:
        stmt = (
            select(CandidateScore, Candidate.full_name, Candidate.email)
            .join(Candidate, CandidateScore.candidate_id == Candidate.id)
            .where(CandidateScore.job_id == job_id)
            .order_by(
                CandidateScore.rank_position.asc().nulls_last(),
                CandidateScore.final_score.desc().nulls_last(),
                Candidate.full_name.asc(),
            )
        )
        result = await db.execute(stmt)
        ranked: list[_RankedCandidateRow] = []
        for score, full_name, email in result.all():
            ranked.append(
                _RankedCandidateRow(
                    rank=score.rank_position,
                    candidate_id=str(score.candidate_id),
                    full_name=str(full_name or "Unknown"),
                    email=str(email or ""),
                    final_score=round(_to_float(score.final_score), 2),
                    skill_score=round(_to_float(score.skill_score), 2),
                    experience_score=round(_to_float(score.experience_score), 2),
                    education_score=round(_to_float(score.education_score), 2),
                    semantic_score=round(_to_float(score.semantic_score), 2),
                    ai_score=round(_to_float(score.ai_score), 2),
                    recommendation=str(score.recommendation or ""),
                    matched_skills=list(score.matched_skills or []),
                    missing_skills=list(score.missing_skills or []),
                )
            )
        return ranked

    @staticmethod
    def _compute_summary_stats(rows: Sequence[_RankedCandidateRow]) -> _ReportSummaryStats:
        counts: dict[str, int] = {label: 0 for label in _RECOMMENDATION_ORDER}
        if not rows:
            return _ReportSummaryStats(
                total_candidates=0,
                average_final_score=0.0,
                highest_final_score=0.0,
                recommendation_counts=counts,
            )

        total = len(rows)
        scores = [row.final_score for row in rows]
        for row in rows:
            if row.recommendation:
                counts[row.recommendation] = counts.get(row.recommendation, 0) + 1

        return _ReportSummaryStats(
            total_candidates=total,
            average_final_score=round(sum(scores) / total, 2),
            highest_final_score=round(max(scores), 2),
            recommendation_counts=counts,
        )

    def _render_csv(
        self,
        job: Job,
        stats: _ReportSummaryStats,
        rows: Sequence[_RankedCandidateRow],
    ) -> bytes:
        del job, stats  # Tabular CSV keeps a clean header + candidate rows for standard parsers.
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(
            [
                "rank",
                "candidate_id",
                "full_name",
                "email",
                "final_score",
                "skill_score",
                "experience_score",
                "education_score",
                "semantic_score",
                "ai_score",
                "recommendation",
                "matched_skills",
                "missing_skills",
            ]
        )
        for idx, row in enumerate(rows, start=1):
            writer.writerow(
                [
                    row.rank if row.rank is not None else idx,
                    row.candidate_id,
                    row.full_name,
                    row.email,
                    f"{row.final_score:.2f}",
                    f"{row.skill_score:.2f}",
                    f"{row.experience_score:.2f}",
                    f"{row.education_score:.2f}",
                    f"{row.semantic_score:.2f}",
                    f"{row.ai_score:.2f}",
                    row.recommendation,
                    ", ".join(row.matched_skills),
                    ", ".join(row.missing_skills),
                ]
            )
        return buffer.getvalue().encode("utf-8")

    def _render_xlsx(
        self,
        job: Job,
        stats: _ReportSummaryStats,
        rows: Sequence[_RankedCandidateRow],
    ) -> bytes:
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Candidate Rankings"

        bold_font = Font(bold=True)
        title_font = Font(bold=True, size=14)

        ws["A1"] = "ARAS Candidate Ranking Report"
        ws["A1"].font = title_font
        ws["A2"] = "Job Title"
        ws["A2"].font = bold_font
        ws["B2"] = job.title
        ws["A3"] = "Job ID"
        ws["A3"].font = bold_font
        ws["B3"] = str(job.id)
        ws["A4"] = "Generated At (UTC)"
        ws["A4"].font = bold_font
        ws["B4"] = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

        headers = [
            "Rank",
            "Candidate Name",
            "Email",
            "Final Score",
            "Skill Score",
            "Experience Score",
            "Education Score",
            "Semantic Score",
            "AI Score",
            "Recommendation",
            "Matched Skills",
            "Missing Skills",
        ]
        header_row_idx = 6
        for col_idx, header in enumerate(headers, start=1):
            cell = ws.cell(row=header_row_idx, column=col_idx, value=header)
            cell.font = bold_font

        for idx, row in enumerate(rows, start=1):
            ws.append(
                [
                    row.rank if row.rank is not None else idx,
                    row.full_name,
                    row.email,
                    row.final_score,
                    row.skill_score,
                    row.experience_score,
                    row.education_score,
                    row.semantic_score,
                    row.ai_score,
                    row.recommendation,
                    ", ".join(row.matched_skills),
                    ", ".join(row.missing_skills),
                ]
            )

        for col_idx in range(1, len(headers) + 1):
            col_letter = get_column_letter(col_idx)
            max_len = max(
                (len(str(ws.cell(row=r, column=col_idx).value or "")) for r in range(1, ws.max_row + 1)),
                default=10,
            )
            ws.column_dimensions[col_letter].width = min(max(max_len + 2, 12), 45)

        summary_ws = wb.create_sheet(title="Summary")
        summary_ws["A1"] = "Report Summary"
        summary_ws["A1"].font = title_font
        summary_entries = [
            ("Job Title", job.title),
            ("Job ID", str(job.id)),
            ("Job Status", job.status),
            (
                "Experience Required (Years)",
                job.experience_required if job.experience_required is not None else "N/A",
            ),
            ("Education Required", job.education_required or "N/A"),
            ("Total Candidates Ranked", stats.total_candidates),
            ("Average Final Score", stats.average_final_score),
            ("Highest Final Score", stats.highest_final_score),
        ]
        for label, value in summary_entries:
            summary_ws.append([label, value])
            summary_ws.cell(row=summary_ws.max_row, column=1).font = bold_font

        summary_ws.append([])
        summary_ws.append(["Recommendation", "Count"])
        summary_ws.cell(row=summary_ws.max_row, column=1).font = bold_font
        summary_ws.cell(row=summary_ws.max_row, column=2).font = bold_font
        for rec_label, count in stats.recommendation_counts.items():
            summary_ws.append([rec_label, count])

        summary_ws.column_dimensions["A"].width = 30
        summary_ws.column_dimensions["B"].width = 40

        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()

    def _render_pdf(
        self,
        job: Job,
        stats: _ReportSummaryStats,
        rows: Sequence[_RankedCandidateRow],
    ) -> bytes:
        pages: list[list[tuple[str, int, int, int, str]]] = [[]]
        y = 750
        left_margin = 40

        def add_line(text: str, *, font: str = "F1", size: int = 10, step: int = 14) -> None:
            nonlocal y
            if y < 55:
                pages.append([])
                y = 750
            pages[-1].append((font, size, left_margin, y, text))
            y -= step

        def add_wrapped(
            text: str,
            *,
            font: str = "F1",
            size: int = 9,
            step: int = 12,
            width: int = 92,
            subsequent_indent: str = "   ",
        ) -> None:
            wrapped = textwrap.wrap(
                text,
                width=width,
                subsequent_indent=subsequent_indent,
                break_long_words=True,
            ) or [text]
            for segment in wrapped:
                add_line(segment, font=font, size=size, step=step)

        generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        exp_req = f"{job.experience_required} yrs" if job.experience_required is not None else "N/A"
        edu_req = job.education_required or "N/A"

        add_line("ARAS Candidate Ranking Report", font="F2", size=16, step=22)
        add_line("Job Metadata", font="F2", size=12, step=16)
        add_wrapped(f"Job Title: {job.title}", font="F1", size=10, step=14, width=88)
        add_line(f"Job ID: {job.id}", font="F1", size=10, step=14)
        add_line(
            f"Status: {job.status} | Experience Required: {exp_req} | Education: {edu_req}",
            font="F1",
            size=10,
            step=14,
        )
        add_line(f"Generated At: {generated_at}", font="F1", size=10, step=18)

        add_line("Summary Statistics", font="F2", size=12, step=16)
        add_line(
            f"Total Ranked Candidates: {stats.total_candidates} | "
            f"Average Score: {stats.average_final_score:.2f} | "
            f"Highest Score: {stats.highest_final_score:.2f}",
            font="F1",
            size=10,
            step=14,
        )
        rec_parts = [f"{label}: {count}" for label, count in stats.recommendation_counts.items()]
        add_wrapped(f"Recommendations: {', '.join(rec_parts)}", font="F1", size=10, step=14, width=88)
        y -= 6

        add_line("Candidate Rankings", font="F2", size=12, step=16)
        if not rows:
            add_line("No ranked candidates found for this job.", font="F1", size=10, step=14)
        else:
            for idx, row in enumerate(rows, start=1):
                rank_num = row.rank if row.rank is not None else idx
                email_part = f" ({row.email})" if row.email else ""
                rec_part = row.recommendation or "N/A"
                add_wrapped(
                    f"#{rank_num} {row.full_name}{email_part} - Final Score: {row.final_score:.2f} [{rec_part}]",
                    font="F2",
                    size=10,
                    step=13,
                    width=88,
                )
                add_line(
                    f"   Scores -> Skill: {row.skill_score:.2f} | Exp: {row.experience_score:.2f} | "
                    f"Edu: {row.education_score:.2f} | Semantic: {row.semantic_score:.2f} | AI: {row.ai_score:.2f}",
                    font="F1",
                    size=9,
                    step=12,
                )
                matched = ", ".join(row.matched_skills) if row.matched_skills else "None"
                missing = ", ".join(row.missing_skills) if row.missing_skills else "None"
                add_wrapped(f"   Matched Skills: {matched}", font="F1", size=9, step=12, width=92)
                add_wrapped(f"   Missing Skills: {missing}", font="F1", size=9, step=12, width=92)
                y -= 6

        return _build_pdf_document(pages)
