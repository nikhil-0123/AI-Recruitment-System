import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as arasApi from "@/shared/api/arasApi";
import type { Candidate, Resume } from "@/shared/types";
import { ResumesPage } from "../pages/ResumesPage";

vi.mock("@/shared/api/arasApi", () => ({
  listCandidates: vi.fn(),
  createCandidate: vi.fn(),
  listResumes: vi.fn(),
  uploadResume: vi.fn(),
  uploadBulkResumes: vi.fn(),
  deleteResume: vi.fn(),
  getJobStatus: vi.fn(),
}));

const { mockToast } = vi.hoisted(() => ({
  mockToast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock("react-hot-toast", () => ({
  default: mockToast,
}));

const SAMPLE_CANDIDATES: Candidate[] = [
  {
    id: "cand-1",
    full_name: "Alice Johnson",
    email: "alice@example.com",
    phone: null,
    linkedin_url: null,
    experience_years: 5,
    education: "B.S. CS",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
];

const SAMPLE_RESUMES: Resume[] = [
  {
    id: "res-1",
    candidate_id: "cand-1",
    file_name: "alice_resume.pdf",
    file_url: "/uploads/alice_resume.pdf",
    file_type: "application/pdf",
    file_size: 204800,
    parsing_status: "COMPLETED",
    uploaded_at: "2026-12-02T12:00:00Z",
    created_at: "2026-12-02T12:00:00Z",
    updated_at: "2026-12-02T12:00:00Z",
  },
];

function renderResumesPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ResumesPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("ResumesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(arasApi.listCandidates).mockResolvedValue(SAMPLE_CANDIDATES);
    vi.mocked(arasApi.listResumes).mockResolvedValue(SAMPLE_RESUMES);
  });

  it("renders existing resumes and uploads a single valid PDF resume", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.uploadResume).mockResolvedValue({
      resume_id: "res-2",
      status: "uploaded",
    });

    renderResumesPage();

    expect(await screen.findByText("alice_resume.pdf")).toBeInTheDocument();
    expect(screen.getByText("Alice Johnson")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Candidate"), "cand-1");

    const pdfFile = new File(["%PDF-1.4"], "bob_cv.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Resume file"), pdfFile);

    expect(screen.getByText("bob_cv.pdf")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /upload resume/i }));

    await waitFor(() => {
      expect(arasApi.uploadResume).toHaveBeenCalledWith("cand-1", pdfFile);
    });
    expect(mockToast.success).toHaveBeenCalledWith(
      "Resume uploaded and queued for parsing."
    );
  });

  it("supports drag-and-drop and rejects unsupported or oversized single files", async () => {
    renderResumesPage();
    await screen.findByText("alice_resume.pdf");

    const dropzone = screen.getByTestId("single-dropzone");

    const badFile = new File(["plain text"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(dropzone, { dataTransfer: { files: [badFile] } });
    expect(screen.getByText("Choose a PDF or DOCX file.")).toBeInTheDocument();

    const oversized = new File(["x"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(oversized, "size", { value: 11 * 1024 * 1024 });
    fireEvent.drop(dropzone, { dataTransfer: { files: [oversized] } });
    expect(screen.getByText("The file must be 10 MB or smaller.")).toBeInTheDocument();

    const validDocx = new File(["docx"], "valid.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    fireEvent.drop(dropzone, { dataTransfer: { files: [validDocx] } });
    expect(screen.getByText("valid.docx")).toBeInTheDocument();
  });

  it("supports bulk upload, polls parent_job_id until COMPLETED, and shows queued vs skipped", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.uploadBulkResumes).mockResolvedValue({
      parent_job_id: "parent-job-1",
      queued_count: 2,
      skipped: [{ file_name: "invalid.txt", error: "Unsupported file type: text/plain" }],
      resume_ids: ["r1", "r2"],
    });
    vi.mocked(arasApi.getJobStatus)
      .mockResolvedValueOnce({
        job_id: "parent-job-1",
        job_type: "bulk_upload",
        status: "STARTED",
        entity_type: "resume",
        entity_id: null,
        attempts: 1,
        max_attempts: 3,
        payload: null,
        result: null,
        error_message: null,
        created_at: null,
        started_at: null,
        completed_at: null,
      })
      .mockResolvedValueOnce({
        job_id: "parent-job-1",
        job_type: "bulk_upload",
        status: "COMPLETED",
        entity_type: "resume",
        entity_id: null,
        attempts: 1,
        max_attempts: 3,
        payload: null,
        result: null,
        error_message: null,
        created_at: null,
        started_at: null,
        completed_at: null,
      });

    renderResumesPage();
    await screen.findByText("alice_resume.pdf");

    await user.click(screen.getByRole("tab", { name: /bulk upload/i }));

    const file1 = new File(["pdf1"], "resume1.pdf", { type: "application/pdf" });
    const file2 = new File(["pdf2"], "resume2.pdf", { type: "application/pdf" });
    const bulkInput = screen.getByLabelText("Bulk resume files");

    fireEvent.change(bulkInput, { target: { files: [file1, file2] } });
    expect(screen.getByText("2 / 100 file(s) selected")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /upload bulk resumes/i }));

    await waitFor(() => {
      expect(arasApi.uploadBulkResumes).toHaveBeenCalledWith([file1, file2], undefined);
    });

    const resultsRegion = await screen.findByLabelText("Bulk upload results");
    expect(within(resultsRegion).getByText("2 queued")).toBeInTheDocument();
    expect(within(resultsRegion).getByText("1 skipped")).toBeInTheDocument();
    expect(within(resultsRegion).getByText("invalid.txt")).toBeInTheDocument();
    expect(
      within(resultsRegion).getByText("Unsupported file type: text/plain")
    ).toBeInTheDocument();

    await waitFor(
      () => {
        expect(within(resultsRegion).getByText("COMPLETED")).toBeInTheDocument();
      },
      { timeout: 4000 }
    );
    expect(mockToast.success).toHaveBeenCalledWith(
      "Bulk resume upload processing completed."
    );
  });

  it("handles PARTIAL bulk status polling and stops polling", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.uploadBulkResumes).mockResolvedValue({
      parent_job_id: "parent-job-2",
      queued_count: 1,
      skipped: [{ file_name: "bad.exe", error: "Unsupported file type" }],
      resume_ids: ["r3"],
    });
    vi.mocked(arasApi.getJobStatus).mockResolvedValue({
      job_id: "parent-job-2",
      job_type: "bulk_upload",
      status: "PARTIAL",
      entity_type: "resume",
      entity_id: null,
      attempts: 1,
      max_attempts: 3,
      payload: null,
      result: null,
      error_message: null,
      created_at: null,
      started_at: null,
      completed_at: null,
    });

    renderResumesPage();
    await screen.findByText("alice_resume.pdf");

    await user.click(screen.getByRole("tab", { name: /bulk upload/i }));
    const file1 = new File(["pdf1"], "resume1.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Bulk resume files"), {
      target: { files: [file1] },
    });
    await user.click(screen.getByRole("button", { name: /upload bulk resumes/i }));

    const resultsRegion = await screen.findByLabelText("Bulk upload results");
    await waitFor(() => {
      expect(within(resultsRegion).getByText("PARTIAL")).toBeInTheDocument();
    });
    expect(mockToast).toHaveBeenCalledWith(
      "Bulk resume upload finished with partial results."
    );
  });

  it("rejects more than 100 files in bulk upload", async () => {
    const user = userEvent.setup();
    renderResumesPage();
    await screen.findByText("alice_resume.pdf");

    await user.click(screen.getByRole("tab", { name: /bulk upload/i }));

    const tooManyFiles = Array.from({ length: 101 }, (_, idx) =>
      new File(["pdf"], `cv-${idx}.pdf`, { type: "application/pdf" })
    );
    fireEvent.change(screen.getByLabelText("Bulk resume files"), {
      target: { files: tooManyFiles },
    });

    expect(
      screen.getByText("Maximum 100 files allowed per bulk upload.")
    ).toBeInTheDocument();
    expect(arasApi.uploadBulkResumes).not.toHaveBeenCalled();
  });

  it("deletes a resume after confirmation and triggers toast notification", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.deleteResume).mockResolvedValue({
      resume_id: "res-1",
      status: "deleted",
    });

    renderResumesPage();
    await screen.findByText("alice_resume.pdf");

    await user.click(screen.getByRole("button", { name: "Delete alice_resume.pdf" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/alice_resume\.pdf/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(arasApi.deleteResume).toHaveBeenCalledWith("res-1");
    });
    expect(mockToast.success).toHaveBeenCalledWith('Deleted "alice_resume.pdf".');
  });
});
