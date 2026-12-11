import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import type { Candidate } from "@/shared/types";
import { CandidatesPage } from "../pages/CandidatesPage";

vi.mock("@/shared/api/arasApi", () => ({
  listCandidates: vi.fn(),
  searchCandidates: vi.fn(),
  createCandidate: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

const mockedListCandidates = vi.mocked(arasApi.listCandidates);
const mockedSearchCandidates = vi.mocked(arasApi.searchCandidates);
const mockedCreateCandidate = vi.mocked(arasApi.createCandidate);
const mockedUseAuth = vi.mocked(useAuth);

const SAMPLE_CANDIDATES: Candidate[] = [
  {
    id: "cand-1",
    full_name: "Alice Johnson",
    email: "alice@example.com",
    phone: "555-0101",
    linkedin_url: "https://linkedin.com/in/alice",
    experience_years: 6,
    education: "M.S. Computer Science",
    created_at: "2026-06-01T10:00:00Z",
    updated_at: "2026-06-01T10:00:00Z",
  },
  {
    id: "cand-2",
    full_name: "Bob Martinez",
    email: "bob@example.com",
    phone: null,
    linkedin_url: null,
    experience_years: 3,
    education: "B.S. Software Engineering",
    created_at: "2026-06-02T10:00:00Z",
    updated_at: "2026-06-02T10:00:00Z",
  },
];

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

function renderDirectory() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/candidates"]}>
        <Routes>
          <Route path="/candidates" element={<CandidatesPage />} />
          <Route path="/candidates/:id" element={<div>Candidate Detail Target</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("CandidatesPage (Candidate Directory)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthRole("recruiter");
    mockedListCandidates.mockResolvedValue(SAMPLE_CANDIDATES);
    mockedSearchCandidates.mockResolvedValue([SAMPLE_CANDIDATES[0]]);
    mockedCreateCandidate.mockResolvedValue({
      candidate_id: "cand-3",
      status: "created",
    });
  });

  it("loads and renders candidate directory rows", async () => {
    renderDirectory();

    expect(await screen.findByText("Alice Johnson")).toBeInTheDocument();
    expect(screen.getByText("Bob Martinez")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(mockedListCandidates).toHaveBeenCalledTimes(1);
  });

  it("searches and filters candidates using searchCandidates", async () => {
    const user = userEvent.setup();
    renderDirectory();

    await screen.findByText("Alice Johnson");

    await user.type(screen.getByLabelText("Search name or email"), "alice");
    await user.type(screen.getByLabelText("Filter by skill"), "Python");
    await user.type(screen.getByLabelText("Minimum years of experience"), "5");

    await waitFor(() => {
      expect(mockedSearchCandidates).toHaveBeenLastCalledWith({
        q: "alice",
        skill: "Python",
        min_experience: 5,
      });
    });

    expect(await screen.findByText("Alice Johnson")).toBeInTheDocument();
    expect(screen.queryByText("Bob Martinez")).not.toBeInTheDocument();
  });

  it("navigates to /candidates/:id when clicking a candidate row", async () => {
    const user = userEvent.setup();
    renderDirectory();

    const rowCell = await screen.findByText("alice@example.com");
    await user.click(rowCell);

    expect(await screen.findByText("Candidate Detail Target")).toBeInTheDocument();
  });

  it("allows recruiter/admin to create a candidate", async () => {
    const user = userEvent.setup();
    renderDirectory();

    await screen.findByText("Alice Johnson");
    await user.click(screen.getByRole("button", { name: /add candidate/i }));

    await user.type(screen.getByPlaceholderText("Alice Smith"), "Clara Chen");
    await user.type(screen.getByPlaceholderText("alice@example.com"), "clara@example.com");
    await user.type(screen.getByPlaceholderText("4"), "7");
    await user.click(screen.getByRole("button", { name: /create candidate/i }));

    await waitFor(() => {
      expect(mockedCreateCandidate).toHaveBeenCalledWith({
        full_name: "Clara Chen",
        email: "clara@example.com",
        experience_years: 7,
      });
    });
  });

  it("hides Add candidate button for hiring_manager", async () => {
    mockAuthRole("hiring_manager");
    renderDirectory();

    expect(await screen.findByText("Alice Johnson")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add candidate/i })).not.toBeInTheDocument();
  });
});
