import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  FileCheck2,
  Filter,
  LoaderCircle,
  RefreshCw,
  Users,
  Wrench,
} from "lucide-react";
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

import {
  getAnalyticsDashboard,
  getAnalyticsFunnel,
  getAnalyticsSkills,
} from "@/shared/api/arasApi";
import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/Card";
import { StatsCard } from "@/shared/components/ui/StatsCard";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { ErrorState } from "@/shared/components/feedback/ErrorState";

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

const FUNNEL_COLORS = ["#2563eb", "#0284c7", "#0d9488", "#059669"];

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Unable to load analytics data.";
}

export function AnalyticsPage() {
  const dashboardQuery = useQuery({
    queryKey: ["analytics", "dashboard"],
    queryFn: getAnalyticsDashboard,
  });
  const funnelQuery = useQuery({
    queryKey: ["analytics", "funnel"],
    queryFn: getAnalyticsFunnel,
  });
  const skillsQuery = useQuery({
    queryKey: ["analytics", "skills"],
    queryFn: getAnalyticsSkills,
  });

  const funnelData = useMemo(() => {
    const data = funnelQuery.data;
    if (!data) return [];
    return [
      { stage: "Uploaded", count: data.uploaded_resumes, color: FUNNEL_COLORS[0] },
      { stage: "Parsed", count: data.parsed_resumes, color: FUNNEL_COLORS[1] },
      { stage: "Ranked", count: data.ranked_candidates, color: FUNNEL_COLORS[2] },
      { stage: "Shortlisted", count: data.shortlisted_candidates, color: FUNNEL_COLORS[3] },
    ];
  }, [funnelQuery.data]);

  const recommendationData = useMemo(() => {
    const dist = dashboardQuery.data?.recommendation_distribution ?? {};
    const orderedKeys = [
      ...RECOMMENDATION_ORDER,
      ...Object.keys(dist).filter(
        (key) => !RECOMMENDATION_ORDER.includes(key as (typeof RECOMMENDATION_ORDER)[number])
      ),
    ];

    return orderedKeys
      .filter((key) => key in dist || RECOMMENDATION_ORDER.includes(key as (typeof RECOMMENDATION_ORDER)[number]))
      .map((label) => ({
        name: label,
        count: dist[label] ?? 0,
        color: RECOMMENDATION_COLORS[label] ?? "#64748b",
      }));
  }, [dashboardQuery.data]);

  const candidateSkills = useMemo(
    () => skillsQuery.data?.top_candidate_skills ?? [],
    [skillsQuery.data]
  );
  const jobSkills = useMemo(
    () => skillsQuery.data?.top_job_skills ?? [],
    [skillsQuery.data]
  );

  const hasFunnelData = funnelData.some((item) => item.count > 0);
  const hasRecommendationData = recommendationData.some((item) => item.count > 0);

  const handleRefreshAll = () => {
    void Promise.all([
      dashboardQuery.refetch(),
      funnelQuery.refetch(),
      skillsQuery.refetch(),
    ]);
  };

  const isRefreshing =
    dashboardQuery.isFetching || funnelQuery.isFetching || skillsQuery.isFetching;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 animate-in fade-in-50">
      <header className="flex flex-col gap-3 border-b border-[hsl(var(--border))] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Talent intelligence
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Analytics</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Track recruitment funnel conversion, match recommendations, and top skills demand.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRefreshAll}
          disabled={isRefreshing}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            size={16}
            className={isRefreshing ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </header>

      {dashboardQuery.isPending ? (
        <LoadingBlock label="Loading analytics overview..." />
      ) : dashboardQuery.isError ? (
        <ErrorState
          title="Unable to load KPI metrics"
          description={errorMessage(dashboardQuery.error)}
          onRetry={() => void dashboardQuery.refetch()}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatsCard
            title="Total Jobs"
            value={dashboardQuery.data.total_jobs}
            icon={BriefcaseBusiness}
          />
          <StatsCard
            title="Active Jobs"
            value={dashboardQuery.data.active_jobs}
            icon={CheckCircle2}
          />
          <StatsCard
            title="Total Candidates"
            value={dashboardQuery.data.total_candidates}
            icon={Users}
          />
          <StatsCard
            title="Parsed Resumes"
            value={dashboardQuery.data.parsed_resumes}
            description={`of ${dashboardQuery.data.total_resumes} uploaded`}
            icon={FileCheck2}
          />
          <StatsCard
            title="Avg Match Score"
            value={`${dashboardQuery.data.average_final_score.toFixed(1)}%`}
            icon={Award}
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Filter size={18} className="text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-lg">Recruitment Funnel</CardTitle>
            </div>
            <CardDescription>
              Progression from uploaded resumes to shortlisted candidates.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {funnelQuery.isPending ? (
              <LoadingBlock label="Loading recruitment funnel..." />
            ) : funnelQuery.isError ? (
              <ErrorState
                className="min-h-60"
                title="Unable to load funnel data"
                description={errorMessage(funnelQuery.error)}
                onRetry={() => void funnelQuery.refetch()}
              />
            ) : !hasFunnelData ? (
              <EmptyState
                className="min-h-60"
                title="No funnel activity yet"
                description="Upload and parse resumes or rank candidates to populate the funnel."
                icon={<Filter className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={funnelData}
                    margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="stage" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Count" radius={[4, 4, 0, 0]}>
                      {funnelData.map((entry) => (
                        <Cell key={entry.stage} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <BarChart3 size={18} className="text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-lg">Recommendation Distribution</CardTitle>
            </div>
            <CardDescription>
              Breakdown of candidate recommendations across scored applications.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {dashboardQuery.isPending ? (
              <LoadingBlock label="Loading recommendation distribution..." />
            ) : dashboardQuery.isError ? (
              <ErrorState
                className="min-h-60"
                title="Unable to load recommendations"
                description={errorMessage(dashboardQuery.error)}
                onRetry={() => void dashboardQuery.refetch()}
              />
            ) : !hasRecommendationData ? (
              <EmptyState
                className="min-h-60"
                title="No recommendations yet"
                description="Generate candidate rankings to see recommendation breakdowns."
                icon={<BarChart3 className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={recommendationData}
                    margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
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
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Wrench size={18} className="text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-lg">Top Candidate Skills</CardTitle>
            </div>
            <CardDescription>
              Most frequently extracted skills across candidate resumes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {skillsQuery.isPending ? (
              <LoadingBlock label="Loading candidate skills..." />
            ) : skillsQuery.isError ? (
              <ErrorState
                className="min-h-60"
                title="Unable to load candidate skills"
                description={errorMessage(skillsQuery.error)}
                onRetry={() => void skillsQuery.refetch()}
              />
            ) : candidateSkills.length === 0 ? (
              <EmptyState
                className="min-h-60"
                title="No candidate skills found"
                description="Parsed candidate skills will appear here once resumes are processed."
                icon={<Wrench className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={candidateSkills}
                    margin={{ top: 10, right: 16, left: 0, bottom: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="skill_name"
                      tick={{ fontSize: 11 }}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar
                      dataKey="count"
                      name="Candidates"
                      fill="#2563eb"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <BriefcaseBusiness size={18} className="text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-lg">Top Job Required Skills</CardTitle>
            </div>
            <CardDescription>
              Most frequently requested skills across open job descriptions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {skillsQuery.isPending ? (
              <LoadingBlock label="Loading job skills..." />
            ) : skillsQuery.isError ? (
              <ErrorState
                className="min-h-60"
                title="Unable to load job skills"
                description={errorMessage(skillsQuery.error)}
                onRetry={() => void skillsQuery.refetch()}
              />
            ) : jobSkills.length === 0 ? (
              <EmptyState
                className="min-h-60"
                title="No job skills found"
                description="Analyze job descriptions to populate top required skills."
                icon={<BriefcaseBusiness className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={jobSkills}
                    margin={{ top: 10, right: 16, left: 0, bottom: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="skill_name"
                      tick={{ fontSize: 11 }}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar
                      dataKey="count"
                      name="Jobs"
                      fill="#059669"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
      role="status"
    >
      <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
