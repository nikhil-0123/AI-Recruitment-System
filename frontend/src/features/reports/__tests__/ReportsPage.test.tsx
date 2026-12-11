import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import toast from "react-hot-toast";

import { ReportsPage } from "@/features/reports/pages/ReportsPage";
import * as arasApi from "@/shared/api/arasApi";
import { useAuth } from "@/features/auth";

vi.mock("@/shared/api/arasApi", () => ({
  listJobs: vi.fn(),
  listReports: vi.fn(),
  generateReport: vi.fn(),
  getJobStatus: vi.fn(),
  downloadReportBlob: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedListJobs = vi.mocked(arasApi.listJobs);
const mockedListReports = vi.mocked(arasApi.listReports);
const mockedGenerateReport = vi.mocked(arasApi.generateReport);
const mockedGetJobStatus = vi.mocked(arasApi.getJobStatus);
const mockedDownloadReportBlob = vi.mocked(arasApi.downloadReportBlob);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ReportsPage />
    </QueryClientProvider>
  );
}

describe("ReportsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseAuth.mockReturnValue({
      user: {
        id: "user-1",
        name: "Recruiter One",
        email: "recruiter@example.com",
        role: "recruiter",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });

    mockedListJobs.mockResolvedValue([
      {
        id: "job-1",
        recruiter_id: "user-1",
        title: "Frontend Architect",
        description: "Lead frontend",
        experience_required: 6,
        education_required: "BS",
        status: "active",
        created_at: "2026-02-01T10:00:00Z",
        updated_at: "2026-02-01T10:00:00Z",
      },
    ]);

    mockedListReports.mockResolvedValue([
      {
        id: "rep-1",
        recruiter_id: "user-1",
        job_id: "job-1",
        report_type: "pdf",
        status: "completed",
        file_url: "/reports/rep-1.pdf",
        generated_at: "2026-02-02T12:00:00Z",
        created_at: "2026-02-02T11:59:00Z",
        updated_at: "2026-02-02T12:00:00Z",
      },
    ]);
  });

  it("renders report generator and existing reports table for recruiter", async () => {
    renderPage();

    expect(await screen.findByText("Frontend Architect")).toBeInTheDocument();
    expect(screen.getByLabelText("Job Opening")).toBeInTheDocument();
    expect(screen.getByLabelText("Format")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /generate report/i })).toBeInTheDocument();
    expect(screen.getByText("pdf")).toBeInTheDocument();
    expect(screen.getByText("completed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /download/i })).toBeEnabled();
  });

  it("hides report generator for hiring_manager while allowing downloads", async () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: "user-2",
        name: "HM User",
        email: "hm@example.com",
        role: "hiring_manager",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });

    renderPage();

    expect(await screen.findByText("Frontend Architect")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /generate report/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /download/i })).toBeEnabled();
  });

  it("generates a report, polls async job status until COMPLETED, toasts, and refreshes list", async () => {
    const user = userEvent.setup();
    mockedGenerateReport.mockResolvedValue({
      report_id: "rep-2",
      job_id: "job-1",
      async_job_id: "async-99",
      report_type: "csv",
      status: "QUEUED",
    });
    mockedGetJobStatus.mockResolvedValue({
      job_id: "async-99",
      job_type: "report_generate",
      status: "COMPLETED",
      entity_type: "report",
      entity_id: "rep-2",
      attempts: 1,
      max_attempts: 3,
      payload: null,
      result: { report_id: "rep-2" },
      error_message: null,
      created_at: "2026-02-02T12:00:00Z",
      started_at: "2026-02-02T12:00:01Z",
      completed_at: "2026-02-02T12:00:02Z",
    });

    renderPage();

    await screen.findByRole("option", { name: /Frontend Architect/ });
    const jobSelect = screen.getByLabelText("Job Opening");
    await user.selectOptions(jobSelect, "job-1");
    await user.selectOptions(screen.getByLabelText("Format"), "csv");
    await user.click(screen.getByRole("button", { name: /generate report/i }));

    await waitFor(() => {
      expect(mockedGenerateReport).toHaveBeenCalledWith("job-1", "csv");
      expect(mockedGetJobStatus).toHaveBeenCalledWith("async-99");
      expect(toast.success).toHaveBeenCalledWith("Report generated successfully.");
    });

    expect(mockedListReports.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("toasts error when polled async job returns FAILED", async () => {
    const user = userEvent.setup();
    mockedGenerateReport.mockResolvedValue({
      report_id: "rep-3",
      job_id: "job-1",
      async_job_id: "async-fail",
      report_type: "xlsx",
      status: "QUEUED",
    });
    mockedGetJobStatus.mockResolvedValue({
      job_id: "async-fail",
      job_type: "report_generate",
      status: "FAILED",
      entity_type: "report",
      entity_id: "rep-3",
      attempts: 1,
      max_attempts: 3,
      payload: null,
      result: null,
      error_message: "Export worker failed",
      created_at: "2026-02-02T12:00:00Z",
      started_at: null,
      completed_at: null,
    });

    renderPage();

    await screen.findByRole("option", { name: /Frontend Architect/ });
    await user.selectOptions(screen.getByLabelText("Job Opening"), "job-1");
    await user.click(screen.getByRole("button", { name: /generate report/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Export worker failed");
    });
  });

  it("downloads report blob and triggers object URL anchor click", async () => {
    const user = userEvent.setup();
    const blob = new Blob(["csv-data"], { type: "text/csv" });
    mockedDownloadReportBlob.mockResolvedValue(blob);

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-url");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    renderPage();

    const downloadBtn = await screen.findByRole("button", { name: /download/i });
    await user.click(downloadBtn);

    await waitFor(() => {
      expect(mockedDownloadReportBlob).toHaveBeenCalledWith("rep-1");
      expect(createObjectUrlSpy).toHaveBeenCalledWith(blob);
      expect(anchorClickSpy).toHaveBeenCalled();
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:mock-url");
    });

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });
});
