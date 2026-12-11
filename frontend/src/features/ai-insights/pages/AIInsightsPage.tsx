import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BrainCircuit,
  LoaderCircle,
  MessageSquareText,
  Sparkles,
  Target,
} from "lucide-react";
import toast from "react-hot-toast";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "@/features/auth";
import {
  generateAiInsights,
  getAiJobStatus,
  getAiSummary,
  getInterviewQuestions,
  getSkillGap,
  listCandidates,
  listJobs,
} from "@/shared/api/arasApi";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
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
import { ApiError, type InterviewQuestion } from "@/shared/types";

const PREFERRED_CATEGORY_ORDER = ["Technical", "Behavioral", "Architecture"];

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

function recommendationBadgeVariant(value: string | null | undefined): BadgeProps["variant"] {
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

function normalizeCategory(rawCategory: string): string {
  const trimmed = rawCategory.trim();
  if (!trimmed) return "General";
  const matchedPreferred = PREFERRED_CATEGORY_ORDER.find(
    (category) => category.toLowerCase() === trimmed.toLowerCase()
  );
  return matchedPreferred ?? trimmed;
}

export function AIInsightsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();

  const [selectedJobId, setSelectedJobId] = useState(() => searchParams.get("jobId") ?? "");
  const [selectedCandidateId, setSelectedCandidateId] = useState(
    () => searchParams.get("candidateId") ?? ""
  );
  const [aiAsyncJobId, setAiAsyncJobId] = useState("");
  const [trackingPairKey, setTrackingPairKey] = useState("");
  const [triggerError, setTriggerError] = useState("");
  const handledNotificationJobIdRef = useRef("");

  const canGenerateAi = user?.role === "admin" || user?.role === "recruiter";

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobs(),
  });

  const candidatesQuery = useQuery({
    queryKey: ["candidates"],
    queryFn: () => listCandidates(),
  });

  const hasPairSelected = Boolean(selectedJobId && selectedCandidateId);
  const currentPairKey = hasPairSelected ? `${selectedCandidateId}:${selectedJobId}` : "";
  const activeAsyncJobId = trackingPairKey === currentPairKey ? aiAsyncJobId : "";

  const aiSummaryQuery = useQuery({
    queryKey: ["ai-summary", selectedJobId, selectedCandidateId],
    queryFn: () => getAiSummary(selectedCandidateId, selectedJobId),
    enabled: hasPairSelected,
    retry: false,
  });

  const skillGapQuery = useQuery({
    queryKey: ["skill-gap", selectedJobId, selectedCandidateId],
    queryFn: () => getSkillGap(selectedCandidateId, selectedJobId),
    enabled: hasPairSelected,
    retry: false,
  });

  const interviewQuery = useQuery({
    queryKey: ["interview-questions", selectedJobId, selectedCandidateId],
    queryFn: () => getInterviewQuestions(selectedCandidateId, selectedJobId),
    enabled: hasPairSelected,
    retry: false,
  });

  const aiStatusQuery = useQuery({
    queryKey: ["ai-job-status", activeAsyncJobId],
    queryFn: () => getAiJobStatus(activeAsyncJobId),
    enabled: Boolean(activeAsyncJobId),
    refetchInterval: (query) =>
      query.state.data && isActiveStatus(query.state.data.status) ? 2500 : false,
  });

  const generateMutation = useMutation({
    mutationFn: ({ candidateId, jobId }: { candidateId: string; jobId: string }) =>
      generateAiInsights(candidateId, jobId),
  });

  const aiJobStatus = aiStatusQuery.data?.status.toUpperCase();
  const isPolling = Boolean(activeAsyncJobId && (!aiJobStatus || isActiveStatus(aiJobStatus)));
  const isGenerating = generateMutation.isPending || isPolling;

  useEffect(() => {
    if (
      !activeAsyncJobId ||
      !aiJobStatus ||
      handledNotificationJobIdRef.current === activeAsyncJobId
    ) {
      return;
    }
    if (aiJobStatus === "COMPLETED") {
      handledNotificationJobIdRef.current = activeAsyncJobId;
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["ai-summary", selectedJobId, selectedCandidateId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["skill-gap", selectedJobId, selectedCandidateId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["interview-questions", selectedJobId, selectedCandidateId],
        }),
      ]);
      toast.success("AI insights generated.");
    } else if (aiJobStatus === "FAILED") {
      handledNotificationJobIdRef.current = activeAsyncJobId;
      toast.error(aiStatusQuery.data?.error_message || "AI insight generation failed.");
    }
  }, [
    activeAsyncJobId,
    aiJobStatus,
    aiStatusQuery.data?.error_message,
    queryClient,
    selectedCandidateId,
    selectedJobId,
  ]);

  const jobOptions = useMemo<SelectOption[]>(
    () =>
      (jobsQuery.data ?? []).map((job) => ({
        value: job.id,
        label: `${job.title} · ${job.status}`,
      })),
    [jobsQuery.data]
  );

  const candidateOptions = useMemo<SelectOption[]>(
    () =>
      (candidatesQuery.data ?? []).map((candidate) => ({
        value: candidate.id,
        label: candidate.email
          ? `${candidate.full_name} · ${candidate.email}`
          : candidate.full_name,
      })),
    [candidatesQuery.data]
  );

  const categorizedQuestions = useMemo(() => {
    const groups = new Map<string, InterviewQuestion[]>();
    for (const question of interviewQuery.data?.questions ?? []) {
      const category = normalizeCategory(question.category);
      const list = groups.get(category) ?? [];
      list.push(question);
      groups.set(category, list);
    }

    const orderedEntries: Array<[string, InterviewQuestion[]]> = [];
    for (const preferred of PREFERRED_CATEGORY_ORDER) {
      const items = groups.get(preferred);
      if (items && items.length > 0) {
        orderedEntries.push([preferred, items]);
        groups.delete(preferred);
      }
    }
    for (const [category, items] of groups.entries()) {
      orderedEntries.push([category, items]);
    }
    return orderedEntries;
  }, [interviewQuery.data?.questions]);

  const handleSelectionChange = (jobId: string, candidateId: string) => {
    setSelectedJobId(jobId);
    setSelectedCandidateId(candidateId);
    setAiAsyncJobId("");
    setTrackingPairKey("");
    setTriggerError("");
    handledNotificationJobIdRef.current = "";
  };

  const handleGenerate = async () => {
    if (!selectedJobId || !selectedCandidateId) return;
    setTriggerError("");
    setAiAsyncJobId("");
    setTrackingPairKey(`${selectedCandidateId}:${selectedJobId}`);
    handledNotificationJobIdRef.current = "";

    try {
      const response = await generateMutation.mutateAsync({
        candidateId: selectedCandidateId,
        jobId: selectedJobId,
      });

      if (response.status.toUpperCase() === "COMPLETED") {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["ai-summary", selectedJobId, selectedCandidateId],
          }),
          queryClient.invalidateQueries({
            queryKey: ["skill-gap", selectedJobId, selectedCandidateId],
          }),
          queryClient.invalidateQueries({
            queryKey: ["interview-questions", selectedJobId, selectedCandidateId],
          }),
        ]);
        toast.success("AI insights are ready.");
      } else {
        setAiAsyncJobId(response.job_id);
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setTriggerError(message);
      toast.error(message);
    }
  };

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Decision intelligence
          </p>
          <h1 className="mt-1 text-3xl font-semibold">AI Insights</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Review AI candidate summaries, skill gap breakdowns, and tailored interview questions.
          </p>
        </div>
      </header>

      <div className="grid gap-4 border-y border-[hsl(var(--border))] py-4 md:grid-cols-12 md:items-end">
        <label className="block space-y-1.5 text-sm font-medium md:col-span-4">
          <span>Job opening</span>
          <Select
            aria-label="Job opening"
            value={selectedJobId}
            onChange={(event) => handleSelectionChange(event.target.value, selectedCandidateId)}
            options={jobOptions}
            placeholder={jobsQuery.isPending ? "Loading jobs…" : "Select a job"}
            disabled={jobsQuery.isPending || jobsQuery.isError}
          />
        </label>

        <label className="block space-y-1.5 text-sm font-medium md:col-span-5">
          <span>Candidate</span>
          <Select
            aria-label="Candidate"
            value={selectedCandidateId}
            onChange={(event) => handleSelectionChange(selectedJobId, event.target.value)}
            options={candidateOptions}
            placeholder={candidatesQuery.isPending ? "Loading candidates…" : "Select a candidate"}
            disabled={candidatesQuery.isPending || candidatesQuery.isError}
          />
        </label>

        <div className="flex justify-end md:col-span-3">
          {canGenerateAi && (
            <Button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={!hasPairSelected || isGenerating}
              className="w-full gap-2 md:w-auto"
            >
              {isGenerating ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={16} aria-hidden="true" />
              )}
              {isGenerating
                ? "Generating..."
                : aiSummaryQuery.data
                  ? "Regenerate AI insights"
                  : "Generate AI insights"}
            </Button>
          )}
        </div>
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
      {triggerError && (
        <p
          className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
          role="alert"
        >
          {triggerError}
        </p>
      )}
      {aiJobStatus === "FAILED" && (
        <p
          className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
          role="alert"
        >
          {aiStatusQuery.data?.error_message || "AI insight generation failed."}
        </p>
      )}
      {isPolling && (
        <div
          className="flex items-center gap-2 border-l-4 border-sky-600 bg-sky-50 p-3 text-sm text-sky-900"
          role="status"
        >
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          <span>
            Generating AI insights ({aiStatusQuery.data?.status ?? "QUEUED"})...
          </span>
        </div>
      )}

      {!hasPairSelected ? (
        <EmptyState
          className="min-h-64 border-0"
          title="Select a job and a candidate"
          description="Choose both a job opening and a candidate above to inspect or generate AI insights."
          icon={<BrainCircuit className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-xl">
                    <Sparkles size={19} className="text-emerald-700" aria-hidden="true" />
                    AI Candidate Summary
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Synthesized strengths, areas of concern, and overall hiring recommendation.
                  </CardDescription>
                </div>
                {aiSummaryQuery.data && (
                  <Badge variant={recommendationBadgeVariant(aiSummaryQuery.data.recommendation)}>
                    {aiSummaryQuery.data.recommendation}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {aiSummaryQuery.isPending ? (
                <div
                  className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
                  role="status"
                >
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Loading AI candidate summary
                </div>
              ) : aiSummaryQuery.isError ? (
                isNotFoundError(aiSummaryQuery.error) ? (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    No AI summary has been generated for this candidate and job yet.
                  </p>
                ) : (
                  <p className="text-sm text-rose-800" role="alert">
                    {getErrorMessage(aiSummaryQuery.error)}
                  </p>
                )
              ) : aiSummaryQuery.data ? (
                <div className="space-y-4">
                  {aiSummaryQuery.data.is_fallback && (
                    <div
                      className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                      role="status"
                    >
                      <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                      <span>
                        Fallback notice: Summary was generated using deterministic rules while the AI provider was unavailable.
                      </span>
                    </div>
                  )}

                  <p className="text-sm leading-6 text-[hsl(var(--foreground))]">
                    {aiSummaryQuery.data.summary_text}
                  </p>

                  <div className="grid gap-6 border-t border-[hsl(var(--border))] pt-4 md:grid-cols-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                        Strengths
                      </h3>
                      {aiSummaryQuery.data.strengths.length > 0 ? (
                        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
                          {aiSummaryQuery.data.strengths.map((strength) => (
                            <li key={strength}>{strength}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
                          No strengths listed.
                        </p>
                      )}
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-800">
                        Weaknesses
                      </h3>
                      {aiSummaryQuery.data.weaknesses.length > 0 ? (
                        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
                          {aiSummaryQuery.data.weaknesses.map((weakness) => (
                            <li key={weakness}>{weakness}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
                          No weaknesses listed.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Target size={19} className="text-emerald-700" aria-hidden="true" />
                Skill Gap Analysis
              </CardTitle>
              <CardDescription>
                Required job skills matched against extracted candidate skills.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {skillGapQuery.isPending ? (
                <div
                  className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
                  role="status"
                >
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Loading skill gap analysis
                </div>
              ) : skillGapQuery.isError ? (
                isNotFoundError(skillGapQuery.error) ? (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    Skill gap analysis is not available yet for this candidate and job.
                  </p>
                ) : (
                  <p className="text-sm text-rose-800" role="alert">
                    {getErrorMessage(skillGapQuery.error)}
                  </p>
                )
              ) : skillGapQuery.data ? (
                <div className="space-y-5">
                  <ProgressBar
                    label="Required skills matched"
                    value={skillGapQuery.data.match_percentage}
                    showValue
                    size="lg"
                    variant={
                      skillGapQuery.data.match_percentage >= 70
                        ? "success"
                        : skillGapQuery.data.match_percentage >= 40
                          ? "warning"
                          : "destructive"
                    }
                  />

                  <div className="grid gap-6 md:grid-cols-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                        Matching Skills ({skillGapQuery.data.matching_skills.length})
                      </h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {skillGapQuery.data.matching_skills.length > 0 ? (
                          skillGapQuery.data.matching_skills.map((skill) => (
                            <Badge key={skill} variant="success">
                              {skill}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-sm text-[hsl(var(--muted-foreground))]">
                            No matching skills identified.
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                        Missing Skills ({skillGapQuery.data.missing_skills.length})
                      </h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {skillGapQuery.data.missing_skills.length > 0 ? (
                          skillGapQuery.data.missing_skills.map((skill) => (
                            <Badge key={skill} variant="warning">
                              {skill}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-sm text-[hsl(var(--muted-foreground))]">
                            No missing skills identified.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-xl">
                    <MessageSquareText
                      size={19}
                      className="text-emerald-700"
                      aria-hidden="true"
                    />
                    Interview Questions
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Structured interview prompts grouped by assessment category and difficulty.
                  </CardDescription>
                </div>
                {interviewQuery.data?.is_fallback && (
                  <Badge variant="warning">Fallback questions</Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {interviewQuery.isPending ? (
                <div
                  className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
                  role="status"
                >
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Loading interview questions
                </div>
              ) : interviewQuery.isError ? (
                isNotFoundError(interviewQuery.error) ? (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    No interview questions have been generated for this candidate and job yet.
                  </p>
                ) : (
                  <p className="text-sm text-rose-800" role="alert">
                    {getErrorMessage(interviewQuery.error)}
                  </p>
                )
              ) : categorizedQuestions.length === 0 ? (
                <p className="text-sm text-[hsl(var(--muted-foreground))]">
                  No interview questions available.
                </p>
              ) : (
                <div className="space-y-6">
                  {categorizedQuestions.map(([category, questions]) => (
                    <section key={category} className="space-y-3">
                      <div className="flex items-center justify-between border-b border-[hsl(var(--border))] pb-2">
                        <h3 className="text-sm font-semibold uppercase tracking-wide text-[hsl(var(--muted-foreground))]">
                          {category}
                        </h3>
                        <Badge variant="outline">
                          {questions.length} {questions.length === 1 ? "question" : "questions"}
                        </Badge>
                      </div>
                      <ol className="space-y-3">
                        {questions.map((item, index) => (
                          <li
                            key={`${category}-${index}-${item.expected_skill}`}
                            className="rounded-md border border-[hsl(var(--border))] p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <p className="text-sm font-medium leading-6">{item.question}</p>
                              <Badge variant={difficultyBadgeVariant(item.difficulty)}>
                                {item.difficulty}
                              </Badge>
                            </div>
                            <p className="mt-2 text-xs text-[hsl(var(--muted-foreground))]">
                              Expected skill:{" "}
                              <span className="font-medium text-[hsl(var(--foreground))]">
                                {item.expected_skill}
                              </span>
                            </p>
                          </li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
