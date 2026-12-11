import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  Play,
  RefreshCw,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";

import { useAuth } from "@/features/auth";
import {
  generateRanking,
  getCandidateDetail,
  getJobStatus,
  getRankings,
  getScoreBreakdown,
  getSkillGap,
  listCandidates,
  listJobs,
} from "@/shared/api/arasApi";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Badge, type BadgeProps } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { Select, type SelectOption } from "@/shared/components/ui/Select";
import {
  ApiError,
  type Candidate,
  type RankingEntry,
  type ScoreBreakdown,
} from "@/shared/types";

type XAIScoreBreakdown = ScoreBreakdown & {
  matched_skills?: string[] | null;
  missing_skills?: string[] | null;
};

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function isActiveStatus(status: string): boolean {
  return ["PENDING", "QUEUED", "STARTED", "RETRYING"].includes(status.toUpperCase());
}

function recommendationBadgeVariant(value: string | null): BadgeProps["variant"] {
  switch (value?.toLowerCase()) {
    case "highly recommended":
      return "success";
    case "recommended":
      return "default";
    case "consider":
      return "warning";
    case "rejected":
      return "destructive";
    default:
      return "secondary";
  }
}

function scoreTone(score: number): string {
  if (score >= 75) return "text-emerald-700";
  if (score >= 50) return "text-amber-700";
  return "text-rose-700";
}

