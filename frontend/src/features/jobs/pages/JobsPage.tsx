import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  FilePlus2,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  WandSparkles,
} from "lucide-react";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";

import { useAuth } from "@/features/auth";
import {
  analyzeJob,
  createJob,
  deleteJob,
  listJobs,
  updateJob,
} from "@/shared/api/arasApi";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { Badge } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { Modal } from "@/shared/components/ui/Modal";
import { Select } from "@/shared/components/ui/Select";
import { Textarea } from "@/shared/components/ui/Textarea";
import {
  ApiError,
  type Job,
  type JobAnalysisResponse,
  type JobCreateRequest,
  type JobUpdateRequest,
} from "@/shared/types";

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

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "closed", label: "Closed" },
];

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

function statusBadgeVariant(status: string): "success" | "secondary" | "warning" {
  if (status === "published") return "success";
  if (status === "closed") return "secondary";
  return "warning";
}

export function JobsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canManageJobs = user?.role === "admin" || user?.role === "recruiter";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<JobFormValues>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [deletingJob, setDeletingJob] = useState<Job | null>(null);
  const [analysisJob, setAnalysisJob] = useState<Job | null>(null);
  const [analysisResult, setAnalysisResult] = useState<JobAnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState("");

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobs({ page_size: 100 }),
  });

  const refreshJobs = () => queryClient.invalidateQueries({ queryKey: ["jobs"] });
  const createMutation = useMutation({
    mutationFn: (payload: JobCreateRequest) => createJob(payload),
    onSuccess: refreshJobs,
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: JobUpdateRequest }) =>
      updateJob(id, payload),
    onSuccess: refreshJobs,
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteJob(id),
    onSuccess: refreshJobs,
  });
  const analysisMutation = useMutation({
    mutationFn: (id: string) => analyzeJob(id),
  });

  const visibleJobs = useMemo(() => {
    const jobs = jobsQuery.data ?? [];
    const normalizedSearch = search.trim().toLowerCase();
    return jobs
      .filter((job) => statusFilter === "all" || job.status === statusFilter)
      .filter(
        (job) =>
          !normalizedSearch ||
          `${job.title} ${job.description}`.toLowerCase().includes(normalizedSearch)
      )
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

    const title = form.title.trim();
    const description = form.description.trim();
    const experienceValue = form.experience_required.trim()
      ? Number(form.experience_required)
      : null;

    if (!title || !description) {
      setFormError("Title and description are required.");
      return;
    }
    if (
      experienceValue !== null &&
      (!Number.isInteger(experienceValue) || experienceValue < 0)
    ) {
      setFormError("Required experience must be a non-negative whole number.");
      return;
    }

    const basePayload: JobUpdateRequest = {
      title,
      description,
      experience_required: experienceValue,
      education_required: form.education_required.trim() || null,
      status: form.status,
    };

    try {
      if (editingJob) {
        await updateMutation.mutateAsync({ id: editingJob.id, payload: basePayload });
        toast.success("Job updated.");
      } else {
        await createMutation.mutateAsync({
          title,
          description,
          experience_required: experienceValue,
          education_required: form.education_required.trim() || null,
          status: form.status,
          ...(user?.id ? { recruiter_id: user.id } : {}),
        });
        toast.success("Job created.");
      }
      setIsFormOpen(false);
    } catch (error) {
      const message = getErrorMessage(error);
      setFormError(message);
      toast.error(message);
    }
  };

  const confirmDelete = async () => {
    if (!deletingJob) return;
    try {
      await deleteMutation.mutateAsync(deletingJob.id);
      toast.success(`Deleted "${deletingJob.title}".`);
      setDeletingJob(null);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const handleAnalyze = async (job: Job) => {
    setAnalysisJob(job);
    setAnalysisResult(null);
    setAnalysisError("");
    try {
      const result = await analysisMutation.mutateAsync(job.id);
      setAnalysisResult(result);
    } catch (error) {
      const message = getErrorMessage(error);
      setAnalysisError(message);
      toast.error(message);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Hiring workspace
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Jobs</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Manage openings and review their current status.
          </p>
        </div>
        {canManageJobs && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <Link
              to="/jobs/create"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-4 text-sm font-medium hover:bg-[hsl(var(--accent))] hover:text-[hsl(var(--accent-foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FilePlus2 size={16} aria-hidden="true" />
              New job page
            </Link>
            <Button onClick={openCreateForm} className="gap-2">
              <Plus size={17} aria-hidden="true" />
              Create job
            </Button>
          </div>
        )}
      </header>

      <div className="flex flex-col gap-3 border-y border-[hsl(var(--border))] py-4 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search jobs</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--muted-foreground))]"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search title or description"
            className="pl-9"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]">
          <span>Status</span>
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="w-40"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="closed">Closed</option>
          </Select>
        </label>
      </div>

      {jobsQuery.isPending ? (
        <div
          className="flex min-h-56 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]"
          role="status"
        >
          <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading jobs
        </div>
      ) : jobsQuery.isError ? (
        <div
          className="flex flex-col items-start gap-3 border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900"
          role="alert"
        >
          <p>{getErrorMessage(jobsQuery.error)}</p>
          <Button variant="outline" size="sm" onClick={() => void jobsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : visibleJobs.length === 0 ? (
        <EmptyState
          className="min-h-72 border-0"
          title={search || statusFilter !== "all" ? "No matching jobs" : "No jobs yet"}
          description={
            search || statusFilter !== "all"
              ? "Adjust the search or status filter."
              : "Create a job to begin managing an opening."
          }
          icon={<BriefcaseBusiness className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        >
          {!search && statusFilter === "all" && canManageJobs && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={openCreateForm} className="gap-2">
                <Plus size={16} aria-hidden="true" />
                Create job
              </Button>
              <Link
                to="/jobs/create"
                className="inline-flex h-10 items-center gap-2 rounded-md border border-[hsl(var(--input))] px-4 text-sm font-medium hover:bg-[hsl(var(--accent))]"
              >
                New job page
              </Link>
            </div>
          )}
        </EmptyState>
      ) : (
        <div className="overflow-hidden border-y border-[hsl(var(--border))]">
          <div className="flex items-center justify-between py-3 text-sm text-[hsl(var(--muted-foreground))]">
            <span>
              {visibleJobs.length} {visibleJobs.length === 1 ? "job" : "jobs"}
            </span>
            {jobsQuery.isFetching && (
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Updating
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Position
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Experience
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Created
                  </th>
                  {canManageJobs && (
                    <th scope="col" className="px-4 py-3 text-right font-semibold">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {visibleJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-[hsl(var(--muted))]/50">
                    <td className="max-w-[440px] px-4 py-4 align-top">
                      <p className="font-semibold text-[hsl(var(--foreground))]">
                        {job.title}
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-[hsl(var(--muted-foreground))]">
                        {job.description}
                      </p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <Badge variant={statusBadgeVariant(job.status)} className="capitalize">
                        {job.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-4 align-top text-[hsl(var(--muted-foreground))]">
                      {job.experience_required === null
                        ? "Not specified"
                        : `${job.experience_required}+ years`}
                    </td>
                    <td className="px-4 py-4 align-top text-[hsl(var(--muted-foreground))]">
                      {formatDate(job.created_at)}
                    </td>
                    {canManageJobs && (
                      <td className="px-4 py-3 align-top">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            title={`Analyze ${job.title}`}
                            aria-label={`Analyze ${job.title}`}
                            onClick={() => void handleAnalyze(job)}
                            className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <WandSparkles size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title={`Edit ${job.title}`}
                            aria-label={`Edit ${job.title}`}
                            onClick={() => openEditForm(job)}
                            className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] hover:text-[hsl(var(--foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title={`Delete ${job.title}`}
                            aria-label={`Delete ${job.title}`}
                            disabled={deleteMutation.isPending}
                            onClick={() => setDeletingJob(job)}
                            className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        isOpen={isFormOpen}
        onClose={closeForm}
        title={editingJob ? "Edit job" : "Create job"}
        description={
          editingJob
            ? "Update the position details."
            : "Add a position to your hiring workspace."
        }
        size="lg"
      >
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
          {formError && (
            <p
              className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              role="alert"
            >
              {formError}
            </p>
          )}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              Job title{" "}
              <span className="text-rose-700" aria-hidden="true">
                *
              </span>
            </span>
            <Input
              required
              maxLength={255}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              autoFocus
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              Description{" "}
              <span className="text-rose-700" aria-hidden="true">
                *
              </span>
            </span>
            <Textarea
              required
              rows={6}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Experience required (years)</span>
              <Input
                type="number"
                min="0"
                step="1"
                value={form.experience_required}
                onChange={(event) =>
                  setForm({ ...form, experience_required: event.target.value })
                }
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Education required</span>
              <Input
                maxLength={255}
                value={form.education_required}
                onChange={(event) =>
                  setForm({ ...form, education_required: event.target.value })
                }
              />
            </label>
          </div>
          <label className="block max-w-xs space-y-1.5 text-sm font-medium">
            <span>Status</span>
            <Select
              value={form.status}
              onChange={(event) => setForm({ ...form, status: event.target.value })}
              options={STATUS_OPTIONS}
            />
          </label>
          <div className="flex justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
            <Button type="button" variant="outline" onClick={closeForm} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving} className="min-w-32">
              {isSaving && (
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {editingJob ? "Save changes" : "Create job"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deletingJob)}
        onClose={() => {
          if (!deleteMutation.isPending) setDeletingJob(null);
        }}
        title="Delete job"
        description={
          deletingJob
            ? `Are you sure you want to delete "${deletingJob.title}"? This action cannot be undone.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingJob(null)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmDelete()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && (
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          All associated requirements for this job posting will be removed.
        </p>
      </Modal>

      <Modal
        isOpen={Boolean(analysisJob)}
        onClose={() => {
          if (!analysisMutation.isPending) setAnalysisJob(null);
        }}
        title="Job description analysis"
        description={analysisJob?.title}
        size="lg"
        footer={
          <Button
            type="button"
            variant="outline"
            onClick={() => setAnalysisJob(null)}
            disabled={analysisMutation.isPending}
          >
            Close
          </Button>
        }
      >
        <div className="space-y-5">
          {analysisMutation.isPending ? (
            <div
              className="flex min-h-32 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
              Analyzing description
            </div>
          ) : analysisError ? (
            <div
              className="border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900"
              role="alert"
            >
              {analysisError}
            </div>
          ) : analysisResult ? (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-semibold">Detected skills</h3>
                <span className="text-sm text-[hsl(var(--muted-foreground))]">
                  {analysisResult.skill_count}{" "}
                  {analysisResult.skill_count === 1 ? "skill" : "skills"}
                </span>
              </div>
              {analysisResult.skills.length ? (
                <ul className="flex flex-wrap gap-2" aria-label="Detected skills">
                  {analysisResult.skills.map((skill) => (
                    <li
                      key={skill}
                      className="rounded-md border border-emerald-700/30 bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900"
                    >
                      {skill}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-amber-900">
                  No skills from the current skills catalog were detected.
                </p>
              )}
              <p className="border-t border-[hsl(var(--border))] pt-4 text-xs text-[hsl(var(--muted-foreground))]">
                Detected skills are saved as job requirements and used in candidate scoring.
              </p>
            </>
          ) : null}
        </div>
      </Modal>
    </section>
  );
}
