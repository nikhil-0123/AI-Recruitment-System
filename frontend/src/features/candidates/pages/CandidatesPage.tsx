import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, ChevronUp, CircleHelp, LoaderCircle, Play, RefreshCw, Sparkles, Users } from "lucide-react";

import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import {
  generateRanking,
  generateAiInsights,
  getAiJobStatus,
  getAiSummary,
  getInterviewQuestions,
  getRankingStatus,
  getRankings,
  getSkillGap,
  getScoreBreakdown,
  listCandidates,
  listJobs,
  type AsyncJobStatus,
  type InterviewQuestion,
  type Candidate,
  type RankingEntry,
  type ScoreBreakdown,
} from "../api/candidatesService";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function isActive(status: string): boolean {
  return ["PENDING", "QUEUED", "STARTED", "RETRYING"].includes(status.toUpperCase());
}

function scoreColor(score: number): string {
  if (score >= 75) return "text-emerald-800";
  if (score >= 50) return "text-amber-800";
  return "text-slate-700";
}

function recommendationStyle(value: string | null): string {
  switch (value?.toLowerCase()) {
    case "highly recommended":
    case "recommended":
      return "bg-emerald-50 text-emerald-800";
    case "consider":
      return "bg-amber-50 text-amber-800";
    case "rejected":
      return "bg-rose-50 text-rose-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function ScoreDetails({ breakdown }: { breakdown: ScoreBreakdown }) {
  const scores = [
    ["Skills", breakdown.skill_score],
    ["Experience", breakdown.experience_score],
    ["Education", breakdown.education_score],
    ["Semantic", breakdown.semantic_score],
    ["AI", breakdown.ai_score],
  ] as const;

  return (
    <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {scores.map(([label, value]) => (
        <div key={label} className="border-l-2 border-[hsl(var(--border))] pl-3">
          <dt className="text-xs text-[hsl(var(--muted-foreground))]">{label}</dt>
          <dd className={`mt-1 text-lg font-semibold tabular-nums ${scoreColor(value)}`}>{value.toFixed(1)}<span className="ml-0.5 text-xs font-normal">/100</span></dd>
        </div>
      ))}
      <div className="border-l-2 border-emerald-600 pl-3">
        <dt className="text-xs text-[hsl(var(--muted-foreground))]">Overall</dt>
        <dd className={`mt-1 text-lg font-semibold tabular-nums ${scoreColor(breakdown.final_score)}`}>{breakdown.final_score.toFixed(1)}<span className="ml-0.5 text-xs font-normal">/100</span></dd>
      </div>
    </dl>
  );
}

export function CandidatesPage() {
  const queryClient = useQueryClient();
  const [selectedJobId, setSelectedJobId] = useState("");
  const [asyncJobId, setAsyncJobId] = useState("");
  const [expandedCandidateId, setExpandedCandidateId] = useState("");
  const [notice, setNotice] = useState("");
  const [aiCandidateId, setAiCandidateId] = useState("");
  const [aiAsyncJobId, setAiAsyncJobId] = useState("");
  const [aiReady, setAiReady] = useState(false);
  const [aiError, setAiError] = useState("");

  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: listJobs });
  const candidatesQuery = useQuery({ queryKey: ["candidates"], queryFn: listCandidates });
  const rankingQuery = useQuery({
    queryKey: ["rankings", selectedJobId],
    queryFn: () => getRankings(selectedJobId),
    enabled: Boolean(selectedJobId),
  });
  const statusQuery = useQuery({
    queryKey: ["ranking-status", asyncJobId],
    queryFn: () => getRankingStatus(asyncJobId),
    enabled: Boolean(asyncJobId),
    refetchInterval: (query) => query.state.data && isActive(query.state.data.status) ? 2500 : false,
  });
  const breakdownQuery = useQuery({
    queryKey: ["score-breakdown", selectedJobId, expandedCandidateId],
    queryFn: () => getScoreBreakdown(selectedJobId, expandedCandidateId),
    enabled: Boolean(selectedJobId && expandedCandidateId),
  });
  const aiGenerationMutation = useMutation({
    mutationFn: ({ candidateId, jobId }: { candidateId: string; jobId: string }) => generateAiInsights(candidateId, jobId),
  });
  const aiStatusQuery = useQuery({
    queryKey: ["ai-job-status", aiAsyncJobId],
    queryFn: () => getAiJobStatus(aiAsyncJobId),
    enabled: Boolean(aiAsyncJobId && aiCandidateId === expandedCandidateId),
    refetchInterval: (query) => query.state.data && isActive(query.state.data.status) ? 2500 : false,
  });
  const hasAiResults = aiCandidateId === expandedCandidateId && (
    aiReady || aiStatusQuery.data?.status.toUpperCase() === "COMPLETED"
  );
  const aiSummaryQuery = useQuery({
    queryKey: ["ai-summary", selectedJobId, expandedCandidateId],
    queryFn: () => getAiSummary(expandedCandidateId, selectedJobId),
    enabled: Boolean(hasAiResults && selectedJobId && expandedCandidateId),
  });
  const skillGapQuery = useQuery({
    queryKey: ["skill-gap", selectedJobId, expandedCandidateId],
    queryFn: () => getSkillGap(expandedCandidateId, selectedJobId),
    enabled: Boolean(hasAiResults && selectedJobId && expandedCandidateId),
  });
  const interviewQuery = useQuery({
    queryKey: ["interview-questions", selectedJobId, expandedCandidateId],
    queryFn: () => getInterviewQuestions(expandedCandidateId, selectedJobId),
    enabled: Boolean(hasAiResults && selectedJobId && expandedCandidateId),
  });

  const generateMutation = useMutation({
    mutationFn: generateRanking,
    onSuccess: (response) => {
      setNotice(response.success ? "Ranking has been queued." : response.message);
      setAsyncJobId(response.success ? response.data.job_id : "");
      if (!response.success) queryClient.invalidateQueries({ queryKey: ["rankings", selectedJobId] });
    },
  });

  const candidateNames = useMemo(
    () => new Map((candidatesQuery.data ?? []).map((candidate: Candidate) => [candidate.id, candidate.full_name])),
    [candidatesQuery.data],
  );
  const rankings = rankingQuery.data ?? [];
  const currentStatus: AsyncJobStatus | undefined = statusQuery.data;
  const isGenerating = Boolean(currentStatus && isActive(currentStatus.status)) || generateMutation.isPending;
  const statusNotice = currentStatus?.status.toUpperCase() === "COMPLETED"
    ? "Ranking completed."
    : currentStatus?.status.toUpperCase() === "FAILED"
      ? currentStatus.error_message || "Ranking generation failed."
      : notice;
  const aiStatus = aiStatusQuery.data?.status.toUpperCase();
  const isAiGenerating = aiGenerationMutation.isPending || Boolean(aiStatus && isActive(aiStatus));

  useEffect(() => {
    if (aiStatus === "COMPLETED") {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ai-summary", selectedJobId, aiCandidateId] }),
        queryClient.invalidateQueries({ queryKey: ["skill-gap", selectedJobId, aiCandidateId] }),
        queryClient.invalidateQueries({ queryKey: ["interview-questions", selectedJobId, aiCandidateId] }),
      ]);
    }
  }, [aiStatus, aiCandidateId, selectedJobId, queryClient]);

  useEffect(() => { 
    if (currentStatus?.status.toUpperCase() === "COMPLETED") {
      void queryClient.invalidateQueries({ queryKey: ["rankings", selectedJobId] });
    }
  }, [currentStatus?.status, queryClient, selectedJobId]);

  const handleGenerate = async () => {
    if (!selectedJobId) return;
    setNotice("");
    setAsyncJobId("");
    setExpandedCandidateId("");
    try {
      const response = await generateMutation.mutateAsync(selectedJobId);
      if (response.success) {
        await queryClient.invalidateQueries({ queryKey: ["ranking-status", response.data.job_id] });
      }
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  const handleJobChange = (jobId: string) => {
    setSelectedJobId(jobId);
    setAsyncJobId("");
    setExpandedCandidateId("");
    setNotice("");
    setAiCandidateId("");
    setAiAsyncJobId("");
    setAiReady(false);
    setAiError("");
  };

  const handleGenerateInsights = async (candidateId: string) => {
    setAiCandidateId(candidateId);
    setAiAsyncJobId("");
    setAiReady(false);
    setAiError("");
    try {
      const response = await aiGenerationMutation.mutateAsync({ candidateId, jobId: selectedJobId });
      if (response.status.toUpperCase() === "COMPLETED") {
        setAiReady(true);
      } else {
        setAiAsyncJobId(response.job_id);
      }
    } catch (error) {
      setAiError(errorMessage(error));
    }
  };

  const handleRefresh = () => {
    void Promise.all([
      jobsQuery.refetch(),
      candidatesQuery.refetch(),
      ...(selectedJobId ? [rankingQuery.refetch()] : []),
    ]);
  };

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Candidate review</p>
          <h1 className="mt-1 text-3xl font-semibold">Rankings</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">Review candidate scores for a selected job.</p>
        </div>
        <Button type="button" variant="outline" onClick={handleRefresh} className="gap-2 self-start sm:self-auto"><RefreshCw size={16} aria-hidden="true" />Refresh</Button>
      </header>

      <div className="flex flex-col gap-3 border-y border-[hsl(var(--border))] py-4 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
          <span>Job opening</span>
          <select value={selectedJobId} onChange={(event) => handleJobChange(event.target.value)} disabled={jobsQuery.isPending || jobsQuery.isError} className="h-10 w-full border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
            <option value="">{jobsQuery.isPending ? "Loading jobs…" : "Select a job"}</option>
            {(jobsQuery.data ?? []).map((job) => <option key={job.id} value={job.id}>{job.title} · {job.status}</option>)}
          </select>
        </label>
        <Button type="button" onClick={() => void handleGenerate()} disabled={!selectedJobId || isGenerating || jobsQuery.isError} className="gap-2">
          {isGenerating ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {isGenerating ? "Generating" : "Generate ranking"}
        </Button>
      </div>

      {jobsQuery.isError && <p className="text-sm text-rose-800" role="alert">Could not load jobs: {errorMessage(jobsQuery.error)}</p>}
      {candidatesQuery.isError && <p className="text-sm text-rose-800" role="alert">Could not load candidates: {errorMessage(candidatesQuery.error)}</p>}
      {statusNotice && (
        <div className={`flex items-start gap-2 border-l-4 p-3 text-sm ${currentStatus?.status.toUpperCase() === "FAILED" || generateMutation.data?.success === false ? "border-rose-600 bg-rose-50 text-rose-900" : "border-sky-600 bg-sky-50 text-sky-900"}`} role="status">
          <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {selectedJobId ? (
        rankingQuery.isPending ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={18} className="animate-spin" aria-hidden="true" />Loading rankings</div>
        ) : rankingQuery.isError ? (
          <div className="border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900" role="alert">
            <p>{errorMessage(rankingQuery.error)}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void rankingQuery.refetch()} className="mt-3">Try again</Button>
          </div>
        ) : rankings.length === 0 ? (
          <EmptyState className="min-h-64 border-0" title="No ranking results" description="Generate a ranking for this job to review candidates." icon={<Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />}>
            {candidatesQuery.data?.length === 0 && !candidatesQuery.isPending && <p className="text-sm text-[hsl(var(--muted-foreground))]">Create a candidate and upload a resume before generating rankings.</p>}
          </EmptyState>
        ) : (
          <div className="overflow-hidden border-y border-[hsl(var(--border))]">
            <div className="flex items-center justify-between py-3 text-sm text-[hsl(var(--muted-foreground))]">
              <span>{rankings.length} ranked {rankings.length === 1 ? "candidate" : "candidates"}</span>
              {currentStatus?.status === "COMPLETED" && <span className="text-emerald-800">Updated just now</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                  <tr>
                    <th scope="col" className="w-20 px-4 py-3 font-semibold">Rank</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Candidate</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Score</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Recommendation</th>
                    <th scope="col" className="w-16 px-4 py-3"><span className="sr-only">Score details</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--border))]">
                  {rankings.map((entry: RankingEntry) => {
                    const isExpanded = expandedCandidateId === entry.candidate_id;
                    return (
                      <Fragment key={entry.candidate_id}>
                        <tr key={entry.candidate_id} className="hover:bg-[hsl(var(--muted))]/50">
                          <td className="px-4 py-4 font-semibold tabular-nums">{entry.rank ?? "—"}</td>
                          <td className="px-4 py-4 font-medium">{candidateNames.get(entry.candidate_id) ?? "Candidate record unavailable"}</td>
                          <td className={`px-4 py-4 font-semibold tabular-nums ${scoreColor(entry.final_score)}`}>{entry.final_score.toFixed(1)}<span className="ml-0.5 text-xs font-normal text-[hsl(var(--muted-foreground))]">/100</span></td>
                          <td className="px-4 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${recommendationStyle(entry.recommendation)}`}>{entry.recommendation ?? "No recommendation"}</span></td>
                          <td className="px-4 py-3 text-right">
                            <button type="button" onClick={() => setExpandedCandidateId(isExpanded ? "" : entry.candidate_id)} aria-expanded={isExpanded} aria-label={`${isExpanded ? "Hide" : "Show"} score breakdown for ${candidateNames.get(entry.candidate_id) ?? "candidate"}`} className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              {isExpanded ? <ChevronUp size={17} aria-hidden="true" /> : <ChevronDown size={17} aria-hidden="true" />}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr key={`${entry.candidate_id}-breakdown`}>
                            <td colSpan={5} className="bg-[hsl(var(--muted))]/40 px-5 py-5">
                              {breakdownQuery.isPending ? (
                                <span className="inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Loading score components</span>
                              ) : breakdownQuery.isError ? (
                                <span className="inline-flex items-center gap-2 text-sm text-rose-800" role="alert"><CircleHelp size={16} aria-hidden="true" />{errorMessage(breakdownQuery.error)}</span>
                              ) : breakdownQuery.data ? (
                                <ScoreDetails breakdown={breakdownQuery.data as ScoreBreakdown} />
                              ) : null}
                              <section className="mt-6 border-t border-[hsl(var(--border))] pt-5" aria-label="AI candidate insights">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="flex items-center gap-2">
                                    <Sparkles size={17} className="text-emerald-700" aria-hidden="true" />
                                    <h3 className="font-semibold">AI insights</h3>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={isAiGenerating}
                                    onClick={() => void handleGenerateInsights(entry.candidate_id)}
                                    className="gap-2"
                                  >
                                    {isAiGenerating ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
                                    {isAiGenerating ? "Generating insights" : hasAiResults ? "Regenerate insights" : "Generate insights"}
                                  </Button>
                                </div>

                                {aiError && aiCandidateId === entry.candidate_id && <p className="mt-3 text-sm text-rose-800" role="alert">{aiError}</p>}
                                {aiStatus === "FAILED" && aiCandidateId === entry.candidate_id && <p className="mt-3 text-sm text-rose-800" role="alert">{aiStatusQuery.data?.error_message || "Insight generation failed."}</p>}
                                {aiAsyncJobId && aiCandidateId === entry.candidate_id && isActive(aiStatus ?? "PENDING") && (
                                  <p className="mt-3 inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status">
                                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />Processing candidate insights
                                  </p>
                                )}

                                {hasAiResults && aiCandidateId === entry.candidate_id && (
                                  <div className="mt-5 grid gap-6 lg:grid-cols-2">
                                    <section className="space-y-4" aria-labelledby={`summary-${entry.candidate_id}`}>
                                      <h4 id={`summary-${entry.candidate_id}`} className="text-sm font-semibold">Candidate summary</h4>
                                      {aiSummaryQuery.isPending ? (
                                        <p className="inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" />Loading summary</p>
                                      ) : aiSummaryQuery.isError ? (
                                        <p className="text-sm text-rose-800" role="alert">{errorMessage(aiSummaryQuery.error)}</p>
                                      ) : aiSummaryQuery.data ? (
                                        <div className="space-y-3">
                                          <p className="text-sm leading-6">{aiSummaryQuery.data.summary_text}</p>
                                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${recommendationStyle(aiSummaryQuery.data.recommendation)}`}>{aiSummaryQuery.data.recommendation}</span>
                                          {aiSummaryQuery.data.is_fallback && <p className="text-xs text-[hsl(var(--muted-foreground))">Fallback-generated summary</p>}
                                          <div className="grid gap-3 sm:grid-cols-2">
                                            <div>
                                              <h5 className="text-xs font-semibold uppercase text-emerald-800">Strengths</h5>
                                              {aiSummaryQuery.data.strengths.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{aiSummaryQuery.data.strengths.map((strength) => <li key={strength}>{strength}</li>)}</ul> : <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">No strengths listed.</p>}
                                            </div>
                                            <div>
                                              <h5 className="text-xs font-semibold uppercase text-rose-800">Areas to review</h5>
                                              {aiSummaryQuery.data.weaknesses.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{aiSummaryQuery.data.weaknesses.map((weakness) => <li key={weakness}>{weakness}</li>)}</ul> : <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">No areas listed.</p>}
                                            </div>
                                          </div>
                                        </div>
                                      ) : null}
                                    </section>

                                    <section className="space-y-5" aria-labelledby={`skills-${entry.candidate_id}`}>
                                      <div>
                                        <h4 id={`skills-${entry.candidate_id}`} className="text-sm font-semibold">Skill gap</h4>
                                        {skillGapQuery.isPending ? (
                                          <p className="mt-2 inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" />Loading skill gap</p>
                                        ) : skillGapQuery.isError ? (
                                          <p className="mt-2 text-sm text-rose-800" role="alert">{errorMessage(skillGapQuery.error)}</p>
                                        ) : skillGapQuery.data ? (
                                          <div className="mt-3 space-y-3">
                                            <div className="flex items-baseline justify-between text-sm"><span>Required skills matched</span><strong className="tabular-nums">{skillGapQuery.data.match_percentage.toFixed(0)}%</strong></div>
                                            <div className="h-2 overflow-hidden bg-[hsl(var(--muted))]" role="progressbar" aria-label="Required skills matched" aria-valuenow={skillGapQuery.data.match_percentage} aria-valuemin={0} aria-valuemax={100}>
                                              <div className="h-full bg-emerald-600" style={{ width: `${Math.min(100, Math.max(0, skillGapQuery.data.match_percentage))}%` }} />
                                            </div>
                                            <div className="grid gap-3 sm:grid-cols-2">
                                              <div><h5 className="text-xs font-semibold uppercase text-emerald-800">Matching</h5>{skillGapQuery.data.matching_skills.length ? <ul className="mt-2 space-y-1 text-sm">{skillGapQuery.data.matching_skills.map((skill) => <li key={skill}>{skill}</li>)}</ul> : <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">None found</p>}</div>
                                              <div><h5 className="text-xs font-semibold uppercase text-amber-800">Missing</h5>{skillGapQuery.data.missing_skills.length ? <ul className="mt-2 space-y-1 text-sm">{skillGapQuery.data.missing_skills.map((skill) => <li key={skill}>{skill}</li>)}</ul> : <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">None found</p>}</div>
                                            </div>
                                          </div>
                                        ) : null}
                                      </div>

                                      <div>
                                        <h4 className="text-sm font-semibold">Interview questions</h4>
                                        {interviewQuery.isPending ? (
                                          <p className="mt-2 inline-flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" />Loading questions</p>
                                        ) : interviewQuery.isError ? (
                                          <p className="mt-2 text-sm text-rose-800" role="alert">{errorMessage(interviewQuery.error)}</p>
                                        ) : interviewQuery.data?.questions.length ? (
                                          <ol className="mt-3 space-y-3">
                                            {interviewQuery.data.questions.map((question: InterviewQuestion, index) => (
                                              <li key={`${index}-${question.expected_skill}`} className="border-l-2 border-[hsl(var(--border))] pl-3">
                                                <p className="text-sm leading-5">{question.question}</p>
                                                <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))">{question.category} · {question.difficulty} · {question.expected_skill}</p>
                                              </li>
                                            ))}
                                          </ol>
                                        ) : interviewQuery.data ? (
                                          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">No interview questions available.</p>
                                        ) : null}
                                      </div>
                                    </section>
                                  </div>
                                )}
                              </section>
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
        )
      ) : jobsQuery.data?.length === 0 && !jobsQuery.isPending ? (
        <EmptyState className="min-h-64 border-0" title="No jobs available" description="Create a job before generating candidate rankings." icon={<CircleHelp className="h-6 w-6 text-emerald-700" aria-hidden="true" />} />
      ) : null}
    </section>
  );
}