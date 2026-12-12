import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  FileText,
  Files,
  LoaderCircle,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import {
  createCandidate,
  deleteResume,
  getJobStatus,
  listCandidates,
  listResumes,
  uploadBulkResumes,
  uploadResume,
} from "@/shared/api/arasApi";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { Badge } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { Modal } from "@/shared/components/ui/Modal";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { Select } from "@/shared/components/ui/Select";
import {
  ApiError,
  type BulkResumeUploadResponse,
  type Candidate,
  type Resume,
} from "@/shared/types";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_BULK_FILES = 100;
const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const TERMINAL_BULK_STATUSES = new Set(["COMPLETED", "PARTIAL", "FAILED"]);

type UploadTab = "single" | "bulk";

function isAllowedResumeFile(file: File): boolean {
  if (ALLOWED_FILE_TYPES.has(file.type)) return true;
  if (!file.type) {
    const lower = file.name.toLowerCase();
    return lower.endsWith(".pdf") || lower.endsWith(".docx");
  }
  return false;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function statusDetails(status: string): {
  label: string;
  variant: "success" | "destructive" | "secondary" | "warning";
  Icon: typeof Clock3;
} {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return { label: "Parsed", variant: "success", Icon: CheckCircle2 };
    case "FAILED":
      return { label: "Failed", variant: "destructive", Icon: CircleAlert };
    case "STARTED":
      return { label: "Processing", variant: "secondary", Icon: LoaderCircle };
    default:
      return { label: "Queued", variant: "warning", Icon: Clock3 };
  }
}

function bulkStatusBadgeVariant(
  status: string
): "success" | "warning" | "destructive" | "secondary" {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "success";
    case "PARTIAL":
      return "warning";
    case "FAILED":
      return "destructive";
    default:
      return "secondary";
  }
}

function bulkProgressValue(status: string): number {
  switch (status.toUpperCase()) {
    case "COMPLETED":
    case "PARTIAL":
    case "FAILED":
      return 100;
    case "STARTED":
      return 60;
    case "QUEUED":
    case "PENDING":
      return 20;
    default:
      return 10;
  }
}

