import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "@/features/auth";
import * as arasApi from "@/shared/api/arasApi";
import { CreateJobPage } from "../pages/CreateJobPage";

vi.mock("@/shared/api/arasApi", () => ({
  createJob: vi.fn(),
  analyzeJob: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

const { mockToast } = vi.hoisted(() => ({
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("react-hot-toast", () => ({
  default: mockToast,
}));

function renderCreateJobPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/jobs/create"]}>
        <Routes>
          <Route path="/jobs/create" element={<CreateJobPage />} />
          <Route path="/jobs" element={<div>Jobs List Destination</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("CreateJobPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: "recruiter-1",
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

  it("submits form and navigates back to /jobs on Save job", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.createJob).mockResolvedValue({
      job_id: "job-10",
      status: "created",
    });

    renderCreateJobPage();

    await user.type(screen.getByLabelText(/job title/i), "Platform Engineer");
    await user.type(screen.getByLabelText(/experience required/i), "4");
    await user.type(screen.getByLabelText(/education required/i), "B.S. Computer Science");
    await user.selectOptions(screen.getByLabelText(/status/i), "published");
    await user.type(
      screen.getByLabelText(/job description/i),
      "Manage Kubernetes and Python services."
    );

    await user.click(screen.getByRole("button", { name: /^save job$/i }));

    await waitFor(() => {
      expect(arasApi.createJob).toHaveBeenCalledWith({
        title: "Platform Engineer",
        experience_required: 4,
        education_required: "B.S. Computer Science",
        status: "published",
        description: "Manage Kubernetes and Python services.",
        recruiter_id: "recruiter-1",
      });
    });

    expect(await screen.findByText("Jobs List Destination")).toBeInTheDocument();
    expect(mockToast.success).toHaveBeenCalledWith("Job created.");
  });

  it("saves job, analyzes JD, and renders extracted skills on Save & Analyze JD", async () => {
    const user = userEvent.setup();
    vi.mocked(arasApi.createJob).mockResolvedValue({
      job_id: "job-11",
      status: "created",
    });
    vi.mocked(arasApi.analyzeJob).mockResolvedValue({
      job_id: "job-11",
      skills: ["Python", "Docker", "Kubernetes"],
      skill_count: 3,
    });

    renderCreateJobPage();

    await user.type(screen.getByLabelText(/job title/i), "DevOps Engineer");
    await user.type(
      screen.getByLabelText(/job description/i),
      "Python, Docker, and Kubernetes infrastructure."
    );

    await user.click(screen.getByRole("button", { name: /save & analyze jd/i }));

    await waitFor(() => {
      expect(arasApi.createJob).toHaveBeenCalled();
      expect(arasApi.analyzeJob).toHaveBeenCalledWith("job-11");
    });

    expect(await screen.findByText("3 skills")).toBeInTheDocument();
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.getByText("Kubernetes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /view all jobs/i }));
    expect(await screen.findByText("Jobs List Destination")).toBeInTheDocument();
  });

  it("validates required title and description before calling API", async () => {
    const user = userEvent.setup();
    renderCreateJobPage();

    await user.click(screen.getByRole("button", { name: /save & analyze jd/i }));
    expect(
      await screen.findByText("Job title and description are required.")
    ).toBeInTheDocument();
    expect(arasApi.createJob).not.toHaveBeenCalled();
  });

  it("shows permission message for hiring_manager", () => {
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

    renderCreateJobPage();

    expect(screen.getByText("Permission required")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save job/i })).not.toBeInTheDocument();
  });
});
