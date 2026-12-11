import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Award,
  Briefcase,
  ExternalLink,
  FileText,
  GraduationCap,
  LoaderCircle,
  Mail,
  Phone,
  Sparkles,
} from "lucide-react";
import toast from "react-hot-toast";
import { Link, useParams } from "react-router-dom";

import { useAuth } from "@/features/auth";
import {
  generateAiInsights,
  getAiJobStatus,
  getAiSummary,
  getCandidateDetail,
  getInterviewQuestions,
  getScoreBreakdown,
  getSkillGap,
  listJobs,
} from "@/shared/api/arasApi";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Badge, type BadgeProps } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/Card";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { Select, type SelectOption } from "@/shared/components/ui/Select";
import {
  ApiError,
  type CandidateResumeSummary,
  type CandidateScoreSummary,
  type InterviewQuestion,
  type Job,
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

function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function isActiveStatus(status: string): boolean {
  return ["PENDING", "QUEUED", "STARTED", "RETRYING"].includes(status.toUpperCase());
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatFileSize(size: number | null): string {
  if (size === null) return "—";
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function recommendationBadgeVariant(value: string | null): BadgeProps["variant"] {
  switch (value?.toLowerCase()) {
    case "highly recommended":
    case "recommended":
      return "success";
    case "consider":
      return "warning";
    case "rejected":
      return "destructive";
    default:
      return "secondary";
  }
}

function parsingBadgeVariant(status: string): BadgeProps["variant"] {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "success";
    case "FAILED":
      return "destructive";
    case "STARTED":
      return "default";
    default:
      return "warning";
  }
}

function difficultyBadgeVariant(difficulty: string): BadgeProps["variant"] {
  switch (difficulty.toLowerCase()) {
    case "easy":
      return "success";
    case "medium":
      return "warning";
    case "hard":
      return "destructive";
    default:
      return "secondary";
  }
}

export function CandidateDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [selectedJobId, setSelectedJobId] = useState("");
  const [aiAsyncJobId, setAiAsyncJobId] = useState("");
  const [aiTrackingKey, setAiTrackingKey] = useState("");
  const [aiTriggerError, setAiTriggerError] = useState("");
  const completedToastJobIdRef = useRef("");

  const canGenerateAi = user?.role === "admin" || user?.role === "recruiter";

  const candidateQuery = useQuery({
    queryKey: ["candidate", id],
    queryFn: () => getCandidateDetail(id!),
    enabled: Boolean(id),
  });

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobs(),
  });

  const candidate = candidateQuery.data;

  const jobOptions = useMemo<SelectOption[]>(() => {
    const map = new Map<string, string>();
    for (const job of jobsQuery.data ?? []) {
      map.set(job.id, `${job.title} · ${job.status}`);
    }
    for (const score of candidate?.scores ?? []) {
      if (!map.has(score.job_id)) {
        map.set(score.job_id, score.job_title ?? `Job ${score.job_id}`);
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [jobsQuery.data, candidate?.scores]);

  const effectiveJobId =
    selectedJobId || candidate?.scores[0]?.job_id || jobOptions[0]?.value || "";

  const matchedScoreSummary = useMemo<CandidateScoreSummary | undefined>(
    () => candidate?.scores.find((score) => score.job_id === effectiveJobId),
    [candidate?.scores, effectiveJobId]
  );

  const breakdownQuery = useQuery({
    queryKey: ["score-breakdown", effectiveJobId, id],
    queryFn: () => getScoreBreakdown(effectiveJobId, id!),
    enabled: Boolean(id && effectiveJobId),
    retry: false,
  });

  const aiSummaryQuery = useQuery({
    queryKey: ["ai-summary", effectiveJobId, id],
    queryFn: () => getAiSummary(id!, effectiveJobId),
    enabled: Boolean(id && effectiveJobId),
    retry: false,
  });

  const skillGapQuery = useQuery({
    queryKey: ["skill-gap", effectiveJobId, id],
    queryFn: () => getSkillGap(id!, effectiveJobId),
    enabled: Boolean(id && effectiveJobId),
    retry: false,
  });

  const interviewQuery = useQuery({
    queryKey: ["interview-questions", effectiveJobId, id],
    queryFn: () => getInterviewQuestions(id!, effectiveJobId),
    enabled: Boolean(id && effectiveJobId),
    retry: false,
  });

  const currentPairKey = id && effectiveJobId ? `${id}:${effectiveJobId}` : "";
  const activeAsyncJobId = aiTrackingKey === currentPairKey ? aiAsyncJobId : "";

  const aiStatusQuery = useQuery({
    queryKey: ["ai-job-status", activeAsyncJobId],
    queryFn: () => getAiJobStatus(activeAsyncJobId),
    enabled: Boolean(activeAsyncJobId),
    refetchInterval: (query) =>
      query.state.data && isActiveStatus(query.state.data.status) ? 2500 : false,
  });

  const generateAiMutation = useMutation({
    mutationFn: ({ candidateId, jobId }: { candidateId: string; jobId: string }) =>
      generateAiInsights(candidateId, jobId),
  });

  const aiJobStatus = aiStatusQuery.data?.status.toUpperCase();
  const isAiPolling = Boolean(activeAsyncJobId && (!aiJobStatus || isActiveStatus(aiJobStatus)));
  const isAiGenerating = generateAiMutation.isPending || isAiPolling;

  useEffect(() => {
    if (!id || !effectiveJobId || !activeAsyncJobId) return;
    if (aiJobStatus === "COMPLETED") {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ai-summary", effectiveJobId, id] }),
        queryClient.invalidateQueries({ queryKey: ["skill-gap", effectiveJobId, id] }),
        queryClient.invalidateQueries({ queryKey: ["interview-questions", effectiveJobId, id] }),
      ]);
      if (completedToastJobIdRef.current !== activeAsyncJobId) {
        completedToastJobIdRef.current = activeAsyncJobId;
        toast.success("AI insights generated.");
      }
    }
  }, [aiJobStatus, activeAsyncJobId, effectiveJobId, id, queryClient]);

  const handleJobChange = (jobId: string) => {
    setSelectedJobId(jobId);
    setAiAsyncJobId("");
    setAiTrackingKey("");
    setAiTriggerError("");
  };

  const handleGenerateInsights = async () => {
    if (!id || !effectiveJobId) return;
    setAiTriggerError("");
    setAiAsyncJobId("");
    setAiTrackingKey(`${id}:${effectiveJobId}`);

    try {
      const response = await generateAiMutation.mutateAsync({
        candidateId: id,
        jobId: effectiveJobId,
      });

      if (response.status.toUpperCase() === "COMPLETED") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["ai-summary", effectiveJobId, id] }),
          queryClient.invalidateQueries({ queryKey: ["skill-gap", effectiveJobId, id] }),
          queryClient.invalidateQueries({ queryKey: ["interview-questions", effectiveJobId, id] }),
        ]);
        toast.success("AI insights are ready.");
      } else {
        setAiAsyncJobId(response.job_id);
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setAiTriggerError(message);
      toast.error(message);
    }
  };

  if (!id) {
    return (
      <ErrorState
        title="Candidate ID missing"
        description="Select a candidate from the directory to view details."
      />
    );
  }

  if (candidateQuery.isPending) {
    return (
      <div
        className="flex min-h-64 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]"
        role="status"
      >
        <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
        Loading candidate profile
      </div>
    );
  }

  if (candidateQuery.isError || !candidate) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4">
        <Link
          to="/candidates"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to Candidate Directory
        </Link>
        <ErrorState
          title="Could not load candidate"
          description={
            candidateQuery.error
              ? getErrorMessage(candidateQuery.error)
              : "Candidate record could not be found."
          }
          onRetry={() => void candidateQuery.refetch()}
        />
      </div>
    );
  }

  const breakdownData = breakdownQuery.data as XAIScoreBreakdown | undefined;
  const resolvedBreakdown = breakdownData
    ? {
        skill_score: breakdownData.skill_score,
        experience_score: breakdownData.experience_score,
        education_score: breakdownData.education_score,
        semantic_score: breakdownData.semantic_score,
        ai_score: breakdownData.ai_score,
        final_score: breakdownData.final_score,
        rank_position: breakdownData.rank_position,
        recommendation: breakdownData.recommendation,
        matched_skills: breakdownData.matched_skills ?? matchedScoreSummary?.matched_skills ?? [],
        missing_skills: breakdownData.missing_skills ?? matchedScoreSummary?.missing_skills ?? [],
      }
    : matchedScoreSummary
      ? {
          skill_score: matchedScoreSummary.skill_score ?? 0,
          experience_score: matchedScoreSummary.experience_score ?? 0,
          education_score: matchedScoreSummary.education_score ?? 0,
          semantic_score: matchedScoreSummary.semantic_score ?? 0,
          ai_score: matchedScoreSummary.ai_score ?? 0,
          final_score: matchedScoreSummary.final_score ?? 0,
          rank_position: matchedScoreSummary.rank_position ?? 0,
          recommendation: matchedScoreSummary.recommendation,
          matched_skills: matchedScoreSummary.matched_skills ?? [],
          missing_skills: matchedScoreSummary.missing_skills ?? [],
        }
      : null;

  const selectedJob: Job | undefined = jobsQuery.data?.find((job) => job.id === effectiveJobId);

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/candidates"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Candidate Directory
        </Link>
        <span className="text-xs text-[hsl(var(--muted-foreground))]">
          Profile added {formatDate(candidate.created_at)}
        </span>
      </div>

      <Card>
        <CardHeader className="border-b border-[hsl(var(--border))] pb-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                Candidate profile
              </p>
              <CardTitle className="mt-1 text-3xl">{candidate.full_name}</CardTitle>
              <CardDescription className="mt-2 flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <Mail size={14} aria-hidden="true" />
                  {candidate.email ?? "Email not provided"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone size={14} aria-hidden="true" />
                  {candidate.phone ?? "Phone not provided"}
                </span>
                {isSafeExternalUrl(candidate.linkedin_url) && (
                  <a
                    href={candidate.linkedin_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
                  >
                    LinkedIn profile
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                )}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="rounded-md border border-[hsl(var(--border))] px-3 py-2 text-sm">
                <p className="flex items-center gap-1.5 text-xs text-[hsl(var(--muted-foreground))]">
                  <Briefcase size={13} aria-hidden="true" />
                  Experience
                </p>
                <p className="mt-0.5 font-semibold">
                  {candidate.experience_years !== null
                    ? `${candidate.experience_years} ${candidate.experience_years === 1 ? "year" : "years"}`
                    : "Not specified"}
                </p>
              </div>
              <div className="rounded-md border border-[hsl(var(--border))] px-3 py-2 text-sm">
                <p className="flex items-center gap-1.5 text-xs text-[hsl(var(--muted-foreground))]">
                  <GraduationCap size={13} aria-hidden="true" />
                  Education
                </p>
                <p className="mt-0.5 font-semibold">{candidate.education ?? "Not specified"}</p>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-6 pt-6 lg:grid-cols-2">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[hsl(var(--muted-foreground))]">
              Extracted Skills
            </h2>
            {candidate.skills.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {candidate.skills.map((skill) => (
                  <Badge key={skill} variant="secondary">
                    {skill}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
                No extracted skills recorded yet.
              </p>
            )}
          </div>

          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[hsl(var(--muted-foreground))]">
              Uploaded Resumes
            </h2>
            {candidate.resumes.length > 0 ? (
              <ul className="mt-3 divide-y divide-[hsl(var(--border))] rounded-md border border-[hsl(var(--border))]">
                {candidate.resumes.map((resume: CandidateResumeSummary) => (
                  <li
                    key={resume.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText
                        size={15}
                        className="shrink-0 text-[hsl(var(--muted-foreground))]"
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium" title={resume.file_name}>
                        {resume.file_name}
                      </span>
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">
                        {formatFileSize(resume.file_size)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">
                        {formatDate(resume.uploaded_at)}
                      </span>
                      <Badge variant={parsingBadgeVariant(resume.parsing_status)}>
                        {resume.parsing_status}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
                No resumes uploaded for this candidate.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Award size={19} className="text-emerald-700" aria-hidden="true" />
            Recorded Job Scores
          </CardTitle>
          <CardDescription>
            Historical ranking results across jobs. Select a row to inspect full breakdown and AI insights.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {candidate.scores.length === 0 ? (
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              No job scores recorded for this candidate yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-[hsl(var(--border))]">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="border-b border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Job
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Rank
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Final Score
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Recommendation
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--border))]">
                  {candidate.scores.map((score) => {
                    const isSelected = score.job_id === effectiveJobId;
                    return (
                      <tr
                        key={score.id}
                        className={
                          isSelected
                            ? "bg-emerald-50/50"
                            : "hover:bg-[hsl(var(--muted))]/40"
                        }
                      >
                        <td className="px-4 py-3 font-medium">
                          {score.job_title ?? score.job_id}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {score.rank_position !== null ? `#${score.rank_position}` : "—"}
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums">
                          {score.final_score !== null ? `${score.final_score.toFixed(1)}/100` : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={recommendationBadgeVariant(score.recommendation)}>
                            {score.recommendation ?? "Unrated"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant={isSelected ? "default" : "outline"}
                            onClick={() => handleJobChange(score.job_id)}
                          >
                            {isSelected ? "Selected" : "Inspect"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[hsl(var(--border))] pb-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <CardTitle className="text-xl">Job Evaluation &amp; AI Insights</CardTitle>
              <CardDescription className="mt-1">
                View XAI score breakdown, candidate summary, skill gap analysis, and tailored interview questions.
              </CardDescription>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="block min-w-[240px] space-y-1 text-sm font-medium">
                <span>Evaluate against job</span>
                <Select
                  aria-label="Evaluate against job"
                  value={effectiveJobId}
                  onChange={(event) => handleJobChange(event.target.value)}
                  options={jobOptions}
                  placeholder={jobsQuery.isPending ? "Loading jobs…" : "Select a job"}
                  disabled={jobOptions.length === 0}
                />
              </label>
              {canGenerateAi && (
                <Button
                  type="button"
                  onClick={() => void handleGenerateInsights()}
                  disabled={!effectiveJobId || isAiGenerating}
                  className="gap-2"
                >
                  {isAiGenerating ? (
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles size={16} aria-hidden="true" />
                  )}
                  {isAiGenerating
                    ? "Generating AI insights..."
                    : aiSummaryQuery.data
                      ? "Regenerate AI insights"
                      : "Generate AI insights"}
                </Button>
              )}
            </div>
          </div>

          {aiTriggerError && (
            <p
              className="mt-3 border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              role="alert"
            >
              {aiTriggerError}
            </p>
          )}
          {aiJobStatus === "FAILED" && (
            <p
              className="mt-3 border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              role="alert"
            >
              {aiStatusQuery.data?.error_message || "AI insight generation failed."}
            </p>
          )}
          {isAiPolling && (
            <p
              className="mt-3 inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              Polling AI generation job ({aiStatusQuery.data?.status ?? "QUEUED"})...
            </p>
          )}
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          {!effectiveJobId ? (
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Select a job opening above to inspect score breakdown and AI insights.
            </p>
          ) : (
            <>
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">
                    Score Breakdown{selectedJob ? ` — ${selectedJob.title}` : ""}
                  </h3>
                  {resolvedBreakdown?.recommendation && (
                    <Badge variant={recommendationBadgeVariant(resolvedBreakdown.recommendation)}>
                      {resolvedBreakdown.recommendation}
                    </Badge>
                  )}
                </div>

                {breakdownQuery.isPending && !resolvedBreakdown ? (
                  <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status">
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                    Loading score breakdown
                  </div>
                ) : breakdownQuery.isError && !isNotFoundError(breakdownQuery.error) && !resolvedBreakdown ? (
                  <p className="text-sm text-rose-800" role="alert">
                    {getErrorMessage(breakdownQuery.error)}
                  </p>
                ) : resolvedBreakdown ? (
                  <div className="space-y-4 rounded-md border border-[hsl(var(--border))] p-4">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {[
                        {
                          label: "Skill Match",
                          value: resolvedBreakdown.skill_score,
                          variant: "success" as const,
                        },
                        {
                          label: "Experience",
                          value: resolvedBreakdown.experience_score,
                          variant: "default" as const,
                        },
                        {
                          label: "Education",
                          value: resolvedBreakdown.education_score,
                          variant: "default" as const,
                        },
                        {
                          label: "Semantic Fit",
                          value: resolvedBreakdown.semantic_score,
                          variant: "default" as const,
                        },
                        {
                          label: "AI Evaluation",
                          value: resolvedBreakdown.ai_score,
                          variant: "default" as const,
                        },
                        {
                          label: `Final Score (Rank #${resolvedBreakdown.rank_position || "—"})`,
                          value: resolvedBreakdown.final_score,
                          variant:
                            resolvedBreakdown.final_score >= 75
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

                    {(resolvedBreakdown.matched_skills.length > 0 ||
                      resolvedBreakdown.missing_skills.length > 0) && (
                      <div className="grid gap-4 border-t border-[hsl(var(--border))] pt-4 sm:grid-cols-2">
                        <div>
                          <p className="text-xs font-semibold uppercase text-emerald-800">
                            Matched Skills
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {resolvedBreakdown.matched_skills.length > 0 ? (
                              resolvedBreakdown.matched_skills.map((skill) => (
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
                          <p className="text-xs font-semibold uppercase text-amber-800">
                            Missing Skills
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {resolvedBreakdown.missing_skills.length > 0 ? (
                              resolvedBreakdown.missing_skills.map((skill) => (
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
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    No score breakdown recorded for this job yet.
                  </p>
                )}
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <section className="space-y-3 rounded-md border border-[hsl(var(--border))] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold">AI Candidate Summary</h3>
                    {aiSummaryQuery.data && (
                      <Badge variant={recommendationBadgeVariant(aiSummaryQuery.data.recommendation)}>
                        {aiSummaryQuery.data.recommendation}
                      </Badge>
                    )}
                  </div>

                  {aiSummaryQuery.isPending ? (
                    <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status">
                      <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                      Loading AI summary
                    </div>
                  ) : aiSummaryQuery.isError ? (
                    isNotFoundError(aiSummaryQuery.error) ? (
                      <p className="text-sm text-[hsl(var(--muted-foreground))]">
                        No AI summary generated for this candidate and job yet.
                      </p>
                    ) : (
                      <p className="text-sm text-rose-800" role="alert">
                        {getErrorMessage(aiSummaryQuery.error)}
                      </p>
                    )
                  ) : aiSummaryQuery.data ? (
                    <div className="space-y-4">
                      {aiSummaryQuery.data.is_fallback && (
                        <Badge variant="warning">Fallback summary generated</Badge>
                      )}
                      <p className="text-sm leading-6">{aiSummaryQuery.data.summary_text}</p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <h4 className="text-xs font-semibold uppercase text-emerald-800">
                            Strengths
                          </h4>
                          {aiSummaryQuery.data.strengths.length > 0 ? (
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                              {aiSummaryQuery.data.strengths.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
                              None listed
                            </p>
                          )}
                        </div>
                        <div>
                          <h4 className="text-xs font-semibold uppercase text-rose-800">
                            Weaknesses
                          </h4>
                          {aiSummaryQuery.data.weaknesses.length > 0 ? (
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                              {aiSummaryQuery.data.weaknesses.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
                              None listed
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>

                <section className="space-y-3 rounded-md border border-[hsl(var(--border))] p-4">
                  <h3 className="text-base font-semibold">Skill Gap Analysis</h3>
                  {skillGapQuery.isPending ? (
                    <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status">
                      <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                      Loading skill gap
                    </div>
                  ) : skillGapQuery.isError ? (
                    isNotFoundError(skillGapQuery.error) ? (
                      <p className="text-sm text-[hsl(var(--muted-foreground))]">
                        Skill gap data is not available yet for this candidate and job.
                      </p>
                    ) : (
                      <p className="text-sm text-rose-800" role="alert">
                        {getErrorMessage(skillGapQuery.error)}
                      </p>
                    )
                  ) : skillGapQuery.data ? (
                    <div className="space-y-4">
                      <ProgressBar
                        label="Required skills matched"
                        value={skillGapQuery.data.match_percentage}
                        showValue
                        variant={
                          skillGapQuery.data.match_percentage >= 70 ? "success" : "warning"
                        }
                      />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <h4 className="text-xs font-semibold uppercase text-emerald-800">
                            Matching Skills
                          </h4>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {skillGapQuery.data.matching_skills.length > 0 ? (
                              skillGapQuery.data.matching_skills.map((skill) => (
                                <Badge key={skill} variant="success">
                                  {skill}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-xs text-[hsl(var(--muted-foreground))]">
                                None
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <h4 className="text-xs font-semibold uppercase text-amber-800">
                            Missing Skills
                          </h4>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {skillGapQuery.data.missing_skills.length > 0 ? (
                              skillGapQuery.data.missing_skills.map((skill) => (
                                <Badge key={skill} variant="warning">
                                  {skill}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-xs text-[hsl(var(--muted-foreground))]">
                                None
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>

              <section className="space-y-3 rounded-md border border-[hsl(var(--border))] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">Interview Questions</h3>
                  {interviewQuery.data?.is_fallback && (
                    <Badge variant="warning">Fallback questions</Badge>
                  )}
                </div>

                {interviewQuery.isPending ? (
                  <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status">
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    Loading interview questions
                  </div>
                ) : interviewQuery.isError ? (
                  isNotFoundError(interviewQuery.error) ? (
                    <p className="text-sm text-[hsl(var(--muted-foreground))]">
                      No interview questions generated for this candidate and job yet.
                    </p>
                  ) : (
                    <p className="text-sm text-rose-800" role="alert">
                      {getErrorMessage(interviewQuery.error)}
                    </p>
                  )
                ) : interviewQuery.data?.questions.length ? (
                  <ol className="space-y-3">
                    {interviewQuery.data.questions.map(
                      (question: InterviewQuestion, index: number) => (
                        <li
                          key={`${index}-${question.expected_skill}`}
                          className="rounded-md border border-[hsl(var(--border))] p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-sm font-medium leading-6">{question.question}</p>
                            <Badge variant={difficultyBadgeVariant(question.difficulty)}>
                              {question.difficulty}
                            </Badge>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]">
                            <Badge variant="outline">{question.category}</Badge>
                            <span>Expected skill: {question.expected_skill}</span>
                          </div>
                        </li>
                      )
                    )}
                  </ol>
                ) : (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    No interview questions available.
                  </p>
                )}
              </section>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
