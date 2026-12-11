import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import type { Job } from "@/shared/types";
import { JobsPage } from "../pages/JobsPage";

vi.mock("@/shared/api/arasApi", () => ({
  listJobs: vi.fn(),
  createJob: vi.fn(),
  updateJob: vi.fn(),
  deleteJob: vi.fn(),
  analyzeJob: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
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

const SAMPLE_JOBS: Job[] = [
  {
    id: "job-1",
    recruiter_id: "user-1",
    title: "Senior Backend Engineer",
    description: "Build FastAPI and PostgreSQL microservices.",
    experience_required: 5,
    education_required: "Bachelor Degree",
    status: "published",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
  {
    id: "job-2",
    recruiter_id: "user-1",
    title: "Frontend Architect",
    description: "Design React and TypeScript applications.",
    experience_required: 4,
    education_required: null,
    status: "draft",
    created_at: "2026-12-02T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
  },
];

function renderJobsPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <JobsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("JobsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(arasApi.listJobs).mockResolvedValue(SAMPLE_JOBS);
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: "user-1",
        name: "Rita Recruiter",
        email: "rita@example.com",
        role: "recruiter",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });
  });

  it("renders jobs and filters by search and status", async () => {
    const user = userEvent.setup();
    renderJobsPage();

    expect(await screen.findByText("Senior Backend Engineer")).toBeInTheDocument();
    expect(screen.getByText("Frontend Architect")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Search title or description"), "FastAPI");
    expect(screen.getByText("Senior Backend Engineer")).toBeInTheDocument();
    expect(screen.queryByText("Frontend Architect")).not.toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText("Search title or description"));
    await user.selectOptions(screen.getByLabelText("Filter by status"), "draft");
    expect(screen.queryByText("Senior Backend Engineer")).not.toBeInTheDocument();
    expect(screen.getByText("Frontend Architect")).toBeInTheDocument();
  });

  it("shows create/edit/delete/analyze actions and /jobs/create link for recruiter", async () => {
    renderJobsPage();

    expect(await screen.findByText("Senior Backend Engineer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create job/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /new job page/i })).toHaveAttribute(
      "href",
      "/jobs/create"
    );
    expect(
      screen.getByRole("button", { name: "Analyze Senior Backend Engineer" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit Senior Backend Engineer" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete Senior Backend Engineer" })
    ).toBeInTheDocument();
  });

  it("hides create, edit, delete, and analyze actions for hiring_manager", async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: "hm-1",
        name: "Harry Manager",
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

    renderJobsPage();

    expect(await screen.findByText("Senior Backend Engineer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /create job/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /new job page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /analyze/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });

  it("creates a job via modal", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.createJob).mockResolvedValue({
      job_id: "job-3",
      status: "created",
    });

    renderJobsPage();
    await screen.findByText("Senior Backend Engineer");

    await user.click(screen.getByRole("button", { name: /create job/i }));
    const dialog = screen.getByRole("dialog");

    await user.type(within(dialog).getByLabelText(/job title/i), "ML Engineer");
    await user.type(
      within(dialog).getByLabelText(/description/i),
      "Build NLP extraction pipelines."
    );
    await user.type(within(dialog).getByLabelText(/experience required/i), "3");
    await user.click(within(dialog).getByRole("button", { name: /^create job$/i }));

    await waitFor(() => {
      expect(arasApi.createJob).toHaveBeenCalledWith({
        title: "ML Engineer",
        description: "Build NLP extraction pipelines.",
        experience_required: 3,
        education_required: null,
        status: "draft",
        recruiter_id: "user-1",
      });
    });
    expect(mockToast.success).toHaveBeenCalledWith("Job created.");
  });

  it("edits and deletes a job with confirmation modal", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.updateJob).mockResolvedValue({
      ...SAMPLE_JOBS[0],
      title: "Staff Backend Engineer",
    });
    vi.mocked(arasApi.deleteJob).mockResolvedValue({
      job_id: "job-1",
      status: "deleted",
    });

    renderJobsPage();
    await screen.findByText("Senior Backend Engineer");

    await user.click(screen.getByRole("button", { name: "Edit Senior Backend Engineer" }));
    const editDialog = screen.getByRole("dialog");
    const titleInput = within(editDialog).getByLabelText(/job title/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Staff Backend Engineer");
    await user.click(within(editDialog).getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(arasApi.updateJob).toHaveBeenCalledWith(
        "job-1",
        expect.objectContaining({ title: "Staff Backend Engineer" })
      );
    });

    await user.click(screen.getByRole("button", { name: "Delete Senior Backend Engineer" }));
    const deleteDialog = screen.getByRole("dialog");
    await user.click(within(deleteDialog).getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(arasApi.deleteJob).toHaveBeenCalledWith("job-1");
    });
    expect(mockToast.success).toHaveBeenCalled();
  });

  it("analyzes a job description and displays detected skills", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.analyzeJob).mockResolvedValue({
      job_id: "job-1",
      skills: ["Python", "FastAPI", "PostgreSQL"],
      skill_count: 3,
    });

    renderJobsPage();
    await screen.findByText("Senior Backend Engineer");

    await user.click(
      screen.getByRole("button", { name: "Analyze Senior Backend Engineer" })
    );

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("3 skills")).toBeInTheDocument();
    expect(within(dialog).getByText("Python")).toBeInTheDocument();
    expect(within(dialog).getByText("FastAPI")).toBeInTheDocument();
    expect(within(dialog).getByText("PostgreSQL")).toBeInTheDocument();
  });
});
