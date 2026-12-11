import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BriefcaseBusiness, FileText, LoaderCircle, Plus, Sparkles, Users } from "lucide-react";
import { Link } from "react-router-dom";

import { useAuth } from "@/features/auth";
import { listJobs } from "@/features/jobs/api/jobsService";
import { listCandidates } from "@/features/candidates/api/candidatesService";
import { listResumes } from "@/features/resumes/api/resumesService";
import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { EmptyState } from "@/shared/components/feedback/EmptyState";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Unable to load this section.";
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

function resumeStatusStyle(status: string): string {
  switch (status.toUpperCase()) {
    case "COMPLETED": return "bg-emerald-50 text-emerald-800";
    case "FAILED": return "bg-rose-50 text-rose-800";
    case "STARTED": return "bg-sky-50 text-sky-800";
    default: return "bg-amber-50 text-amber-800";
  }
}

export function DashboardPage() {
  const { user } = useAuth();
  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: listJobs });
  const candidatesQuery = useQuery({ queryKey: ["candidates"], queryFn: listCandidates });
  const resumesQuery = useQuery({ queryKey: ["resumes"], queryFn: listResumes });

  const candidateNames = useMemo(
    () => new Map((candidatesQuery.data ?? []).map((candidate) => [candidate.id, candidate.full_name])),
    [candidatesQuery.data],
  );

  const greetingName = user?.name.trim().split(/\s+/)[0] || "there";

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 animate-in fade-in-50">
      <header className="flex flex-col gap-5 border-b border-[hsl(var(--border))] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Recruiter workspace</p>
          <h1 className="mt-1 text-3xl font-semibold">Welcome, {greetingName}</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">Your latest hiring activity, in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/jobs" className="inline-flex h-10 items-center gap-2 rounded-md bg-[hsl(var(--primary))] px-4 text-sm font-medium text-[hsl(var(--primary-foreground))] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus size={16} aria-hidden="true" /> Create job
          </Link>
          <Link to="/resumes" className="inline-flex h-10 items-center gap-2 rounded-md border border-[hsl(var(--input))] px-4 text-sm font-medium hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <FileText size={16} aria-hidden="true" /> Upload resume
          </Link>
        </div>
      </header>

      <section aria-labelledby="latest-jobs-title" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2"><BriefcaseBusiness size={18} className="text-emerald-700" aria-hidden="true" /><h2 id="latest-jobs-title" className="text-lg font-semibold">Latest jobs</h2></div>
          <Link to="/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline">All jobs <ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
        {jobsQuery.isPending ? (
          <LoadingLine label="Loading jobs" />
        ) : jobsQuery.isError ? (
          <InlineError message={errorMessage(jobsQuery.error)} onRetry={() => void jobsQuery.refetch()} />
        ) : jobsQuery.data.length === 0 ? (
          <EmptyState className="min-h-48 border-0" title="No jobs yet" description="Create an opening to start your hiring workflow." icon={<BriefcaseBusiness className="h-6 w-6 text-emerald-700" aria-hidden="true" />}>
            <Link to="/jobs" className="text-sm font-semibold text-emerald-800 hover:underline">Create a job</Link>
          </EmptyState>
        ) : (
          <div className="overflow-x-auto border-y border-[hsl(var(--border))]">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead className="bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr><th scope="col" className="px-4 py-3 font-semibold">Position</th><th scope="col" className="px-4 py-3 font-semibold">Status</th><th scope="col" className="px-4 py-3 font-semibold">Created</th></tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {jobsQuery.data.slice(0, 5).map((job) => (
                  <tr key={job.id} className="hover:bg-[hsl(var(--muted))]/50">
                    <td className="px-4 py-3.5 font-medium">{job.title}</td>
                    <td className="px-4 py-3.5"><span className="inline-flex rounded-full bg-[hsl(var(--muted))] px-2.5 py-1 text-xs capitalize">{job.status}</span></td>
                    <td className="px-4 py-3.5 text-[hsl(var(--muted-foreground))]">{dateLabel(job.created_at)}</td>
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
            <div className="flex items-center gap-2"><Users size={18} className="text-emerald-700" aria-hidden="true" /><h2 id="recent-candidates-title" className="text-lg font-semibold">Recent candidates</h2></div>
            <Link to="/candidates" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline">Rankings <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {candidatesQuery.isPending ? (
            <LoadingLine label="Loading candidates" />
          ) : candidatesQuery.isError ? (
            <InlineError message={errorMessage(candidatesQuery.error)} onRetry={() => void candidatesQuery.refetch()} />
          ) : candidatesQuery.data.length === 0 ? (
            <EmptyState className="min-h-48 border-0" title="No candidates yet" description="Candidate profiles will appear when added or parsed from a resume." icon={<Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />}>
              <Link to="/resumes" className="text-sm font-semibold text-emerald-800 hover:underline">Add a candidate</Link>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-[hsl(var(--border))] border-y border-[hsl(var(--border))]">
              {candidatesQuery.data.slice(0, 5).map((candidate) => (
                <li key={candidate.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{candidate.full_name}</p><p className="mt-0.5 truncate text-xs text-[hsl(var(--muted-foreground))]">{candidate.email || "Email not provided"}</p></div>
                  <span className="shrink-0 text-xs text-[hsl(var(--muted-foreground))]">{candidate.created_at ? dateLabel(candidate.created_at) : "New"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="resume-activity-title" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2"><FileText size={18} className="text-emerald-700" aria-hidden="true" /><h2 id="resume-activity-title" className="text-lg font-semibold">Resume processing</h2></div>
            <Link to="/resumes" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline">All resumes <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {resumesQuery.isPending ? (
            <LoadingLine label="Loading resume activity" />
          ) : resumesQuery.isError ? (
            <InlineError message={errorMessage(resumesQuery.error)} onRetry={() => void resumesQuery.refetch()} />
          ) : resumesQuery.data.length === 0 ? (
            <EmptyState className="min-h-48 border-0" title="No resumes uploaded" description="Resume uploads and parsing progress will appear here." icon={<FileText className="h-6 w-6 text-emerald-700" aria-hidden="true" />}>
              <Link to="/resumes" className="text-sm font-semibold text-emerald-800 hover:underline">Upload a resume</Link>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-[hsl(var(--border))] border-y border-[hsl(var(--border))]">
              {resumesQuery.data.slice(0, 5).map((resume) => (
                <li key={resume.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0"><p className="truncate text-sm font-medium" title={resume.file_name}>{resume.file_name}</p><p className="mt-0.5 truncate text-xs text-[hsl(var(--muted-foreground))]">{candidateNames.get(resume.candidate_id) ?? "Candidate"} · {dateLabel(resume.uploaded_at)}</p></div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium capitalize ${resumeStatusStyle(resume.parsing_status)}`}>{resume.parsing_status.toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-4 border-t border-[hsl(var(--border))] pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"><Sparkles size={16} className="text-emerald-700" aria-hidden="true" /><span>Ready to review candidate fit?</span></div>
        <Link to="/candidates" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline">Open rankings <ArrowRight size={15} aria-hidden="true" /></Link>
      </section>
    </div>
  );
}

function LoadingLine({ label }: { label: string }) {
  return <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={17} className="animate-spin" aria-hidden="true" />{label}</div>;
}

function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert"><span>{message}</span><Button type="button" variant="outline" size="sm" onClick={onRetry}>Retry</Button></div>;
}