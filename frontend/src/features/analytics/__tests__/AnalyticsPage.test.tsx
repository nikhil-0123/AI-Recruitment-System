import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { AnalyticsPage } from "@/features/analytics/pages/AnalyticsPage";
import * as arasApi from "@/shared/api/arasApi";

vi.mock("@/shared/api/arasApi", () => ({
  getAnalyticsDashboard: vi.fn(),
  getAnalyticsFunnel: vi.fn(),
  getAnalyticsSkills: vi.fn(),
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
              { width: 500, height: 260 }
            )
          : children}
      </div>
    ),
  };
});

const mockedGetDashboard = vi.mocked(arasApi.getAnalyticsDashboard);
const mockedGetFunnel = vi.mocked(arasApi.getAnalyticsFunnel);
const mockedGetSkills = vi.mocked(arasApi.getAnalyticsSkills);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AnalyticsPage />
    </QueryClientProvider>
  );
}

describe("AnalyticsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders KPI cards and all four analytics charts", async () => {
    mockedGetDashboard.mockResolvedValue({
      total_jobs: 20,
      active_jobs: 12,
      total_candidates: 85,
      total_resumes: 90,
      parsed_resumes: 80,
      average_final_score: 74.5,
      recommendation_distribution: {
        "Highly Recommended": 15,
        Recommended: 30,
        Consider: 25,
        Rejected: 15,
      },
    });
    mockedGetFunnel.mockResolvedValue({
      uploaded_resumes: 90,
      parsed_resumes: 80,
      ranked_candidates: 60,
      shortlisted_candidates: 25,
    });
    mockedGetSkills.mockResolvedValue({
      top_candidate_skills: [
        { skill_name: "Python", count: 40 },
        { skill_name: "React", count: 32 },
      ],
      top_job_skills: [
        { skill_name: "TypeScript", count: 14 },
        { skill_name: "SQL", count: 10 },
      ],
    });

    renderPage();

    expect(await screen.findByText("Total Jobs")).toBeInTheDocument();
    expect(screen.getAllByText("20").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("74.5%")).toBeInTheDocument();

    expect(screen.getByText("Recruitment Funnel")).toBeInTheDocument();
    expect(screen.getByText("Recommendation Distribution")).toBeInTheDocument();
    expect(screen.getByText("Top Candidate Skills")).toBeInTheDocument();
    expect(screen.getByText("Top Job Required Skills")).toBeInTheDocument();

    expect(screen.getAllByTestId("responsive-container")).toHaveLength(4);
  });

  it("renders empty states when metrics and skill lists are empty", async () => {
    mockedGetDashboard.mockResolvedValue({
      total_jobs: 0,
      active_jobs: 0,
      total_candidates: 0,
      total_resumes: 0,
      parsed_resumes: 0,
      average_final_score: 0,
      recommendation_distribution: {
        "Highly Recommended": 0,
        Recommended: 0,
        Consider: 0,
        Rejected: 0,
      },
    });
    mockedGetFunnel.mockResolvedValue({
      uploaded_resumes: 0,
      parsed_resumes: 0,
      ranked_candidates: 0,
      shortlisted_candidates: 0,
    });
    mockedGetSkills.mockResolvedValue({
      top_candidate_skills: [],
      top_job_skills: [],
    });

    renderPage();

    expect(await screen.findByText("No funnel activity yet")).toBeInTheDocument();
    expect(screen.getByText("No recommendations yet")).toBeInTheDocument();
    expect(screen.getByText("No candidate skills found")).toBeInTheDocument();
    expect(screen.getByText("No job skills found")).toBeInTheDocument();
  });

  it("shows error state and retries failed queries", async () => {
    const user = userEvent.setup();
    mockedGetDashboard.mockResolvedValue({
      total_jobs: 4,
      active_jobs: 2,
      total_candidates: 10,
      total_resumes: 10,
      parsed_resumes: 9,
      average_final_score: 65,
      recommendation_distribution: { Recommended: 4 },
    });
    mockedGetFunnel.mockRejectedValueOnce(new Error("Funnel endpoint unavailable"));
    mockedGetSkills.mockResolvedValue({
      top_candidate_skills: [],
      top_job_skills: [],
    });

    renderPage();

    expect(await screen.findByText("Unable to load funnel data")).toBeInTheDocument();
    expect(screen.getByText("Funnel endpoint unavailable")).toBeInTheDocument();

    mockedGetFunnel.mockResolvedValueOnce({
      uploaded_resumes: 10,
      parsed_resumes: 9,
      ranked_candidates: 7,
      shortlisted_candidates: 3,
    });

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(screen.queryByText("Unable to load funnel data")).not.toBeInTheDocument();
    });
  });
});