export function RankingsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [selectedJobId, setSelectedJobId] = useState("");
  const [asyncJobId, setAsyncJobId] = useState("");
  const [expandedCandidateId, setExpandedCandidateId] = useState("");
  const [notice, setNotice] = useState("");
  const handledJobNotificationRef = useRef("");

  const canGenerateRanking = user?.role === "admin" || user?.role === "recruiter";

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobs(),
  });

  const candidatesQuery = useQuery({
    queryKey: ["candidates"],
    queryFn: () => listCandidates(),
  });

  const rankingQuery = useQuery({
    queryKey: ["rankings", selectedJobId],
    queryFn: () => getRankings(selectedJobId),
    enabled: Boolean(selectedJobId),
  });

  const statusQuery = useQuery({
    queryKey: ["job-status", asyncJobId],
    queryFn: () => getJobStatus(asyncJobId),
    enabled: Boolean(asyncJobId),
    refetchInterval: (query) =>
      query.state.data && isActiveStatus(query.state.data.status) ? 2500 : false,
  });

  const breakdownQuery = useQuery({
    queryKey: ["score-breakdown", selectedJobId, expandedCandidateId],
    queryFn: () => getScoreBreakdown(selectedJobId, expandedCandidateId),
    enabled: Boolean(selectedJobId && expandedCandidateId),
    retry: false,
  });

  const expandedCandidateQuery = useQuery({
    queryKey: ["candidate", expandedCandidateId],
    queryFn: () => getCandidateDetail(expandedCandidateId),
    enabled: Boolean(expandedCandidateId),
    retry: false,
  });

  const breakdownData = breakdownQuery.data as XAIScoreBreakdown | undefined;
  const scoreFromDetail = expandedCandidateQuery.data?.scores.find(
    (item) => item.job_id === selectedJobId
  );
  const hasSkillArraysFromBreakdownOrDetail = Boolean(
    breakdownData?.matched_skills ||
      breakdownData?.missing_skills ||
      scoreFromDetail?.matched_skills ||
      scoreFromDetail?.missing_skills
  );

  const skillGapFallbackQuery = useQuery({
    queryKey: ["skill-gap", selectedJobId, expandedCandidateId],
    queryFn: () => getSkillGap(expandedCandidateId, selectedJobId),
    enabled: Boolean(
      selectedJobId &&
        expandedCandidateId &&
        !breakdownQuery.isPending &&
        !expandedCandidateQuery.isPending &&
        !hasSkillArraysFromBreakdownOrDetail
    ),
    retry: false,
  });

  const generateMutation = useMutation({
    mutationFn: (jobId: string) => generateRanking(jobId),
  });

  const jobOptions = useMemo<SelectOption[]>(
    () =>
      (jobsQuery.data ?? []).map((job) => ({
        value: job.id,
        label: `${job.title} · ${job.status}`,
      })),
    [jobsQuery.data]
  );

  const candidateNames = useMemo(
    () =>
      new Map(
        (candidatesQuery.data ?? []).map((candidate: Candidate) => [
          candidate.id,
          candidate.full_name,
        ])
      ),
    [candidatesQuery.data]
  );

  const currentStatus = statusQuery.data;
  const normalizedStatus = currentStatus?.status.toUpperCase();
  const isPolling = Boolean(asyncJobId && (!normalizedStatus || isActiveStatus(normalizedStatus)));
  const isGenerating = generateMutation.isPending || isPolling;

  useEffect(() => {
    if (!asyncJobId || !normalizedStatus || handledJobNotificationRef.current === asyncJobId) return;
    if (normalizedStatus === "COMPLETED") {
      handledJobNotificationRef.current = asyncJobId;
      void queryClient.invalidateQueries({ queryKey: ["rankings", selectedJobId] });
      toast.success("Candidate rankings completed.");
    } else if (normalizedStatus === "FAILED") {
      handledJobNotificationRef.current = asyncJobId;
      toast.error(currentStatus?.error_message || "Ranking generation failed.");
    }
  }, [
    asyncJobId,
    currentStatus?.error_message,
    normalizedStatus,
    queryClient,
    selectedJobId,
  ]);

  const handleJobChange = (jobId: string) => {
    setSelectedJobId(jobId);
    setAsyncJobId("");
    setExpandedCandidateId("");
    setNotice("");
    handledJobNotificationRef.current = "";
  };

  const handleGenerateRanking = async () => {
    if (!selectedJobId) return;
    setNotice("");
    setAsyncJobId("");
    setExpandedCandidateId("");
    handledJobNotificationRef.current = "";

    try {
      const response = await generateMutation.mutateAsync(selectedJobId);
      if (response.success) {
        setNotice(response.message || "Ranking has been queued.");
        setAsyncJobId(response.data.job_id);
        await queryClient.invalidateQueries({ queryKey: ["job-status", response.data.job_id] });
      } else {
        setNotice(response.message || "Ranking request completed.");
        await queryClient.invalidateQueries({ queryKey: ["rankings", selectedJobId] });
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setNotice(message);
      toast.error(message);
    }
  };

  const handleRefresh = () => {
    void Promise.all([
      jobsQuery.refetch(),
      candidatesQuery.refetch(),
      ...(selectedJobId ? [rankingQuery.refetch()] : []),
    ]);
  };

  const rankings = rankingQuery.data ?? [];
  const statusBannerText =
    normalizedStatus === "COMPLETED"
      ? "Ranking completed."
      : normalizedStatus === "FAILED"
        ? currentStatus?.error_message || "Ranking generation failed."
        : notice;

  const isErrorBanner =
    normalizedStatus === "FAILED" ||
    generateMutation.isError ||
    generateMutation.data?.success === false;

  const matchedSkills =
    breakdownData?.matched_skills ??
    scoreFromDetail?.matched_skills ??
    skillGapFallbackQuery.data?.matching_skills ??
    [];
  const missingSkills =
    breakdownData?.missing_skills ??
    scoreFromDetail?.missing_skills ??
    skillGapFallbackQuery.data?.missing_skills ??
    [];

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Explainable candidate review
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Candidate Rankings</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Rank applicants for a job opening and inspect component-level XAI score breakdowns.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRefresh}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw size={16} aria-hidden="true" />
          Refresh
        </Button>
      </header>

      <div className="flex flex-col gap-3 border-y border-[hsl(var(--border))] py-4 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
          <span>Job opening</span>
          <Select
            aria-label="Job opening"
            value={selectedJobId}
            onChange={(event) => handleJobChange(event.target.value)}
            options={jobOptions}
            placeholder={jobsQuery.isPending ? "Loading jobs…" : "Select a job"}
            disabled={jobsQuery.isPending || jobsQuery.isError}
          />
        </label>
        {canGenerateRanking && (
          <Button
            type="button"
            onClick={() => void handleGenerateRanking()}
            disabled={!selectedJobId || isGenerating || jobsQuery.isError}
            className="gap-2"
          >
            {isGenerating ? (
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Play size={16} aria-hidden="true" />
            )}
            {isGenerating ? "Generating..." : "Generate ranking"}
          </Button>
        )}
      </div>

      {jobsQuery.isError && (
        <p className="text-sm text-rose-800" role="alert">
          Could not load jobs: {getErrorMessage(jobsQuery.error)}
        </p>
      )}
      {candidatesQuery.isError && (
        <p className="text-sm text-rose-800" role="alert">
          Could not load candidates: {getErrorMessage(candidatesQuery.error)}
        </p>
      )}
      {statusBannerText && (
        <div
          className={`flex items-start gap-2 border-l-4 p-3 text-sm ${
            isErrorBanner
              ? "border-rose-600 bg-rose-50 text-rose-900"
              : "border-sky-600 bg-sky-50 text-sky-900"
          }`}
          role="status"
        >
          <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{statusBannerText}</span>
        </div>
      )}

      {!selectedJobId ? (
        <EmptyState
          className="min-h-64 border-0"
          title="Select a job to view rankings"
          description={
            jobsQuery.data?.length === 0 && !jobsQuery.isPending
              ? "Create a job opening before generating candidate rankings."
              : "Choose a job opening above to display ranked candidates and XAI score breakdowns."
          }
          icon={<Trophy className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        />
      ) : rankingQuery.isPending ? (
        <div
          className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
          role="status"
        >
          <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          Loading rankings
        </div>
      ) : rankingQuery.isError ? (
        <ErrorState
          title="Could not load rankings"
          description={getErrorMessage(rankingQuery.error)}
          onRetry={() => void rankingQuery.refetch()}
        />
      ) : rankings.length === 0 ? (
        <EmptyState
          className="min-h-64 border-0"
          title="No ranking results"
          description={
            canGenerateRanking
              ? "Click Generate ranking to score candidates for this job."
              : "No candidates have been ranked for this job yet."
          }
          icon={<Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        />
      ) : (
        <div className="overflow-hidden border-y border-[hsl(var(--border))]">
          <div className="flex items-center justify-between py-3 text-sm text-[hsl(var(--muted-foreground))]">
            <span>
              {rankings.length} ranked {rankings.length === 1 ? "candidate" : "candidates"}
            </span>
            {normalizedStatus === "COMPLETED" && (
              <span className="text-emerald-800">Updated just now</span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-sm">
              <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="w-20 px-4 py-3 font-semibold">
                    Rank
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Candidate
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Final Score
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Recommendation
                  </th>
                  <th scope="col" className="w-28 px-4 py-3 text-right font-semibold">
                    XAI Breakdown
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {rankings.map((entry: RankingEntry) => {
                  const isExpanded = expandedCandidateId === entry.candidate_id;
                  const candidateLabel =
                    candidateNames.get(entry.candidate_id) ?? entry.candidate_id;

                  return (
                    <Fragment key={entry.candidate_id}>
                      <tr className="hover:bg-[hsl(var(--muted))]/50">
                        <td className="px-4 py-4 font-semibold tabular-nums">
                          {entry.rank !== null ? `#${entry.rank}` : "—"}
                        </td>
                        <td className="px-4 py-4 font-medium">
                          <Link
                            to={`/candidates/${entry.candidate_id}`}
                            className="text-[hsl(var(--foreground))] hover:text-emerald-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {candidateLabel}
                          </Link>
                        </td>
                        <td
                          className={`px-4 py-4 font-semibold tabular-nums ${scoreTone(entry.final_score)}`}
                        >
                          {entry.final_score.toFixed(1)}
                          <span className="ml-0.5 text-xs font-normal text-[hsl(var(--muted-foreground))]">
                            /100
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant={recommendationBadgeVariant(entry.recommendation)}>
                            {entry.recommendation ?? "No recommendation"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCandidateId(isExpanded ? "" : entry.candidate_id)
                            }
                            aria-expanded={isExpanded}
                            aria-label={`${isExpanded ? "Hide" : "Show"} score breakdown for ${candidateLabel}`}
                            className="inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] hover:text-[hsl(var(--foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {isExpanded ? (
                              <>
                                Hide <ChevronUp size={15} aria-hidden="true" />
                              </>
                            ) : (
                              <>
                                Details <ChevronDown size={15} aria-hidden="true" />
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={5} className="bg-[hsl(var(--muted))]/35 px-5 py-5">
                            {breakdownQuery.isPending ? (
                              <div
                                className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
                                role="status"
                              >
                                <LoaderCircle
                                  size={16}
                                  className="animate-spin"
                                  aria-hidden="true"
                                />
                                Loading XAI score breakdown
                              </div>
                            ) : breakdownQuery.isError ? (
                              <p className="text-sm text-rose-800" role="alert">
                                {getErrorMessage(breakdownQuery.error)}
                              </p>
                            ) : breakdownData ? (
                              <div className="space-y-5">
                                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                  {[
                                    {
                                      label: "Skill",
                                      value: breakdownData.skill_score,
                                      variant: "success" as const,
                                    },
                                    {
                                      label: "Experience",
                                      value: breakdownData.experience_score,
                                      variant: "default" as const,
                                    },
                                    {
                                      label: "Education",
                                      value: breakdownData.education_score,
                                      variant: "default" as const,
                                    },
                                    {
                                      label: "Semantic",
                                      value: breakdownData.semantic_score,
                                      variant: "default" as const,
                                    },
                                    {
                                      label: "AI",
                                      value: breakdownData.ai_score,
                                      variant: "default" as const,
                                    },
                                    {
                                      label: "Final Score",
                                      value: breakdownData.final_score,
                                      variant:
                                        breakdownData.final_score >= 75
                                          ? ("success" as const)
                                          : ("warning" as const),
                                    },
                                  ].map((metric) => (
                                    <div key={metric.label} className="space-y-1.5">
                                      <div className="flex items-center justify-between text-xs font-medium">
                                        <span>{metric.label}</span>
                                        <span className="tabular-nums text-[hsl(var(--muted-foreground))]">
                                          {metric.value.toFixed(1)}/100
                                        </span>
                                      </div>
                                      <ProgressBar
                                        label={metric.label}
                                        value={metric.value}
                                        variant={metric.variant}
                                        className="[&>div:first-child]:sr-only"
                                      />
                                    </div>
                                  ))}
                                </div>

                                <div className="grid gap-4 border-t border-[hsl(var(--border))] pt-4 sm:grid-cols-2">
                                  <div>
                                    <h4 className="text-xs font-semibold uppercase text-emerald-800">
                                      Matched Skills
                                    </h4>
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                      {matchedSkills.length > 0 ? (
                                        matchedSkills.map((skill) => (
                                          <Badge key={skill} variant="success">
                                            {skill}
                                          </Badge>
                                        ))
                                      ) : (
                                        <span className="text-xs text-[hsl(var(--muted-foreground))]">
                                          None recorded
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div>
                                    <h4 className="text-xs font-semibold uppercase text-amber-800">
                                      Missing Skills
                                    </h4>
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                      {missingSkills.length > 0 ? (
                                        missingSkills.map((skill) => (
                                          <Badge key={skill} variant="warning">
                                            {skill}
                                          </Badge>
                                        ))
                                      ) : (
                                        <span className="text-xs text-[hsl(var(--muted-foreground))]">
                                          None recorded
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[hsl(var(--border))] pt-3">
                                  <Link
                                    to={`/candidates/${entry.candidate_id}`}
                                    className="text-xs font-semibold text-emerald-700 hover:underline"
                                  >
                                    Open candidate profile
                                  </Link>
                                  <Link
                                    to={`/ai-insights?jobId=${encodeURIComponent(selectedJobId)}&candidateId=${encodeURIComponent(entry.candidate_id)}`}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                                  >
                                    <Sparkles size={13} aria-hidden="true" />
                                    Open AI Insights
                                  </Link>
                                </div>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
