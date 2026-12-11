import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { useAuth, AuthContext } from "@/features/auth";
import { AppRoutes } from "@/routes/AppRouter";
import { RoleRoute } from "@/routes/RoleRoute";
import type { AuthContextValue } from "@/features/auth";
import type { UserRole } from "@/shared/types";

vi.mock("@/features/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth")>();
  return {
    ...actual,
    useAuth: vi.fn(),
  };
});

vi.mock("@/features/auth/pages/LoginPage", () => ({
  LoginPage: () => <div data-testid="login-page">Login Page</div>,
}));

vi.mock("@/features/auth/pages/RegisterPage", () => ({
  RegisterPage: () => <div data-testid="register-page">Register Page</div>,
}));

vi.mock("@/features/dashboard/pages/DashboardPage", () => ({
  DashboardPage: () => <div data-testid="dashboard-page">Dashboard Page</div>,
}));

vi.mock("@/features/jobs/pages/JobsPage", () => ({
  JobsPage: () => <div data-testid="jobs-page">Jobs Page</div>,
}));

vi.mock("@/features/jobs/pages/CreateJobPage", () => ({
  CreateJobPage: () => <div data-testid="create-job-page">Create Job Page</div>,
}));

vi.mock("@/features/resumes/pages/ResumesPage", () => ({
  ResumesPage: () => <div data-testid="resumes-page">Resumes Page</div>,
}));

vi.mock("@/features/candidates/pages/CandidatesPage", () => ({
  CandidatesPage: () => <div data-testid="candidates-page">Candidates Page</div>,
}));

vi.mock("@/features/candidates/pages/CandidateDetailPage", () => ({
  CandidateDetailPage: () => (
    <div data-testid="candidate-detail-page">Candidate Detail Page</div>
  ),
}));

vi.mock("@/features/rankings/pages/RankingsPage", () => ({
  RankingsPage: () => <div data-testid="rankings-page">Rankings Page</div>,
}));

vi.mock("@/features/ai-insights/pages/AIInsightsPage", () => ({
  AIInsightsPage: () => <div data-testid="ai-insights-page">AI Insights Page</div>,
}));

vi.mock("@/features/analytics/pages/AnalyticsPage", () => ({
  AnalyticsPage: () => <div data-testid="analytics-page">Analytics Page</div>,
}));

vi.mock("@/features/reports/pages/ReportsPage", () => ({
  ReportsPage: () => <div data-testid="reports-page">Reports Page</div>,
}));

vi.mock("@/features/settings/pages/SettingsPage", () => ({
  SettingsPage: () => <div data-testid="settings-page">Settings Page</div>,
}));

vi.mock("@/features/admin/pages/AuditLogsPage", () => ({
  AuditLogsPage: () => <div data-testid="audit-logs-page">Audit Logs Page</div>,
}));

const mockedUseAuth = vi.mocked(useAuth);
let currentAuthValue: AuthContextValue;

function mockAuthState(options: {
  role?: UserRole;
  isAuthenticated: boolean;
  isLoading?: boolean;
}) {
  currentAuthValue = {
    user:
      options.isAuthenticated && options.role
        ? {
            id: "user-1",
            name: "Test User",
            email: "test@example.com",
            role: options.role,
            is_active: true,
          }
        : null,
    isAuthenticated: options.isAuthenticated,
    isLoading: options.isLoading ?? false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  };
  mockedUseAuth.mockReturnValue(currentAuthValue);
}