function formatFileSize(size: number | null): string {
  if (size === null) return "—";
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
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
  const singleFileInputRef = useRef<HTMLInputElement | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);
  const notifiedBulkJobIdRef = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<UploadTab>("single");

  // Single upload state
  const [candidateId, setCandidateId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [isSingleDragging, setIsSingleDragging] = useState(false);

  // Bulk upload state
  const [bulkCandidateId, setBulkCandidateId] = useState("");
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  const [bulkError, setBulkError] = useState("");
  const [isBulkDragging, setIsBulkDragging] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkResumeUploadResponse | null>(null);

  // Candidate creation modal state
  const [isCandidateFormOpen, setIsCandidateFormOpen] = useState(false);
  const [candidateName, setCandidateName] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidateError, setCandidateError] = useState("");

  // Delete confirmation modal state
  const [deletingResume, setDeletingResume] = useState<Resume | null>(null);

  const candidatesQuery = useQuery({
    queryKey: ["candidates"],
    queryFn: () => listCandidates({ page_size: 100 }),
  });

  const resumesQuery = useQuery({
    queryKey: ["resumes"],
    queryFn: () => listResumes({ page_size: 100 }),
    refetchInterval: (query) =>
      query.state.data?.some((resume) =>
        ["PENDING", "STARTED", "QUEUED"].includes(resume.parsing_status.toUpperCase())
      )
        ? 3000
        : false,
  });

  const bulkStatusQuery = useQuery({
    queryKey: ["bulk-upload-job", bulkResult?.parent_job_id],
    queryFn: () => getJobStatus(bulkResult!.parent_job_id),
    enabled: Boolean(bulkResult?.parent_job_id),
    refetchInterval: (query) => {
      const status = query.state.data?.status.toUpperCase();
      if (status && TERMINAL_BULK_STATUSES.has(status)) {
        return false;
      }
      return 1500;
    },
  });

  useEffect(() => {
    const jobStatus = bulkStatusQuery.data;
    if (!jobStatus) return;

    const normalized = jobStatus.status.toUpperCase();
    if (!TERMINAL_BULK_STATUSES.has(normalized)) return;
    if (notifiedBulkJobIdRef.current === jobStatus.job_id) return;

    notifiedBulkJobIdRef.current = jobStatus.job_id;
    void queryClient.invalidateQueries({ queryKey: ["resumes"] });
    void queryClient.invalidateQueries({ queryKey: ["candidates"] });

    if (normalized === "COMPLETED") {
      toast.success("Bulk resume upload processing completed.");
    } else if (normalized === "PARTIAL") {
      toast("Bulk resume upload finished with partial results.");
    } else if (normalized === "FAILED") {
      toast.error(jobStatus.error_message || "Bulk resume upload failed.");
    }
  }, [bulkStatusQuery.data, queryClient]);

  const refreshResumes = () => queryClient.invalidateQueries({ queryKey: ["resumes"] });

  const uploadMutation = useMutation({
    mutationFn: ({
      candidateId: id,
      file: selectedFile,
    }: {
      candidateId: string;
      file: File;
    }) => uploadResume(id, selectedFile),
    onSuccess: refreshResumes,
  });

  const bulkUploadMutation = useMutation({
    mutationFn: ({ files, cid }: { files: File[]; cid?: string }) =>
      uploadBulkResumes(files, cid),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["resumes"] }),
        queryClient.invalidateQueries({ queryKey: ["candidates"] }),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (resumeId: string) => deleteResume(resumeId),
    onSuccess: refreshResumes,
  });

  const createCandidateMutation = useMutation({
    mutationFn: createCandidate,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["candidates"] });
      setCandidateId(created.candidate_id);
      setIsCandidateFormOpen(false);
      setCandidateName("");
      setCandidateEmail("");
      setCandidateError("");
      toast.success("Candidate created.");
    },
  });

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

  const resumes = resumesQuery.data ?? [];
  const isParsing = resumes.some((resume) =>
    ["PENDING", "STARTED", "QUEUED"].includes(resume.parsing_status.toUpperCase())
  );

  const validateSingleFile = (selected: File | null): File | null => {
    setUploadError("");
    if (!selected) return null;
    if (!isAllowedResumeFile(selected)) {
      setUploadError("Choose a PDF or DOCX file.");
      return null;
    }
    if (selected.size > MAX_FILE_SIZE) {
      setUploadError("The file must be 10 MB or smaller.");
      return null;
    }
    return selected;
  };

  const handleSingleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    const valid = validateSingleFile(selected);
    setFile(valid);
    if (!valid) {
      event.target.value = "";
    }
  };

  const handleSingleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsSingleDragging(false);
    const dropped = event.dataTransfer.files?.[0] ?? null;
    const valid = validateSingleFile(dropped);
    setFile(valid);
  };

  const handleSingleUpload = async (event: FormEvent<HTMLFormElement>) => {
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
      if (singleFileInputRef.current) {
        singleFileInputRef.current.value = "";
      }
      toast.success("Resume uploaded and queued for parsing.");
    } catch (error) {
      const message = errorMessage(error);
      setUploadError(message);
      toast.error(message);
    }
  };

  const addBulkFiles = (incoming: FileList | File[]) => {
    setBulkError("");
    const incomingList = Array.from(incoming);
    if (incomingList.length === 0) return;

    setBulkFiles((prev) => {
      const combined = [...prev, ...incomingList];
      if (combined.length > MAX_BULK_FILES) {
        setBulkError(`Maximum ${MAX_BULK_FILES} files allowed per bulk upload.`);
        return prev;
      }
      return combined;
    });
  };

  const handleBulkFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      addBulkFiles(event.target.files);
    }
    event.target.value = "";
  };

  const handleBulkDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsBulkDragging(false);
    if (event.dataTransfer.files) {
      addBulkFiles(event.dataTransfer.files);
    }
  };

  const removeBulkFile = (index: number) => {
    setBulkFiles((prev) => prev.filter((_, idx) => idx !== index));
    setBulkError("");
  };

  const handleBulkUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBulkError("");

    if (bulkFiles.length === 0) {
      setBulkError("Select at least one resume file for bulk upload.");
      return;
    }
    if (bulkFiles.length > MAX_BULK_FILES) {
      setBulkError(`Maximum ${MAX_BULK_FILES} files allowed per bulk upload.`);
      return;
    }

    try {
      notifiedBulkJobIdRef.current = null;
      const result = await bulkUploadMutation.mutateAsync({
        files: bulkFiles,
        cid: bulkCandidateId || undefined,
      });
      setBulkResult(result);
      setBulkFiles([]);
      if (result.queued_count > 0) {
        toast.success(`Queued ${result.queued_count} resume(s) for parsing.`);
      } else {
        toast.error("All files were skipped due to validation errors.");
      }
    } catch (error) {
      const message = errorMessage(error);
      setBulkError(message);
      toast.error(message);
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
      const message = errorMessage(error);
      setCandidateError(message);
      toast.error(message);
    }
  };

  const confirmDeleteResume = async () => {
    if (!deletingResume) return;
    try {
      await deleteMutation.mutateAsync(deletingResume.id);
      toast.success(`Deleted "${deletingResume.file_name}".`);
      setDeletingResume(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const candidateQueryError = candidatesQuery.isError
    ? errorMessage(candidatesQuery.error)
    : "";
  const isUploadPending = uploadMutation.isPending;
  const isBulkPending = bulkUploadMutation.isPending;
  const currentBulkJobStatus = bulkStatusQuery.data?.status ?? (bulkResult ? "QUEUED" : "");

  return (
    <section className="mx-auto w-full max-w-7xl space-y-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Candidate files
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Resumes</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Upload single or bulk resumes and track parsing status.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            void Promise.all([candidatesQuery.refetch(), resumesQuery.refetch()])
          }
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </Button>
      </header>

      <div className="space-y-4 border-y border-[hsl(var(--border))] py-5">
        <div
          role="tablist"
          aria-label="Resume upload mode"
          className="inline-flex rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--muted))] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "single"}
            onClick={() => setActiveTab("single")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "single"
                ? "bg-[hsl(var(--background))] text-[hsl(var(--foreground))] shadow-sm"
                : "text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
            }`}
          >
            <Upload size={15} aria-hidden="true" />
            Single upload
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "bulk"}
            onClick={() => setActiveTab("bulk")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "bulk"
                ? "bg-[hsl(var(--background))] text-[hsl(var(--foreground))] shadow-sm"
                : "text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
            }`}
          >
            <Files size={15} aria-hidden="true" />
            Bulk upload
          </button>
        </div>

        {activeTab === "single" ? (
          <form onSubmit={(event) => void handleSingleUpload(event)} className="space-y-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
              <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
                <span>Candidate</span>
                <Select
                  aria-label="Candidate"
                  value={candidateId}
                  onChange={(event) => setCandidateId(event.target.value)}
                  disabled={
                    candidatesQuery.isPending ||
                    candidatesQuery.isError ||
                    (candidatesQuery.data?.length ?? 0) === 0
                  }
                >
                  <option value="">
                    {candidatesQuery.isPending
                      ? "Loading candidates…"
                      : "Select a candidate"}
                  </option>
                  {(candidatesQuery.data ?? []).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.full_name}
                      {candidate.email ? ` · ${candidate.email}` : ""}
                    </option>
                  ))}
                </Select>
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsCandidateFormOpen(true);
                    setCandidateError("");
                  }}
                  className="inline-flex h-10 items-center gap-1 rounded-md border border-[hsl(var(--input))] px-3 text-sm font-medium text-emerald-800 hover:bg-[hsl(var(--secondary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus size={14} aria-hidden="true" /> Add candidate
                </button>
              </div>
            </div>

            <div
              onDragEnter={(event) => {
                event.preventDefault();
                setIsSingleDragging(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setIsSingleDragging(true);
              }}
              onDragLeave={() => setIsSingleDragging(false)}
              onDrop={handleSingleDrop}
              data-testid="single-dropzone"
              className={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                isSingleDragging
                  ? "border-emerald-600 bg-emerald-50/60"
                  : "border-[hsl(var(--border))] bg-[hsl(var(--background))]"
              }`}
            >
              <Upload className="h-6 w-6 text-emerald-700" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  Drag and drop a resume here, or choose a file
                </p>
                <p className="text-xs text-[hsl(var(--muted-foreground))]">
                  PDF or DOCX · 10 MB maximum
                </p>
              </div>
              <label className="cursor-pointer">
                <span className="sr-only">Resume file</span>
                <Input
                  ref={singleFileInputRef}
                  aria-label="Resume file"
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleSingleFileChange}
                  disabled={isUploadPending}
                  className="max-w-xs file:mr-3 file:font-medium"
                />
              </label>
              {file && (
                <div className="flex items-center gap-2 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-3 py-1.5 text-xs">
                  <span className="font-medium">{file.name}</span>
                  <span className="text-[hsl(var(--muted-foreground))]">
                    ({formatFileSize(file.size)})
                  </span>
                  <button
                    type="button"
                    aria-label="Remove selected file"
                    onClick={() => {
                      setFile(null);
                      if (singleFileInputRef.current) {
                        singleFileInputRef.current.value = "";
                      }
                    }}
                    className="rounded p-0.5 text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={
                  isUploadPending ||
                  candidatesQuery.isError ||
                  (candidatesQuery.data?.length ?? 0) === 0
                }
                className="gap-2"
              >
                {isUploadPending ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={16} aria-hidden="true" />
                )}
                {isUploadPending ? "Uploading" : "Upload resume"}
              </Button>
            </div>

            {(uploadError || candidateQueryError) && (
              <p className="text-sm text-rose-800" role="alert">
                {uploadError || candidateQueryError}
              </p>
            )}
          </form>
        ) : (
          <form onSubmit={(event) => void handleBulkUpload(event)} className="space-y-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
              <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
                <span>
                  Candidate{" "}
                  <span className="font-normal text-[hsl(var(--muted-foreground))]">
                    (optional — auto-created from filename if omitted)
                  </span>
                </span>
                <Select
                  aria-label="Bulk upload candidate"
                  value={bulkCandidateId}
                  onChange={(event) => setBulkCandidateId(event.target.value)}
                  disabled={isBulkPending}
                >
                  <option value="">Auto-create candidate from filename</option>
                  {(candidatesQuery.data ?? []).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.full_name}
                      {candidate.email ? ` · ${candidate.email}` : ""}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            <div
              onDragEnter={(event) => {
                event.preventDefault();
                setIsBulkDragging(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setIsBulkDragging(true);
              }}
              onDragLeave={() => setIsBulkDragging(false)}
              onDrop={handleBulkDrop}
              data-testid="bulk-dropzone"
              className={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                isBulkDragging
                  ? "border-emerald-600 bg-emerald-50/60"
                  : "border-[hsl(var(--border))] bg-[hsl(var(--background))]"
              }`}
            >
              <Files className="h-6 w-6 text-emerald-700" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  Drag and drop up to {MAX_BULK_FILES} resumes, or select multiple files
                </p>
                <p className="text-xs text-[hsl(var(--muted-foreground))]">
                  PDF or DOCX · 10 MB maximum per file · up to {MAX_BULK_FILES} files
                </p>
              </div>
              <label className="cursor-pointer">
                <span className="sr-only">Bulk resume files</span>
                <Input
                  ref={bulkFileInputRef}
                  aria-label="Bulk resume files"
                  type="file"
                  multiple
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleBulkFilesChange}
                  disabled={isBulkPending}
                  className="max-w-xs file:mr-3 file:font-medium"
                />
              </label>
            </div>

            {bulkFiles.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>
                    {bulkFiles.length} / {MAX_BULK_FILES} file(s) selected
                  </span>
                  <button
                    type="button"
                    onClick={() => setBulkFiles([])}
                    className="text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
                  >
                    Clear all
                  </button>
                </div>
                <ul className="max-h-40 divide-y divide-[hsl(var(--border))] overflow-y-auto text-xs">
                  {bulkFiles.map((selectedFile, index) => (
                    <li
                      key={`${selectedFile.name}-${index}`}
                      className="flex items-center justify-between gap-3 py-1.5"
                    >
                      <span className="truncate font-medium">{selectedFile.name}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[hsl(var(--muted-foreground))]">
                          {formatFileSize(selectedFile.size)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${selectedFile.name}`}
                          onClick={() => removeBulkFile(index)}
                          className="rounded p-0.5 text-[hsl(var(--muted-foreground))] hover:text-rose-700"
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="submit" disabled={isBulkPending} className="gap-2">
                {isBulkPending ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Files size={16} aria-hidden="true" />
                )}
                {isBulkPending ? "Uploading batch…" : "Upload bulk resumes"}
              </Button>
            </div>

            {bulkError && (
              <p className="text-sm text-rose-800" role="alert">
                {bulkError}
              </p>
            )}

            {bulkResult && (
              <div
                aria-label="Bulk upload results"
                className="space-y-4 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Batch upload status</h3>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Job ID: {bulkResult.parent_job_id}
                    </p>
                  </div>
                  <Badge variant={bulkStatusBadgeVariant(currentBulkJobStatus)}>
                    {currentBulkJobStatus}
                  </Badge>
                </div>

                <ProgressBar
                  value={bulkProgressValue(currentBulkJobStatus)}
                  label="Batch progress"
                  showValue
                  variant={
                    currentBulkJobStatus.toUpperCase() === "FAILED"
                      ? "destructive"
                      : currentBulkJobStatus.toUpperCase() === "PARTIAL"
                        ? "warning"
                        : "success"
                  }
                />

                <div className="flex flex-wrap gap-3 text-xs">
                  <Badge variant="success">{bulkResult.queued_count} queued</Badge>
                  <Badge
                    variant={
                      bulkResult.skipped.length > 0 ? "warning" : "secondary"
                    }
                  >
                    {bulkResult.skipped.length} skipped
                  </Badge>
                </div>

                {bulkStatusQuery.data?.error_message && (
                  <p className="text-xs text-rose-800" role="alert">
                    {bulkStatusQuery.data.error_message}
                  </p>
                )}

                {bulkResult.skipped.length > 0 && (
                  <div className="space-y-1.5 border-t border-[hsl(var(--border))] pt-3">
                    <p className="text-xs font-semibold text-amber-800">
                      Skipped files
                    </p>
                    <ul className="space-y-1 text-xs">
                      {bulkResult.skipped.map((item, idx) => (
                        <li
                          key={`${item.file_name}-${idx}`}
                          className="flex items-start justify-between gap-3 rounded bg-amber-50 px-2.5 py-1.5 text-amber-900"
                        >
                          <span className="font-medium">{item.file_name}</span>
                          <span>{item.error}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </div>

      <section aria-labelledby="resume-list-title" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="resume-list-title" className="text-lg font-semibold">
            Uploaded resumes
          </h2>
          {isParsing && (
            <span
              className="inline-flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              Checking parse status
            </span>
          )}
        </div>

        {resumesQuery.isPending ? (
          <div
            className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
            role="status"
          >
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            Loading resumes
          </div>
        ) : resumesQuery.isError ? (
          <div
            className="border-l-4 border-rose-600 bg-rose-50 p-4 text-sm text-rose-900"
            role="alert"
          >
            <p>{errorMessage(resumesQuery.error)}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void resumesQuery.refetch()}
              className="mt-3"
            >
              Try again
            </Button>
          </div>
        ) : resumes.length === 0 ? (
          <EmptyState
            className="min-h-64 border-0"
            title="No resumes uploaded"
            description="Uploaded files and their parsing status will appear here."
            icon={<FileText className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
          />
        ) : (
          <div className="overflow-x-auto border-y border-[hsl(var(--border))]">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="border-b border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    File
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Candidate
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Size
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Uploaded
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Parsing
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {resumes.map((resume: Resume) => {
                  const status = statusDetails(resume.parsing_status);
                  const StatusIcon = status.Icon;
                  return (
                    <tr key={resume.id} className="hover:bg-[hsl(var(--muted))]/50">
                      <td className="max-w-[300px] px-4 py-4 font-medium">
                        <span className="block truncate" title={resume.file_name}>
                          {resume.file_name}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                        {candidateNames.get(resume.candidate_id) ??
                          "Candidate record unavailable"}
                      </td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                        {formatFileSize(resume.file_size)}
                      </td>
                      <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                        {formatDate(resume.uploaded_at)}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant={status.variant} className="gap-1.5">
                          <StatusIcon
                            size={13}
                            className={
                              resume.parsing_status.toUpperCase() === "STARTED"
                                ? "animate-spin"
                                : ""
                            }
                            aria-hidden="true"
                          />
                          {status.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          title={`Delete ${resume.file_name}`}
                          aria-label={`Delete ${resume.file_name}`}
                          disabled={deleteMutation.isPending}
                          onClick={() => setDeletingResume(resume)}
                          className="rounded p-2 text-[hsl(var(--muted-foreground))] hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        isOpen={isCandidateFormOpen}
        onClose={() => {
          if (!createCandidateMutation.isPending) setIsCandidateFormOpen(false);
        }}
        title="Add candidate"
        description="Create a profile to attach the resume to."
        size="md"
      >
        <form onSubmit={(event) => void handleCreateCandidate(event)} className="space-y-4">
          {candidateError && (
            <p
              className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              role="alert"
            >
              {candidateError}
            </p>
          )}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Full name</span>
            <Input
              required
              maxLength={255}
              value={candidateName}
              onChange={(event) => setCandidateName(event.target.value)}
              autoFocus
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              Email{" "}
              <span className="font-normal text-[hsl(var(--muted-foreground))]">
                Optional
              </span>
            </span>
            <Input
              type="email"
              maxLength={255}
              value={candidateEmail}
              onChange={(event) => setCandidateEmail(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-3 border-t border-[hsl(var(--border))] pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCandidateFormOpen(false)}
              disabled={createCandidateMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createCandidateMutation.isPending}
              className="min-w-32"
            >
              {createCandidateMutation.isPending && (
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Create candidate
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deletingResume)}
        onClose={() => {
          if (!deleteMutation.isPending) setDeletingResume(null);
        }}
        title="Delete resume"
        description={
          deletingResume
            ? `Are you sure you want to delete "${deletingResume.file_name}"? This action cannot be undone.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingResume(null)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmDeleteResume()}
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
          The stored resume file and its parsing record will be permanently deleted.
        </p>
      </Modal>
    </section>
  );
}
