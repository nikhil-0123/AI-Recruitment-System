import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import type {
  AISummaryResponse,
  CandidateDetail,
  InterviewQuestionResponse,
  Job,
  ScoreBreakdown,
  SkillGapResponse,
} from "@/shared/types";
import { CandidateDetailPage } from "../pages/CandidateDetailPage";

vi.mock("@/shared/api/arasApi", () => ({
  getCandidateDetail: vi.fn(),
  listJobs: vi.fn(),
  getScoreBreakdown: vi.fn(),
  getAiSummary: vi.fn(),
  getSkillGap: vi.fn(),
  getInterviewQuestions: vi.fn(),
  generateAiInsights: vi.fn(),
  getAiJobStatus: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

const mockedGetCandidateDetail = vi.mocked(arasApi.getCandidateDetail);
const mockedListJobs = vi.mocked(arasApi.listJobs);
const mockedGetScoreBreakdown = vi.mocked(arasApi.getScoreBreakdown);
const mockedGetAiSummary = vi.mocked(arasApi.getAiSummary);
const mockedGetSkillGap = vi.mocked(arasApi.getSkillGap);
const mockedGetInterviewQuestions = vi.mocked(arasApi.getInterviewQuestions);
const mockedGenerateAiInsights = vi.mocked(arasApi.generateAiInsights);
const mockedGetAiJobStatus = vi.mocked(arasApi.getAiJobStatus);
const mockedUseAuth = vi.mocked(useAuth);

const CANDIDATE_DETAIL: CandidateDetail = {
  id: "cand-1",
  full_name: "Alice Johnson",
  email: "alice@example.com",
  phone: "555-0101",
  linkedin_url: "https://linkedin.com/in/alice",
  experience_years: 6,
  education: "M.S. Computer Science",
  created_at: "2026-06-01T10:00:00Z",
  updated_at: "2026-06-01T10:00:00Z",
  skills: ["Python", "FastAPI", "React"],
  resumes: [
    {
      id: "res-1",
      file_name: "alice_resume.pdf",
      file_url: null,
      file_type: "application/pdf",
      file_size: 204800,
      parsing_status: "COMPLETED",
      uploaded_at: "2026-06-01T10:05:00Z",
    },
  ],
  scores: [
    {
      id: "score-1",
      job_id: "job-1",
      job_title: "Senior Backend Engineer",
      skill_score: 90,
      experience_score: 85,
      education_score: 88,
      semantic_score: 82,
      ai_score: 89,
      final_score: 87.5,
      rank_position: 1,
      matched_skills: ["Python", "FastAPI"],
      missing_skills: ["Kubernetes"],
      recommendation: "Highly Recommended",
      created_at: "2026-06-02T10:00:00Z",
    },
  ],
};

const JOBS: Job[] = [
  {
    id: "job-1",
    recruiter_id: "user-1",
    title: "Senior Backend Engineer",
    description: "Build Python APIs",
    experience_required: 5,
    education_required: "B.S.",
    status: "published",
    created_at: "2026-06-01T08:00:00Z",
    updated_at: "2026-06-01T08:00:00Z",
  },
];

const BREAKDOWN: ScoreBreakdown = {
  candidate_id: "cand-1",
  job_id: "job-1",
  skill_score: 90,
  experience_score: 85,
  education_score: 88,
  semantic_score: 82,
  ai_score: 89,
  final_score: 87.5,
  rank_position: 1,
  recommendation: "Highly Recommended",
};

const AI_SUMMARY: AISummaryResponse = {
  id: "sum-1",
  candidate_id: "cand-1",
  job_id: "job-1",
  strengths: ["Strong Python & FastAPI architecture"],
  weaknesses: ["Limited Kubernetes production exposure"],
  recommendation: "Highly Recommended",
  summary_text: "Alice is an excellent backend fit with deep Python expertise.",
  is_fallback: false,
  created_at: "2026-06-02T11:00:00Z",
  updated_at: "2026-06-02T11:00:00Z",
};

const SKILL_GAP: SkillGapResponse = {
  matching_skills: ["Python", "FastAPI"],
  missing_skills: ["Kubernetes"],
  match_percentage: 67,
};

const INTERVIEW_QUESTIONS: InterviewQuestionResponse = {
  questions: [
    {
      question: "How do you optimize async SQLAlchemy queries in FastAPI?",
      category: "Technical",
      difficulty: "Hard",
      expected_skill: "FastAPI",
    },
  ],
  is_fallback: false,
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

function renderDetail() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/candidates/cand-1"]}>
        <Routes>
          <Route path="/candidates/:id" element={<CandidateDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("CandidateDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthRole("recruiter");
    mockedGetCandidateDetail.mockResolvedValue(CANDIDATE_DETAIL);
    mockedListJobs.mockResolvedValue(JOBS);
    mockedGetScoreBreakdown.mockResolvedValue(BREAKDOWN);
    mockedGetAiSummary.mockResolvedValue(AI_SUMMARY);
    mockedGetSkillGap.mockResolvedValue(SKILL_GAP);
    mockedGetInterviewQuestions.mockResolvedValue(INTERVIEW_QUESTIONS);
    mockedGenerateAiInsights.mockResolvedValue({
      job_id: "ai-job-1",
      status: "QUEUED",
      status_url: "/api/v1/ai/jobs/ai-job-1",
    });
    mockedGetAiJobStatus.mockResolvedValue({
      job_id: "ai-job-1",
      job_type: "ai_generation",
      status: "COMPLETED",
      entity_type: "candidate",
      entity_id: "cand-1",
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

  it("renders candidate profile, skills, resumes, recorded scores, and XAI breakdown", async () => {
    renderDetail();

    expect(await screen.findByText("Alice Johnson")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("555-0101")).toBeInTheDocument();
    expect(screen.getByText("M.S. Computer Science")).toBeInTheDocument();
    expect(screen.getByText("alice_resume.pdf")).toBeInTheDocument();
    expect(screen.getAllByText("87.5/100")).toHaveLength(2);
    expect(screen.getAllByText("Kubernetes")).not.toHaveLength(0);
    expect(
      await screen.findByText("Alice is an excellent backend fit with deep Python expertise.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("How do you optimize async SQLAlchemy queries in FastAPI?")
    ).toBeInTheDocument();
  });

  it("triggers and polls generateAiInsights for recruiter", async () => {
    const user = userEvent.setup();
    renderDetail();

    const triggerBtn = await screen.findByRole("button", {
      name: /regenerate ai insights|generate ai insights/i,
    });
    await user.click(triggerBtn);

    await waitFor(() => {
      expect(mockedGenerateAiInsights).toHaveBeenCalledWith("cand-1", "job-1");
    });

    await waitFor(() => {
      expect(mockedGetAiJobStatus).toHaveBeenCalledWith("ai-job-1");
    });
  });

  it("hides generate AI insights button for hiring_manager", async () => {
    mockAuthRole("hiring_manager");
    renderDetail();

    expect(await screen.findByText("Alice Johnson")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /generate ai insights/i })
    ).not.toBeInTheDocument();
  });
});
