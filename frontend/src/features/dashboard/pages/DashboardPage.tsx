import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Award,
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  FileCheck2,
  FileText,
  LoaderCircle,
  Plus,
  Sparkles,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/features/auth";
import {
  getAnalyticsDashboard,
  listCandidates,
  listJobs,
  listResumes,
} from "@/shared/api/arasApi";
import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/Card";
import { StatsCard } from "@/shared/components/ui/StatsCard";
import { EmptyState } from "@/shared/components/feedback/EmptyState";

const RECOMMENDATION_ORDER = [
  "Highly Recommended",
  "Recommended",
  "Consider",
  "Rejected",
] as const;

const RECOMMENDATION_COLORS: Record<string, string> = {
  "Highly Recommended": "#059669",
  Recommended: "#0d9488",
  Consider: "#d97706",
  Rejected: "#e11d48",
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Unable to load this section.";
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(
    new Date(value)
  );
}

function resumeStatusStyle(status: string): string {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "bg-emerald-50 text-emerald-800";
    case "FAILED":
      return "bg-rose-50 text-rose-800";
    case "STARTED":
    case "PROCESSING":
      return "bg-sky-50 text-sky-800";
    default:
      return "bg-amber-50 text-amber-800";
  }
}

export function DashboardPage() {
  const { user } = useAuth();
  const canManageHiring = user?.role !== "hiring_manager";

  const analyticsQuery = useQuery({
    queryKey: ["analytics", "dashboard"],
    queryFn: getAnalyticsDashboard,
  });
  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: () => listJobs() });
  const candidatesQuery = useQuery({
    queryKey: ["candidates"],
    queryFn: () => listCandidates(),
  });
  const resumesQuery = useQuery({ queryKey: ["resumes"], queryFn: () => listResumes() });

  const candidateNames = useMemo(
    () =>
      new Map(
        (candidatesQuery.data ?? []).map((candidate) => [candidate.id, candidate.full_name])
      ),
    [candidatesQuery.data]
  );

  const recommendationData = useMemo(() => {
    const dist = analyticsQuery.data?.recommendation_distribution ?? {};
    const orderedKeys = [
      ...RECOMMENDATION_ORDER,
      ...Object.keys(dist).filter(
        (key) => !RECOMMENDATION_ORDER.includes(key as (typeof RECOMMENDATION_ORDER)[number])
      ),
    ];

    return orderedKeys
      .filter((key) => key in dist)
      .map((label) => ({
        name: label,
        count: dist[label] ?? 0,
        color: RECOMMENDATION_COLORS[label] ?? "#64748b",
      }));
  }, [analyticsQuery.data]);

  const hasRecommendationData = recommendationData.some((item) => item.count > 0);
  const greetingName = user?.name.trim().split(/\s+/)[0] || "there";
  const workspaceLabel =
    user?.role === "admin"
      ? "Admin workspace"
      : user?.role === "hiring_manager"
        ? "Hiring manager workspace"
        : "Recruiter workspace";

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 animate-in fade-in-50">
      <header className="flex flex-col gap-5 border-b border-[hsl(var(--border))] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            {workspaceLabel}
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Welcome, {greetingName}</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Your latest hiring activity and recruitment metrics, in one place.
          </p>
        </div>
        {canManageHiring && (
          <div className="flex flex-wrap gap-2">
            <Link
              to="/jobs"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[hsl(var(--primary))] px-4 text-sm font-medium text-[hsl(var(--primary-foreground))] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus size={16} aria-hidden="true" /> Create job
            </Link>
            <Link
              to="/resumes"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-[hsl(var(--input))] px-4 text-sm font-medium hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FileText size={16} aria-hidden="true" /> Upload resume
            </Link>
          </div>
        )}
      </header>

      <section aria-labelledby="kpi-overview-title" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="kpi-overview-title" className="text-lg font-semibold">
            Recruitment overview
          </h2>
          <Link
            to="/analytics"
            className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline"
          >
            Full analytics <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        {analyticsQuery.isPending ? (
          <LoadingLine label="Loading dashboard metrics" />
        ) : analyticsQuery.isError ? (
          <InlineError
            message={errorMessage(analyticsQuery.error)}
            onRetry={() => void analyticsQuery.refetch()}
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <StatsCard
                title="Total Jobs"
                value={analyticsQuery.data.total_jobs}
                icon={BriefcaseBusiness}
              />
              <StatsCard
                title="Active Jobs"
                value={analyticsQuery.data.active_jobs}
                icon={CheckCircle2}
              />
              <StatsCard
                title="Total Candidates"
                value={analyticsQuery.data.total_candidates}
                icon={Users}
              />
              <StatsCard
                title="Parsed Resumes"
                value={analyticsQuery.data.parsed_resumes}
                description={`of ${analyticsQuery.data.total_resumes} uploaded`}
                icon={FileCheck2}
              />
              <StatsCard
                title="Avg Match Score"
                value={`${analyticsQuery.data.average_final_score.toFixed(1)}%`}
                icon={Award}
              />
            </div>

            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <BarChart3 size={18} className="text-emerald-700" aria-hidden="true" />
                  <CardTitle className="text-base">Recommendation distribution</CardTitle>
                </div>
                <CardDescription>
                  Candidate score recommendations across all evaluated applications.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {hasRecommendationData ? (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={recommendationData}
                        margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Candidates" radius={[4, 4, 0, 0]}>
                          {recommendationData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
                    No ranked candidate recommendations recorded yet.
                  </p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </section>

      <section aria-labelledby="latest-jobs-title" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness size={18} className="text-emerald-700" aria-hidden="true" />
            <h2 id="latest-jobs-title" className="text-lg font-semibold">
              Latest jobs
            </h2>
          </div>
          <Link
            to="/jobs"
            className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline"
          >
            All jobs <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        {jobsQuery.isPending ? (
          <LoadingLine label="Loading jobs" />
        ) : jobsQuery.isError ? (
          <InlineError
            message={errorMessage(jobsQuery.error)}
            onRetry={() => void jobsQuery.refetch()}
          />
        ) : jobsQuery.data.length === 0 ? (
          <EmptyState
            className="min-h-48 border-0"
            title="No jobs yet"
            description="Create an opening to start your hiring workflow."
            icon={<BriefcaseBusiness className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
          >
            {canManageHiring && (
              <Link to="/jobs" className="text-sm font-semibold text-emerald-800 hover:underline">
                Create a job
              </Link>
            )}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto border-y border-[hsl(var(--border))]">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead className="bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Position
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Created
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {jobsQuery.data.slice(0, 5).map((job) => (
                  <tr key={job.id} className="hover:bg-[hsl(var(--muted))]/50">
                    <td className="px-4 py-3.5 font-medium">{job.title}</td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex rounded-full bg-[hsl(var(--muted))] px-2.5 py-1 text-xs capitalize">
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-[hsl(var(--muted-foreground))]">
                      {dateLabel(job.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-8 xl:grid-cols-2">
        <section aria-labelledby="recent-candidates-title" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-emerald-700" aria-hidden="true" />
              <h2 id="recent-candidates-title" className="text-lg font-semibold">
                Recent candidates
              </h2>
            </div>
            <Link
              to="/candidates"
              className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline"
            >
              Rankings <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          {candidatesQuery.isPending ? (
            <LoadingLine label="Loading candidates" />
          ) : candidatesQuery.isError ? (
            <InlineError
              message={errorMessage(candidatesQuery.error)}
              onRetry={() => void candidatesQuery.refetch()}
            />
          ) : candidatesQuery.data.length === 0 ? (
            <EmptyState
              className="min-h-48 border-0"
              title="No candidates yet"
              description="Candidate profiles will appear when added or parsed from a resume."
              icon={<Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
            >
              {canManageHiring && (
                <Link
                  to="/resumes"
                  className="text-sm font-semibold text-emerald-800 hover:underline"
                >
                  Add a candidate
                </Link>
              )}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-[hsl(var(--border))] border-y border-[hsl(var(--border))]">
              {candidatesQuery.data.slice(0, 5).map((candidate) => (
                <li key={candidate.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{candidate.full_name}</p>
                    <p className="mt-0.5 truncate text-xs text-[hsl(var(--muted-foreground))]">
                      {candidate.email || "Email not provided"}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-[hsl(var(--muted-foreground))]">
                    {candidate.created_at ? dateLabel(candidate.created_at) : "New"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="resume-activity-title" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText size={18} className="text-emerald-700" aria-hidden="true" />
              <h2 id="resume-activity-title" className="text-lg font-semibold">
                Resume processing
              </h2>
            </div>
            {canManageHiring && (
              <Link
                to="/resumes"
                className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline"
              >
                All resumes <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
          {resumesQuery.isPending ? (
            <LoadingLine label="Loading resume activity" />
          ) : resumesQuery.isError ? (
            <InlineError
              message={errorMessage(resumesQuery.error)}
              onRetry={() => void resumesQuery.refetch()}
            />
          ) : resumesQuery.data.length === 0 ? (
            <EmptyState
              className="min-h-48 border-0"
              title="No resumes uploaded"
              description="Resume uploads and parsing progress will appear here."
              icon={<FileText className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
            >
              {canManageHiring && (
                <Link
                  to="/resumes"
                  className="text-sm font-semibold text-emerald-800 hover:underline"
                >
                  Upload a resume
                </Link>
              )}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-[hsl(var(--border))] border-y border-[hsl(var(--border))]">
              {resumesQuery.data.slice(0, 5).map((resume) => (
                <li key={resume.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium" title={resume.file_name}>
                      {resume.file_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[hsl(var(--muted-foreground))]">
                      {candidateNames.get(resume.candidate_id) ?? "Candidate"} ·{" "}
                      {dateLabel(resume.uploaded_at)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium capitalize ${resumeStatusStyle(resume.parsing_status)}`}
                  >
                    {resume.parsing_status.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-4 border-t border-[hsl(var(--border))] pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]">
          <Sparkles size={16} className="text-emerald-700" aria-hidden="true" />
          <span>Ready to review candidate fit?</span>
        </div>
        <Link
          to="/candidates"
          className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline"
        >
          Open rankings <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

function LoadingLine({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-32 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
      role="status"
    >
      <LoaderCircle size={17} className="animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-900"
      role="alert"
    >
      <span>{message}</span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
