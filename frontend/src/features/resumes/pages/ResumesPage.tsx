import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Clock3, FileText, LoaderCircle, Plus, RefreshCw, Upload, X } from "lucide-react";

import { ApiError } from "@/shared/types";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { createCandidate, listCandidates, listResumes, uploadResume, type Candidate, type Resume } from "../api/resumesService";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function statusDetails(status: string): { label: string; className: string; Icon: typeof Clock3 } {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return { label: "Parsed", className: "text-emerald-800 bg-emerald-50", Icon: CheckCircle2 };
    case "FAILED":
      return { label: "Failed", className: "text-rose-800 bg-rose-50", Icon: CircleAlert };
    case "STARTED":
      return { label: "Processing", className: "text-sky-800 bg-sky-50", Icon: LoaderCircle };
    default:
      return { label: "Queued", className: "text-amber-800 bg-amber-50", Icon: Clock3 };
  }
}

function formatFileSize(size: number | null): string {
  if (size === null) return "—";
  return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function ResumesPage() {
  const queryClient = useQueryClient();
  const [candidateId, setCandidateId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [isCandidateFormOpen, setIsCandidateFormOpen] = useState(false);
  const [candidateName, setCandidateName] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidateError, setCandidateError] = useState("");

  const candidatesQuery = useQuery({ queryKey: ["candidates"], queryFn: listCandidates });
  const resumesQuery = useQuery({
    queryKey: ["resumes"],
    queryFn: listResumes,
    refetchInterval: (query) => query.state.data?.some((resume) => ["PENDING", "STARTED", "QUEUED"].includes(resume.parsing_status.toUpperCase())) ? 3000 : false,
  });

  const refreshResumes = () => queryClient.invalidateQueries({ queryKey: ["resumes"] });
  const uploadMutation = useMutation({ mutationFn: ({ candidateId: id, file: selectedFile }: { candidateId: string; file: File }) => uploadResume(id, selectedFile), onSuccess: refreshResumes });
  const createCandidateMutation = useMutation({
    mutationFn: createCandidate,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["candidates"] });
      setCandidateId(created.candidate_id);
      setIsCandidateFormOpen(false);
      setCandidateName("");
      setCandidateEmail("");
      setCandidateError("");
    },
  });

  const candidateNames = useMemo(() => new Map((candidatesQuery.data ?? []).map((candidate: Candidate) => [candidate.id, candidate.full_name])), [candidatesQuery.data]);
  const resumes = resumesQuery.data ?? [];
  const isParsing = resumes.some((resume) => ["PENDING", "STARTED", "QUEUED"].includes(resume.parsing_status.toUpperCase()));

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setUploadError("");
    if (selected && !ALLOWED_FILE_TYPES.has(selected.type)) {
      setUploadError("Choose a PDF or DOCX file.");
      setFile(null);
      event.target.value = "";
      return;
    }
    if (selected && selected.size > MAX_FILE_SIZE) {
      setUploadError("The file must be 10 MB or smaller.");
      setFile(null);
      event.target.value = "";
      return;
    }
    setFile(selected);
  };

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError("");
    if (!candidateId) {
      setUploadError("Select a candidate before uploading.");
      return;
    }
    if (!file) {
      setUploadError("Choose a resume file to upload.");
      return;
    }
    try {
      await uploadMutation.mutateAsync({ candidateId, file });
      setFile(null);
      event.currentTarget.reset();
    } catch (error) {
      setUploadError(errorMessage(error));
    }
  };

  const handleCreateCandidate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCandidateError("");
    const fullName = candidateName.trim();
    if (!fullName) {
      setCandidateError("Candidate name is required.");
      return;
    }
    try {
      await createCandidateMutation.mutateAsync({
        full_name: fullName,
        ...(candidateEmail.trim() ? { email: candidateEmail.trim() } : {}),
      });
    } catch (error) {
      setCandidateError(errorMessage(error));
    }
  };

  const candidateQueryError = candidatesQuery.isError ? errorMessage(candidatesQuery.error) : "";
  const isUploadPending = uploadMutation.isPending;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Candidate files</p>
          <h1 className="mt-1 text-3xl font-semibold">Resumes</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">Upload documents and track parsing status.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => void Promise.all([candidatesQuery.refetch(), resumesQuery.refetch()])} className="gap-2 self-start sm:self-auto">
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </Button>
      </header>

      <form onSubmit={(event) => void handleUpload(event)} className="space-y-4 border-y border-[hsl(var(--border))] py-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
            <span>Candidate</span>
            <select
              value={candidateId}
              onChange={(event) => setCandidateId(event.target.value)}
              disabled={candidatesQuery.isPending || candidatesQuery.isError || (candidatesQuery.data?.length ?? 0) === 0}
              className="h-10 w-full border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <option value="">{candidatesQuery.isPending ? "Loading candidates…" : "Select a candidate"}</option>
              {(candidatesQuery.data ?? []).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name}{candidate.email ? ` · ${candidate.email}` : ""}</option>)}
            </select>
          </label>
          <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
            <span>Resume file</span>
            <Input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={handleFileChange} disabled={isUploadPending} className="file:mr-3 file:font-medium" />
          </label>
          <Button type="submit" disabled={isUploadPending || candidatesQuery.isError || (candidatesQuery.data?.length ?? 0) === 0} className="gap-2 lg:mb-0">
            {isUploadPending ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
            {isUploadPending ? "Uploading" : "Upload resume"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[hsl(var(--muted-foreground))]">
          <span>{file ? `${file.name} · ${formatFileSize(file.size)}` : "PDF or DOCX · 10 MB maximum"}</span>
          <button type="button" onClick={() => { setIsCandidateFormOpen(true); setCandidateError(""); }} className="inline-flex items-center gap-1 font-medium text-emerald-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus size={14} aria-hidden="true" /> Add candidate
          </button>
        </div>
        {(uploadError || candidateQueryError) && <p className="text-sm text-rose-800" role="alert">{uploadError || candidateQueryError}</p>}
      </form>

      <section aria-labelledby="resume-list-title" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="resume-list-title" className="text-lg font-semibold">Uploaded resumes</h2>
          {isParsing && <span className="inline-flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={14} className="animate-spin" aria-hidden="true" />Checking parse status</span>}
        </div>

        {resumesQuery.isPending ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]" role="status"><LoaderCircle size={18} className="animate-spin" aria-hidden="true" />Loading resumes</div>
        ) : resumesQuery.isError ? (
          <div className="border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900" role="alert">
            <p>{errorMessage(resumesQuery.error)}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void resumesQuery.refetch()} className="mt-3">Try again</Button>
          </div>
        ) : resumes.length === 0 ? (
          <EmptyState className="min-h-64 border-0" title="No resumes uploaded" description="Uploaded files and their parsing status will appear here." icon={<FileText className="h-6 w-6 text-emerald-700" aria-hidden="true" />} />
        ) : (
          <div className="overflow-x-auto border-y border-[hsl(var(--border))]">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead className="border-b border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">File</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Candidate</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Size</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Uploaded</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Parsing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {resumes.map((resume: Resume) => {
                  const status = statusDetails(resume.parsing_status);
                  const StatusIcon = status.Icon;
                  return (
                    <tr key={resume.id} className="hover:bg-[hsl(var(--muted))]/50">
                      <td className="max-w-[320px] px-4 py-4 font-medium"><span className="block truncate" title={resume.file_name}>{resume.file_name}</span></td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">{candidateNames.get(resume.candidate_id) ?? "Candidate record unavailable"}</td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">{formatFileSize(resume.file_size)}</td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">{formatDate(resume.uploaded_at)}</td>
                      <td className="px-4 py-4"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${status.className}`}><StatusIcon size={14} className={resume.parsing_status.toUpperCase() === "STARTED" ? "animate-spin" : ""} aria-hidden="true" />{status.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isCandidateFormOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !createCandidateMutation.isPending) setIsCandidateFormOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="candidate-form-title" className="my-auto w-full max-w-lg bg-[hsl(var(--background))] shadow-xl">
            <header className="flex items-start justify-between border-b border-[hsl(var(--border))] px-6 py-5">
              <div>
                <h2 id="candidate-form-title" className="text-xl font-semibold">Add candidate</h2>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">Create a profile to attach the resume to.</p>
              </div>
              <button type="button" onClick={() => setIsCandidateFormOpen(false)} disabled={createCandidateMutation.isPending} aria-label="Close dialog" className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X size={18} aria-hidden="true" /></button>
            </header>
            <form onSubmit={(event) => void handleCreateCandidate(event)} className="space-y-4 px-6 py-5">
              {candidateError && <p className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900" role="alert">{candidateError}</p>}
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Full name</span>
                <Input required maxLength={255} value={candidateName} onChange={(event) => setCandidateName(event.target.value)} autoFocus />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Email <span className="font-normal text-[hsl(var(--muted-foreground))]">Optional</span></span>
                <Input type="email" maxLength={255} value={candidateEmail} onChange={(event) => setCandidateEmail(event.target.value)} />
              </label>
              <footer className="flex justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
                <Button type="button" variant="outline" onClick={() => setIsCandidateFormOpen(false)} disabled={createCandidateMutation.isPending}>Cancel</Button>
                <Button type="submit" disabled={createCandidateMutation.isPending} className="min-w-32">
                  {createCandidateMutation.isPending && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Create candidate
                </Button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}