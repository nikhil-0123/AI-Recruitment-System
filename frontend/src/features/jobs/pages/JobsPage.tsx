import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BriefcaseBusiness, LoaderCircle, Pencil, Plus, Search, Trash2, WandSparkles, X } from "lucide-react";

import { useAuth } from "@/features/auth";
import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { analyzeJob, createJob, deleteJob, listJobs, updateJob, type Job, type JobAnalysisResult, type JobInput } from "../api/jobsService";

type JobFormValues = {
  title: string;
  description: string;
  experience_required: string;
  education_required: string;
  status: string;
};

const EMPTY_FORM: JobFormValues = {
  title: "",
  description: "",
  experience_required: "",
  education_required: "",
  status: "draft",
};

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function statusStyle(status: string): string {
  if (status === "published") return "bg-emerald-50 text-emerald-800";
  if (status === "closed") return "bg-slate-100 text-slate-700";
  return "bg-amber-50 text-amber-800";
}

export function JobsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<JobFormValues>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [analysisJob, setAnalysisJob] = useState<Job | null>(null);
  const [analysisResult, setAnalysisResult] = useState<JobAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState("");

  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: listJobs });

  const refreshJobs = () => queryClient.invalidateQueries({ queryKey: ["jobs"] });
  const createMutation = useMutation({ mutationFn: createJob, onSuccess: refreshJobs });
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: JobInput }) => updateJob(id, payload),
    onSuccess: refreshJobs,
  });
  const deleteMutation = useMutation({ mutationFn: deleteJob, onSuccess: refreshJobs });
  const analysisMutation = useMutation({ mutationFn: analyzeJob });

  const visibleJobs = useMemo(() => {
    const jobs = jobsQuery.data ?? [];
    const normalizedSearch = search.trim().toLowerCase();
    return jobs
      .filter((job) => statusFilter === "all" || job.status === statusFilter)
      .filter((job) => !normalizedSearch || `${job.title} ${job.description}`.toLowerCase().includes(normalizedSearch))
      .slice()
      .sort((left, right) => right.created_at.localeCompare(left.created_at));
  }, [jobsQuery.data, search, statusFilter]);

  const openCreateForm = () => {
    setEditingJob(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setIsFormOpen(true);
  };

  const openEditForm = (job: Job) => {
    setEditingJob(job);
    setForm({
      title: job.title,
      description: job.description,
      experience_required: job.experience_required?.toString() ?? "",
      education_required: job.education_required ?? "",
      status: job.status,
    });
    setFormError("");
    setIsFormOpen(true);
  };

  const closeForm = () => {
    if (createMutation.isPending || updateMutation.isPending) return;
    setIsFormOpen(false);
    setFormError("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    const payload: JobInput = {
      title: form.title.trim(),
      description: form.description.trim(),
      experience_required: form.experience_required ? Number(form.experience_required) : null,
      education_required: form.education_required.trim() || null,
      status: form.status,
    };

    if (!payload.title || !payload.description) {
      setFormError("Title and description are required.");
      return;
    }
    if (payload.experience_required !== null && (!Number.isInteger(payload.experience_required) || payload.experience_required < 0)) {
      setFormError("Required experience must be a non-negative whole number.");
      return;
    }
    if (!editingJob && !user?.id) {
      setFormError("Your account could not be identified. Sign in again and retry.");
      return;
    }

    try {
      if (editingJob) {
        await updateMutation.mutateAsync({ id: editingJob.id, payload });
      } else {
        await createMutation.mutateAsync({ ...payload, recruiter_id: user!.id });
      }
      setIsFormOpen(false);
    } catch (error) {
      setFormError(getErrorMessage(error));
    }
  };

  const handleDelete = async (job: Job) => {
    if (!window.confirm(`Delete “${job.title}”? This cannot be undone.`)) return;
    try {
      await deleteMutation.mutateAsync(job.id);
    } catch (error) {
      window.alert(getErrorMessage(error));
    }
  };

  const handleAnalyze = async (job: Job) => {
    setAnalysisJob(job);
    setAnalysisResult(null);
    setAnalysisError("");
    try {
      setAnalysisResult(await analysisMutation.mutateAsync(job.id));
    } catch (error) {
      setAnalysisError(getErrorMessage(error));
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Hiring workspace</p>
          <h1 className="mt-1 text-3xl font-semibold">Jobs</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">Manage openings and review their current status.</p>
        </div>
        <Button onClick={openCreateForm} className="gap-2 self-start sm:self-auto">
          <Plus size={17} aria-hidden="true" />
          Create job
        </Button>
      </header>

      <div className="flex flex-col gap-3 border-y border-[hsl(var(--border))] py-4 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search jobs</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" aria-hidden="true" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title or description" className="pl-9" />
        </label>
        <label className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]">
          <span>Status</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-10 rounded-md border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 text-sm text-[hsl(var(--foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="closed">Closed</option>
          </select>
        </label>
      </div>

      {jobsQuery.isPending ? (
        <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]" role="status">
          <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading jobs
        </div>
      ) : jobsQuery.isError ? (
        <div className="flex flex-col items-start gap-3 border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900" role="alert">
          <p>{getErrorMessage(jobsQuery.error)}</p>
          <Button variant="outline" size="sm" onClick={() => void jobsQuery.refetch()}>Try again</Button>
        </div>
      ) : visibleJobs.length === 0 ? (
        <EmptyState
          className="min-h-72 border-0"
          title={search || statusFilter !== "all" ? "No matching jobs" : "No jobs yet"}
          description={search || statusFilter !== "all" ? "Adjust the search or status filter." : "Create a job to begin managing an opening."}
          icon={<BriefcaseBusiness className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        >
          {!search && statusFilter === "all" && <Button onClick={openCreateForm} className="gap-2"><Plus size={16} aria-hidden="true" />Create job</Button>}
        </EmptyState>
      ) : (
        <div className="overflow-hidden border-y border-[hsl(var(--border))]">
          <div className="flex items-center justify-between py-3 text-sm text-[hsl(var(--muted-foreground))]">
            <span>{visibleJobs.length} {visibleJobs.length === 1 ? "job" : "jobs"}</span>
            {jobsQuery.isFetching && <span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Updating</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Position</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Experience</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Created</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {visibleJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-[hsl(var(--muted))]/50">
                    <td className="max-w-[440px] px-4 py-4 align-top">
                      <p className="font-semibold text-[hsl(var(--foreground))]">{job.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-[hsl(var(--muted-foreground))]">{job.description}</p>
                    </td>
                    <td className="px-4 py-4 align-top"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusStyle(job.status)}`}>{job.status}</span></td>
                    <td className="px-4 py-4 align-top text-[hsl(var(--muted-foreground))]">{job.experience_required === null ? "Not specified" : `${job.experience_required}+ years`}</td>
                    <td className="px-4 py-4 align-top text-[hsl(var(--muted-foreground))]">{formatDate(job.created_at)}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex justify-end gap-1">
                        <button type="button" title={`Analyze ${job.title}`} aria-label={`Analyze ${job.title}`} onClick={() => void handleAnalyze(job)} className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <WandSparkles size={16} aria-hidden="true" />
                        </button>
                        <button type="button" title={`Edit ${job.title}`} aria-label={`Edit ${job.title}`} onClick={() => openEditForm(job)} className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] hover:text-[hsl(var(--foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button type="button" title={`Delete ${job.title}`} aria-label={`Delete ${job.title}`} disabled={deleteMutation.isPending} onClick={() => void handleDelete(job)} className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isFormOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="job-form-title" className="my-auto w-full max-w-2xl bg-[hsl(var(--background))] shadow-xl">
            <header className="flex items-start justify-between border-b border-[hsl(var(--border))] px-6 py-5">
              <div>
                <h2 id="job-form-title" className="text-xl font-semibold">{editingJob ? "Edit job" : "Create job"}</h2>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">{editingJob ? "Update the position details." : "Add a position to your hiring workspace."}</p>
              </div>
              <button type="button" onClick={closeForm} disabled={isSaving} aria-label="Close dialog" className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5 px-6 py-5">
              {formError && <p className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900" role="alert">{formError}</p>}
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Job title <span className="text-rose-700" aria-hidden="true">*</span></span>
                <Input required maxLength={255} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} autoFocus />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Description <span className="text-rose-700" aria-hidden="true">*</span></span>
                <textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={6} className="w-full resize-y border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Experience required (years)</span>
                  <Input type="number" min="0" step="1" value={form.experience_required} onChange={(event) => setForm({ ...form, experience_required: event.target.value })} />
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Education required</span>
                  <Input maxLength={255} value={form.education_required} onChange={(event) => setForm({ ...form, education_required: event.target.value })} />
                </label>
              </div>
              <label className="block max-w-xs space-y-1.5 text-sm font-medium">
                <span>Status</span>
                <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className="h-10 w-full border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="closed">Closed</option>
                </select>
              </label>
              <footer className="flex justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
                <Button type="button" variant="outline" onClick={closeForm} disabled={isSaving}>Cancel</Button>
                <Button type="submit" disabled={isSaving} className="min-w-32">
                  {isSaving && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {editingJob ? "Save changes" : "Create job"}
                </Button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {analysisJob && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !analysisMutation.isPending) setAnalysisJob(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="job-analysis-title" className="my-auto w-full max-w-2xl bg-[hsl(var(--background))] shadow-xl">
            <header className="flex items-start justify-between border-b border-[hsl(var(--border))] px-6 py-5">
              <div>
                <h2 id="job-analysis-title" className="text-xl font-semibold">Job description analysis</h2>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">{analysisJob.title}</p>
              </div>
              <button type="button" onClick={() => setAnalysisJob(null)} disabled={analysisMutation.isPending} aria-label="Close analysis" className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X size={18} aria-hidden="true" /></button>
            </header>
            <div className="space-y-5 px-6 py-5">
              {analysisMutation.isPending ? (
                <div className="flex min-h-32 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />Analyzing description</div>
              ) : analysisError ? (
                <div className="border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900" role="alert">{analysisError}</div>
              ) : analysisResult ? (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-semibold">Detected skills</h3>
                    <span className="text-sm text-[hsl(var(--muted-foreground))]">{analysisResult.skill_count} {analysisResult.skill_count === 1 ? "skill" : "skills"}</span>
                  </div>
                  {analysisResult.skills.length ? (
                    <ul className="flex flex-wrap gap-2" aria-label="Detected skills">
                      {analysisResult.skills.map((skill) => <li key={skill} className="border border-emerald-700/30 bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900">{skill}</li>)}
                    </ul>
                  ) : (
                    <p className="border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-amber-900">No skills from the current skills catalog were detected.</p>
                  )}
                  <p className="border-t border-[hsl(var(--border))] pt-4 text-xs text-[hsl(var(--muted-foreground))]">Detected skills are saved as job requirements and used in candidate scoring.</p>
                </>
              ) : null}
              <footer className="flex justify-end border-t border-[hsl(var(--border))] pt-4">
                <Button type="button" variant="outline" onClick={() => setAnalysisJob(null)} disabled={analysisMutation.isPending}>Close</Button>
              </footer>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}