import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import type { Candidate, CandidateDetail, Job, RankingEntry, ScoreBreakdown } from "@/shared/types";
import { RankingsPage } from "../pages/RankingsPage";

vi.mock("@/shared/api/arasApi", () => ({
  listJobs: vi.fn(),
  listCandidates: vi.fn(),
  getRankings: vi.fn(),
  generateRanking: vi.fn(),
  getJobStatus: vi.fn(),
  getScoreBreakdown: vi.fn(),
  getCandidateDetail: vi.fn(),
  getSkillGap: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

const mockedListJobs = vi.mocked(arasApi.listJobs);
const mockedListCandidates = vi.mocked(arasApi.listCandidates);
const mockedGetRankings = vi.mocked(arasApi.getRankings);
const mockedGenerateRanking = vi.mocked(arasApi.generateRanking);
const mockedGetJobStatus = vi.mocked(arasApi.getJobStatus);
const mockedGetScoreBreakdown = vi.mocked(arasApi.getScoreBreakdown);
const mockedGetCandidateDetail = vi.mocked(arasApi.getCandidateDetail);
const mockedUseAuth = vi.mocked(useAuth);

const JOBS: Job[] = [
  {
    id: "job-1",
    recruiter_id: "user-1",
    title: "Staff Frontend Engineer",
    description: "React & TypeScript",
    experience_required: 6,
    education_required: "B.S.",
    status: "published",
    created_at: "2026-06-01T08:00:00Z",
    updated_at: "2026-06-01T08:00:00Z",
  },
];

const CANDIDATES: Candidate[] = [
  {
    id: "cand-1",
    full_name: "Alice Johnson",
    email: "alice@example.com",
    phone: null,
    linkedin_url: null,
    experience_years: 7,
    education: "M.S. CS",
    created_at: "2026-06-01T08:00:00Z",
    updated_at: "2026-06-01T08:00:00Z",
  },
  {
    id: "cand-2",
    full_name: "Bob Martinez",
    email: "bob@example.com",
    phone: null,
    linkedin_url: null,
    experience_years: 2,
    education: "B.S. CS",
    created_at: "2026-06-01T08:00:00Z",
    updated_at: "2026-06-01T08:00:00Z",
  },
];

const RANKINGS: RankingEntry[] = [
  {
    rank: 1,
    candidate_id: "cand-1",
    final_score: 91.5,
    recommendation: "Highly Recommended",
  },
  {
    rank: 2,
    candidate_id: "cand-2",
    final_score: 48.0,
    recommendation: "Consider",
  },
];

const BREAKDOWN: ScoreBreakdown = {
  candidate_id: "cand-1",
  job_id: "job-1",
  skill_score: 94,
  experience_score: 90,
  education_score: 88,
  semantic_score: 89,
  ai_score: 92,
  final_score: 91.5,
  rank_position: 1,
  recommendation: "Highly Recommended",
};

const CANDIDATE_DETAIL: CandidateDetail = {
  ...CANDIDATES[0],
  skills: ["React", "TypeScript"],
  resumes: [],
  scores: [
    {
      id: "score-1",
      job_id: "job-1",
      job_title: "Staff Frontend Engineer",
      skill_score: 94,
      experience_score: 90,
      education_score: 88,
      semantic_score: 89,
      ai_score: 92,
      final_score: 91.5,
      rank_position: 1,
      matched_skills: ["React", "TypeScript"],
      missing_skills: ["GraphQL"],
      recommendation: "Highly Recommended",
      created_at: "2026-06-02T10:00:00Z",
    },
  ],
};

function mockAuthRole(role: "admin" | "recruiter" | "hiring_manager") {
  mockedUseAuth.mockReturnValue({
    user: {
      id: "user-1",
      email: `${role}@aras.ai`,
      name: "Test User",
      role,
      is_active: true,
    },
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  });
}

function renderRankings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/rankings"]}>
        <Routes>
          <Route path="/rankings" element={<RankingsPage />} />
          <Route path="/candidates/:id" element={<div>Candidate Profile View</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("RankingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthRole("recruiter");
    mockedListJobs.mockResolvedValue(JOBS);
    mockedListCandidates.mockResolvedValue(CANDIDATES);
    mockedGetRankings.mockResolvedValue(RANKINGS);
    mockedGetScoreBreakdown.mockResolvedValue(BREAKDOWN);
    mockedGetCandidateDetail.mockResolvedValue(CANDIDATE_DETAIL);
    mockedGenerateRanking.mockResolvedValue({
      success: true,
      message: "Job accepted",
      data: { job_id: "async-rank-1", status: "QUEUED", job_type: "ranking_generate" },
    });
    mockedGetJobStatus.mockResolvedValue({
      job_id: "async-rank-1",
      job_type: "ranking_generate",
      status: "COMPLETED",
      entity_type: "job",
      entity_id: "job-1",
      attempts: 1,
      max_attempts: 3,
      payload: null,
      result: null,
      error_message: null,
      created_at: null,
      started_at: null,
      completed_at: null,
    });
  });

  it("renders ranked candidates, recommendation badges, and expandable XAI breakdown", async () => {
    const user = userEvent.setup();
    renderRankings();

    await screen.findByRole("option", { name: /Staff Frontend Engineer/i });
    await user.selectOptions(screen.getByLabelText("Job opening"), "job-1");

    expect(await screen.findByRole("link", { name: "Alice Johnson" })).toHaveAttribute(
      "href",
      "/candidates/cand-1"
    );
    expect(screen.getByText("Highly Recommended")).toBeInTheDocument();
    expect(screen.getByText("Consider")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Show score breakdown for Alice Johnson" })
    );

    expect(await screen.findByText("94.0/100")).toBeInTheDocument();
    expect(screen.getByText("90.0/100")).toBeInTheDocument();
    expect(await screen.findByText("React")).toBeInTheDocument();
    expect(screen.getByText("GraphQL")).toBeInTheDocument();
  });

  it("triggers ranking generation and polls job status for recruiter", async () => {
    const user = userEvent.setup();
    renderRankings();

    await screen.findByRole("option", { name: /Staff Frontend Engineer/i });
    await user.selectOptions(screen.getByLabelText("Job opening"), "job-1");

    await user.click(screen.getByRole("button", { name: /generate ranking/i }));

    await waitFor(() => {
      expect(mockedGenerateRanking).toHaveBeenCalledWith("job-1");
    });

    await waitFor(() => {
      expect(mockedGetJobStatus).toHaveBeenCalledWith("async-rank-1");
    });
  });

  it("hides generate ranking button for hiring_manager", async () => {
    mockAuthRole("hiring_manager");
    renderRankings();

    await screen.findByRole("option", { name: /Staff Frontend Engineer/i });
    expect(screen.queryByRole("button", { name: /generate ranking/i })).not.toBeInTheDocument();
  });
});