function renderAtRoute(initialEntry: string) {
  return render(
    <AuthContext.Provider value={currentAuthValue}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe("RoleRoute and AppRouter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("RoleRoute guard", () => {
    it("renders LoadingScreen while auth state is loading", () => {
      mockAuthState({ isAuthenticated: false, isLoading: true });
      render(
        <MemoryRouter initialEntries={["/protected"]}>
          <Routes>
            <Route element={<RoleRoute allowedRoles={["admin"]} />}>
              <Route path="/protected" element={<div>Protected</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByRole("status", { name: "Loading screen" })).toBeInTheDocument();
    });

    it("redirects to /dashboard when authenticated user object is missing", () => {
      mockedUseAuth.mockReturnValue({
        user: null,
        isAuthenticated: true,
        isLoading: false,
        login: vi.fn(),
        register: vi.fn(),
        logout: vi.fn(),
      });

      render(
        <MemoryRouter initialEntries={["/protected"]}>
          <Routes>
            <Route element={<RoleRoute allowedRoles={["admin"]} />}>
              <Route path="/protected" element={<div>Protected</div>} />
            </Route>
            <Route path="/dashboard" element={<div data-testid="dashboard-fallback">Dashboard</div>} />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByTestId("dashboard-fallback")).toBeInTheDocument();
    });
  });

  describe("Unauthenticated access", () => {
    beforeEach(() => {
      mockAuthState({ isAuthenticated: false });
    });

    it("renders public login and register routes", () => {
      renderAtRoute("/login");
      expect(screen.getByTestId("login-page")).toBeInTheDocument();

      renderAtRoute("/register");
      expect(screen.getByTestId("register-page")).toBeInTheDocument();
    });

    it.each([
      "/",
      "/dashboard",
      "/jobs",
      "/jobs/create",
      "/resumes",
      "/resumes/upload",
      "/candidates",
      "/candidates/cand-1",
      "/rankings",
      "/ai-insights",
      "/analytics",
      "/reports",
      "/settings",
      "/admin/audit-logs",
    ])("redirects %s to /login when unauthenticated", (route) => {
      renderAtRoute(route);
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
  });

  describe("Hiring Manager role access", () => {
    beforeEach(() => {
      mockAuthState({ role: "hiring_manager", isAuthenticated: true });
    });

    it.each([
      ["/", "dashboard-page"],
      ["/dashboard", "dashboard-page"],
      ["/jobs", "jobs-page"],
      ["/candidates", "candidates-page"],
      ["/candidates/cand-42", "candidate-detail-page"],
      ["/rankings", "rankings-page"],
      ["/ai-insights", "ai-insights-page"],
      ["/analytics", "analytics-page"],
      ["/reports", "reports-page"],
      ["/settings", "settings-page"],
    ])("allows hiring_manager to access %s", (route, testId) => {
      renderAtRoute(route);
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });

    it.each([
      "/jobs/create",
      "/resumes",
      "/resumes/upload",
      "/admin/audit-logs",
    ])("redirects hiring_manager from %s to /dashboard", (route) => {
      renderAtRoute(route);
      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
    });

    it("redirects authenticated user from /login to /dashboard and renders 404 for unknown routes", () => {
      renderAtRoute("/login");
      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();

      renderAtRoute("/non-existent-page");
      expect(screen.getByText("404")).toBeInTheDocument();
    });
  });

  describe("Recruiter role access", () => {
    beforeEach(() => {
      mockAuthState({ role: "recruiter", isAuthenticated: true });
    });

    it.each([
      ["/jobs/create", "create-job-page"],
      ["/resumes", "resumes-page"],
      ["/resumes/upload", "resumes-page"],
      ["/candidates/cand-99", "candidate-detail-page"],
      ["/rankings", "rankings-page"],
      ["/ai-insights", "ai-insights-page"],
      ["/analytics", "analytics-page"],
      ["/reports", "reports-page"],
      ["/settings", "settings-page"],
    ])("allows recruiter to access %s", (route, testId) => {
      renderAtRoute(route);
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });

    it("redirects recruiter from /admin/audit-logs to /dashboard", () => {
      renderAtRoute("/admin/audit-logs");
      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
    });
  });

  describe("Admin role access", () => {
    beforeEach(() => {
      mockAuthState({ role: "admin", isAuthenticated: true });
    });

    it.each([
      ["/dashboard", "dashboard-page"],
      ["/jobs", "jobs-page"],
      ["/jobs/create", "create-job-page"],
      ["/resumes", "resumes-page"],
      ["/resumes/upload", "resumes-page"],
      ["/candidates", "candidates-page"],
      ["/candidates/cand-7", "candidate-detail-page"],
      ["/rankings", "rankings-page"],
      ["/ai-insights", "ai-insights-page"],
      ["/analytics", "analytics-page"],
      ["/reports", "reports-page"],
      ["/settings", "settings-page"],
      ["/admin/audit-logs", "audit-logs-page"],
    ])("allows admin to access %s", (route, testId) => {
      renderAtRoute(route);
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });
  });
});
