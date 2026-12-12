import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, LoaderCircle, WandSparkles } from "lucide-react";
import toast from "react-hot-toast";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/features/auth";
import { analyzeJob, createJob } from "@/shared/api/arasApi";
import { Badge } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/Card";
import { Input } from "@/shared/components/ui/Input";
import { Select } from "@/shared/components/ui/Select";
import { Textarea } from "@/shared/components/ui/Textarea";
import { ApiError, type JobAnalysisResponse, type JobCreateRequest } from "@/shared/types";

type CreateJobFormState = {
  title: string;
  experience_required: string;
  education_required: string;
  status: string;
  description: string;
};

const INITIAL_FORM: CreateJobFormState = {
  title: "",
  experience_required: "",
  education_required: "",
  status: "draft",
  description: "",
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

export function CreateJobPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canCreateJob = user?.role === "admin" || user?.role === "recruiter";

  const [form, setForm] = useState<CreateJobFormState>(INITIAL_FORM);
  const [formError, setFormError] = useState("");
  const [createdJobId, setCreatedJobId] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<JobAnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState("");

  const createMutation = useMutation({
    mutationFn: (payload: JobCreateRequest) => createJob(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["jobs"] }),
  });

  const analyzeMutation = useMutation({
    mutationFn: (jobId: string) => analyzeJob(jobId),
  });

  const buildPayload = (): JobCreateRequest | null => {
    setFormError("");
    const title = form.title.trim();
    const description = form.description.trim();
    const experienceValue = form.experience_required.trim()
      ? Number(form.experience_required)
      : null;

    if (!title || !description) {
      setFormError("Job title and description are required.");
      return null;
    }

    if (
      experienceValue !== null &&
      (!Number.isInteger(experienceValue) || experienceValue < 0)
    ) {
      setFormError("Experience required must be a non-negative whole number.");
      return null;
    }

    return {
      title,
      description,
      experience_required: experienceValue,
      education_required: form.education_required.trim() || null,
      status: form.status,
      ...(user?.id ? { recruiter_id: user.id } : {}),
    };
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = buildPayload();
    if (!payload) return;

    try {
      await createMutation.mutateAsync(payload);
      toast.success("Job created.");
      navigate("/jobs");
    } catch (error) {
      const message = getErrorMessage(error);
      setFormError(message);
      toast.error(message);
    }
  };

  const handleSaveAndAnalyze = async () => {
    setAnalysisError("");
    const payload = buildPayload();
    if (!payload) return;

    try {
      const created = await createMutation.mutateAsync(payload);
      setCreatedJobId(created.job_id);
      try {
        const analysis = await analyzeMutation.mutateAsync(created.job_id);
        setAnalysisResult(analysis);
        toast.success(
          `Job created and analyzed (${analysis.skill_count} ${
            analysis.skill_count === 1 ? "skill" : "skills"
          } detected).`
        );
      } catch (analyzeErr) {
        const message = getErrorMessage(analyzeErr);
        setAnalysisError(
          `Job was created, but JD analysis failed: ${message}`
        );
        toast.error(message);
      }
    } catch (createErr) {
      const message = getErrorMessage(createErr);
      setFormError(message);
      toast.error(message);
    }
  };

  const handleResetForAnother = () => {
    setForm(INITIAL_FORM);
    setFormError("");
    setCreatedJobId(null);
    setAnalysisResult(null);
    setAnalysisError("");
  };

  const isBusy = createMutation.isPending || analyzeMutation.isPending;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <header className="space-y-3">
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to jobs
        </Link>
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Hiring workspace
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Create job</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Define the role requirements and optionally extract key skills from the job description.
          </p>
        </div>
      </header>

      {!canCreateJob ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Permission required</CardTitle>
            <CardDescription>
              Only recruiters and administrators can create job postings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to="/jobs"
              className="inline-flex h-10 items-center rounded-md bg-[hsl(var(--primary))] px-4 text-sm font-medium text-[hsl(var(--primary-foreground))] hover:opacity-90"
            >
              Return to jobs
            </Link>
          </CardContent>
        </Card>
      ) : createdJobId && (analysisResult || analysisError) ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-xl">Job created</CardTitle>
            </div>
            <CardDescription>
              {form.title.trim()} has been saved to your hiring workspace.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {analysisError ? (
              <div
                className="border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-amber-900"
                role="alert"
              >
                {analysisError}
              </div>
            ) : analysisResult ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Extracted skills</h2>
                  <Badge variant="success">
                    {analysisResult.skill_count}{" "}
                    {analysisResult.skill_count === 1 ? "skill" : "skills"}
                  </Badge>
                </div>
                {analysisResult.skills.length > 0 ? (
                  <ul className="flex flex-wrap gap-2" aria-label="Extracted skills">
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
                  <p className="border-l-4 border-amber-500 bg-amber-50 p-3 text-sm text-amber-900">
                    No skills from the current skills catalog were detected in this description.
                  </p>
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
              <Button type="button" variant="outline" onClick={handleResetForAnother}>
                Create another job
              </Button>
              <Button type="button" onClick={() => navigate("/jobs")}>
                View all jobs
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Job details</CardTitle>
            <CardDescription>
              Provide position criteria for candidate matching and ranking.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void handleSave(event)} className="space-y-5">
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
                  placeholder="e.g. Senior Backend Engineer"
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Experience required (years)</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 3"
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
                    placeholder="e.g. Bachelor's Degree in Computer Science"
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

              <label className="block space-y-1.5 text-sm font-medium">
                <span>
                  Job description{" "}
                  <span className="text-rose-700" aria-hidden="true">
                    *
                  </span>
                </span>
                <Textarea
                  required
                  rows={8}
                  placeholder="Describe responsibilities, required technical stack, and qualifications..."
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                />
              </label>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
                <Link
                  to="/jobs"
                  className="inline-flex h-10 items-center rounded-md border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-4 text-sm font-medium hover:bg-[hsl(var(--accent))]"
                >
                  Cancel
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => void handleSaveAndAnalyze()}
                  className="gap-2"
                >
                  {analyzeMutation.isPending ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <WandSparkles className="h-4 w-4" aria-hidden="true" />
                  )}
                  Save &amp; Analyze JD
                </Button>
                <Button type="submit" disabled={isBusy} className="min-w-28">
                  {createMutation.isPending && !analyzeMutation.isPending && (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  Save job
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
