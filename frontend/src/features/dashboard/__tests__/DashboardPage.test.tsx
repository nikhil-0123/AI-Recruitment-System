import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import * as arasApi from "@/shared/api/arasApi";
import { useAuth } from "@/features/auth";

vi.mock("@/shared/api/arasApi", () => ({
  getAnalyticsDashboard: vi.fn(),
  listJobs: vi.fn(),
  listCandidates: vi.fn(),
  listResumes: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container">
        {React.isValidElement(children)
          ? React.cloneElement(
              children as React.ReactElement<{ width?: number; height?: number }>,
              { width: 500, height: 220 }
            )
          : children}
      </div>
    ),
  };
});

const mockedUseAuth = vi.mocked(useAuth);
const mockedGetAnalyticsDashboard = vi.mocked(arasApi.getAnalyticsDashboard);
const mockedListJobs = vi.mocked(arasApi.listJobs);
const mockedListCandidates = vi.mocked(arasApi.listCandidates);
const mockedListResumes = vi.mocked(arasApi.listResumes);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("DashboardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseAuth.mockReturnValue({
      user: {
        id: "user-1",
        name: "Alex Morgan",
        email: "alex@example.com",
        role: "recruiter",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });

    mockedGetAnalyticsDashboard.mockResolvedValue({
      total_jobs: 14,
      active_jobs: 8,
      total_candidates: 42,
      total_resumes: 50,
      parsed_resumes: 45,
      average_final_score: 78.4,
      recommendation_distribution: {
        "Highly Recommended": 10,
        Recommended: 18,
        Consider: 9,
        Rejected: 5,
      },
    });

    mockedListJobs.mockResolvedValue([
      {
        id: "job-1",
        recruiter_id: "user-1",
        title: "Senior Backend Engineer",
        description: "Build APIs",
        experience_required: 5,
        education_required: "BS",
        status: "active",
        created_at: "2026-01-10T10:00:00Z",
        updated_at: "2026-01-10T10:00:00Z",
      },
    ]);

    mockedListCandidates.mockResolvedValue([
      {
        id: "cand-1",
        full_name: "Jordan Lee",
        email: "jordan@example.com",
        phone: null,
        linkedin_url: null,
        experience_years: 6,
        education: "MS",
        created_at: "2026-01-11T10:00:00Z",
        updated_at: "2026-01-11T10:00:00Z",
      },
    ]);

    mockedListResumes.mockResolvedValue([
      {
        id: "res-1",
        candidate_id: "cand-1",
        file_name: "jordan_lee_cv.pdf",
        file_url: null,
        file_type: "pdf",
        file_size: 12040,
        parsing_status: "COMPLETED",
        uploaded_at: "2026-01-12T10:00:00Z",
        created_at: "2026-01-12T10:00:00Z",
        updated_at: "2026-01-12T10:00:00Z",
      },
    ]);
  });

  it("renders KPI StatsCards, chart, and recent activity for recruiter", async () => {
    renderPage();

    expect(await screen.findByText("Welcome, Alex")).toBeInTheDocument();
    expect(await screen.findByText("Total Jobs")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("Active Jobs")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("Total Candidates")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("Parsed Resumes")).toBeInTheDocument();
    expect(screen.getByText("45")).toBeInTheDocument();
    expect(screen.getByText("Avg Match Score")).toBeInTheDocument();
    expect(screen.getByText("78.4%")).toBeInTheDocument();

    expect(screen.getByText("Recommendation distribution")).toBeInTheDocument();
    expect(screen.getByTestId("responsive-container")).toBeInTheDocument();

    expect(await screen.findByText("Senior Backend Engineer")).toBeInTheDocument();
    expect(await screen.findByText("Jordan Lee")).toBeInTheDocument();
    expect(await screen.findByText("jordan_lee_cv.pdf")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: /create job/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /upload resume/i })).toBeInTheDocument();
  });

  it("hides Create job and Upload resume links for hiring_manager", async () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: "user-2",
        name: "Sam Taylor",
        email: "sam@example.com",
        role: "hiring_manager",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });
    mockedListJobs.mockResolvedValue([]);
    mockedListCandidates.mockResolvedValue([]);
    mockedListResumes.mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText("Welcome, Sam")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create job/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create a job/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /upload resume/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /upload a resume/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /all resumes/i })).not.toBeInTheDocument();
  });

  it("shows error with retry when analytics fetch fails", async () => {
    const user = userEvent.setup();
    mockedGetAnalyticsDashboard.mockRejectedValueOnce(new Error("Analytics service down"));

    renderPage();

    expect(await screen.findByText("Analytics service down")).toBeInTheDocument();

    mockedGetAnalyticsDashboard.mockResolvedValueOnce({
      total_jobs: 5,
      active_jobs: 3,
      total_candidates: 10,
      total_resumes: 12,
      parsed_resumes: 11,
      average_final_score: 82.0,
      recommendation_distribution: {},
    });

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByText("82.0%")).toBeInTheDocument();
    });
  });
});
