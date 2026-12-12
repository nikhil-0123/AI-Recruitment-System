import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import { AuthLayout } from "@/shared/layouts/AuthLayout";
import { DashboardLayout } from "@/shared/layouts/DashboardLayout";
import { ProtectedRoute } from "./ProtectedRoute";
import { PublicRoute } from "./PublicRoute";
import { RoleRoute } from "./RoleRoute";
import { NotFoundPage } from "@/shared/pages/NotFoundPage";
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import { JobsPage } from "@/features/jobs/pages/JobsPage";
import { CreateJobPage } from "@/features/jobs/pages/CreateJobPage";
import { ResumesPage } from "@/features/resumes/pages/ResumesPage";
import { CandidatesPage } from "@/features/candidates/pages/CandidatesPage";
import { CandidateDetailPage } from "@/features/candidates/pages/CandidateDetailPage";
import { RankingsPage } from "@/features/rankings/pages/RankingsPage";
import { AIInsightsPage } from "@/features/ai-insights/pages/AIInsightsPage";
import { AnalyticsPage } from "@/features/analytics/pages/AnalyticsPage";
import { ReportsPage } from "@/features/reports/pages/ReportsPage";
import { SettingsPage } from "@/features/settings/pages/SettingsPage";
import { AuditLogsPage } from "@/features/admin/pages/AuditLogsPage";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { RegisterPage } from "@/features/auth/pages/RegisterPage";

export const AppRoutes = () => {
  return (
    <Routes>
      {/* Root Redirect */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />

      {/* Public Routes (Only accessible if unauthenticated) */}
      <Route element={<PublicRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
      </Route>

      {/* Protected Routes (Only accessible if authenticated) */}
      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route element={<RoleRoute allowedRoles={["admin", "recruiter"]} />}>
            <Route path="/jobs/create" element={<CreateJobPage />} />
            <Route path="/resumes" element={<ResumesPage />} />
            <Route path="/resumes/upload" element={<ResumesPage />} />
          </Route>
          <Route path="/candidates" element={<CandidatesPage />} />
          <Route path="/candidates/:id" element={<CandidateDetailPage />} />
          <Route path="/rankings" element={<RankingsPage />} />
          <Route path="/ai-insights" element={<AIInsightsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route element={<RoleRoute allowedRoles={["admin"]} />}>
            <Route path="/admin/audit-logs" element={<AuditLogsPage />} />
          </Route>
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="/404" element={<NotFoundPage />} />
      <Route path="*" element={<Navigate to="/404" replace />} />
    </Routes>
  );
};

export const AppRouter = () => {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
};
