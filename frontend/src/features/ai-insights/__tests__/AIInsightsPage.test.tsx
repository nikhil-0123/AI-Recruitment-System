import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import type {
  AISummaryResponse,
  Candidate,
  InterviewQuestionResponse,
  Job,
  SkillGapResponse,
} from "@/shared/types";
import { AIInsightsPage } from "../pages/AIInsightsPage";

vi.mock("@/shared/api/arasApi", () => ({
  listJobs: vi.fn(),
  listCandidates: vi.fn(),
  getAiSummary: vi.fn(),
  getSkillGap: vi.fn(),
  getInterviewQuestions: vi.fn(),
  generateAiInsights: vi.fn(),
  getAiJobStatus: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

const mockedListJobs = vi.mocked(arasApi.listJobs);
const mockedListCandidates = vi.mocked(arasApi.listCandidates);
const mockedGetAiSummary = vi.mocked(arasApi.getAiSummary);
const mockedGetSkillGap = vi.mocked(arasApi.getSkillGap);
const mockedGetInterviewQuestions = vi.mocked(arasApi.getInterviewQuestions);
const mockedGenerateAiInsights = vi.mocked(arasApi.generateAiInsights);
const mockedGetAiJobStatus = vi.mocked(arasApi.getAiJobStatus);
const mockedUseAuth = vi.mocked(useAuth);

const JOBS: Job[] = [
  {
    id: "job-1",
    recruiter_id: "user-1",
    title: "Principal AI Engineer",
    description: "LLM systems",
    experience_required: 7,
    education_required: "M.S.",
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
    experience_years: 8,
    education: "M.S. Computer Science",
    created_at: "2026-06-01T08:00:00Z",
    updated_at: "2026-06-01T08:00:00Z",
  },
];

const SUMMARY: AISummaryResponse = {
  id: "sum-1",
  candidate_id: "cand-1",
  job_id: "job-1",
  strengths: ["Deep LLM evaluation experience", "Strong Python backend"],
  weaknesses: ["Limited Terraform automation"],
  recommendation: "Recommended",
  summary_text: "Well-qualified engineer for production AI workloads.",
  is_fallback: true,
  created_at: "2026-06-02T10:00:00Z",
  updated_at: "2026-06-02T10:00:00Z",
};

const SKILL_GAP: SkillGapResponse = {
  matching_skills: ["Python", "PyTorch"],
  missing_skills: ["Terraform"],
  match_percentage: 67,
};

const INTERVIEW: InterviewQuestionResponse = {
  questions: [
    {
      question: "How do you evaluate RAG retrieval precision?",
      category: "Technical",
      difficulty: "Hard",
      expected_skill: "RAG",
    },
    {
      question: "Describe a cross-team disagreement you resolved.",
      category: "Behavioral",
      difficulty: "Easy",
      expected_skill: "Communication",
    },
    {
      question: "Design a fault-tolerant inference pipeline.",
      category: "Architecture",
      difficulty: "Medium",
      expected_skill: "Distributed Systems",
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

function renderAIInsights(initialEntry = "/ai-insights") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/ai-insights" element={<AIInsightsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("AIInsightsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthRole("recruiter");
    mockedListJobs.mockResolvedValue(JOBS);
    mockedListCandidates.mockResolvedValue(CANDIDATES);
    mockedGetAiSummary.mockResolvedValue(SUMMARY);
    mockedGetSkillGap.mockResolvedValue(SKILL_GAP);
    mockedGetInterviewQuestions.mockResolvedValue(INTERVIEW);
    mockedGenerateAiInsights.mockResolvedValue({
      job_id: "ai-job-99",
      status: "QUEUED",
      status_url: "/api/v1/ai/jobs/ai-job-99",
    });
    mockedGetAiJobStatus.mockResolvedValue({
      job_id: "ai-job-99",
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

  it("displays summary, fallback notice, skill gap progress, and categorized interview questions after selecting job and candidate", async () => {
    const user = userEvent.setup();
    renderAIInsights();

    await screen.findByRole("option", { name: /Principal AI Engineer/i });
    await screen.findByRole("option", { name: /Alice Johnson/i });
    await user.selectOptions(screen.getByLabelText("Job opening"), "job-1");
    await user.selectOptions(screen.getByLabelText("Candidate"), "cand-1");

    expect(
      await screen.findByText("Well-qualified engineer for production AI workloads.")
    ).toBeInTheDocument();
    expect(screen.getByText(/fallback notice/i)).toBeInTheDocument();
    expect(screen.getByText("Deep LLM evaluation experience")).toBeInTheDocument();
    expect(screen.getByText("Limited Terraform automation")).toBeInTheDocument();

    expect(screen.getByRole("progressbar", { name: "Required skills matched" })).toHaveAttribute(
      "aria-valuenow",
      "67"
    );
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("Terraform")).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Technical" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Behavioral" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Architecture" })).toBeInTheDocument();
    expect(screen.getByText("Hard")).toBeInTheDocument();
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Easy")).toBeInTheDocument();
  });

  it("triggers generateAiInsights and polls getAiJobStatus", async () => {
    const user = userEvent.setup();
    renderAIInsights("/ai-insights?jobId=job-1&candidateId=cand-1");

    const generateButton = await screen.findByRole("button", {
      name: /regenerate ai insights|generate ai insights/i,
    });
    await user.click(generateButton);

    await waitFor(() => {
      expect(mockedGenerateAiInsights).toHaveBeenCalledWith("cand-1", "job-1");
    });

    await waitFor(() => {
      expect(mockedGetAiJobStatus).toHaveBeenCalledWith("ai-job-99");
    });
  });
});
