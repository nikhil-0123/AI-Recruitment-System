import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  LoaderCircle,
  PlusCircle,
  RefreshCw,
} from "lucide-react";
import toast from "react-hot-toast";

import { useAuth } from "@/features/auth";
import {
  downloadReportBlob,
  generateReport,
  getJobStatus,
  listJobs,
  listReports,
} from "@/shared/api/arasApi";
import { ApiError, type ReportFormat, type ReportResponse } from "@/shared/types";
import { Badge, type BadgeProps } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/Card";
import { Label } from "@/shared/components/ui/Label";
import { Select } from "@/shared/components/ui/Select";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { ErrorState } from "@/shared/components/feedback/ErrorState";

const FORMAT_OPTIONS: { value: ReportFormat; label: string }[] = [
  { value: "pdf", label: "PDF" },
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "XLSX" },
];

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function formatTimestamp(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function reportStatusVariant(status: string): BadgeProps["variant"] {
  switch (status.toLowerCase()) {
    case "completed":
      return "success";
    case "failed":
      return "destructive";
    case "pending":
    case "queued":
    case "started":
    case "processing":
      return "warning";
    default:
      return "secondary";
  }
}

export function ReportsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canGenerate = user?.role === "admin" || user?.role === "recruiter";

  const [selectedJobId, setSelectedJobId] = useState("");
  const [selectedFormat, setSelectedFormat] = useState<ReportFormat>("pdf");
  const [activeAsyncJobId, setActiveAsyncJobId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const notifiedJobIdRef = useRef<string | null>(null);

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobs(),
  });
  const reportsQuery = useQuery({
    queryKey: ["reports"],
    queryFn: () => listReports(),
  });

  const statusQuery = useQuery({
    queryKey: ["report-job-status", activeAsyncJobId],
    queryFn: () => getJobStatus(activeAsyncJobId!),
    enabled: Boolean(activeAsyncJobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status?.toUpperCase();
      if (status === "COMPLETED" || status === "FAILED") {
        return false;
      }
      return 1500;
    },
  });

  const generateMutation = useMutation({
    mutationFn: ({ jobId, format }: { jobId: string; format: ReportFormat }) =>
      generateReport(jobId, format),
  });

  useEffect(() => {
    if (!activeAsyncJobId || !statusQuery.data) return;
    if (notifiedJobIdRef.current === activeAsyncJobId) return;

    const status = statusQuery.data.status.toUpperCase();
    if (status === "COMPLETED") {
      notifiedJobIdRef.current = activeAsyncJobId;
      toast.success("Report generated successfully.");
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
    } else if (status === "FAILED") {
      notifiedJobIdRef.current = activeAsyncJobId;
      toast.error(statusQuery.data.error_message || "Report generation failed.");
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
    }
  }, [activeAsyncJobId, statusQuery.data, queryClient]);

  useEffect(() => {
    if (!activeAsyncJobId || !statusQuery.isError) return;
    if (notifiedJobIdRef.current === activeAsyncJobId) return;
    notifiedJobIdRef.current = activeAsyncJobId;
    toast.error(errorMessage(statusQuery.error));
  }, [activeAsyncJobId, statusQuery.isError, statusQuery.error]);

  const jobTitles = useMemo(
    () => new Map((jobsQuery.data ?? []).map((job) => [job.id, job.title])),
    [jobsQuery.data]
  );

  const jobOptions = useMemo(
    () =>
      (jobsQuery.data ?? []).map((job) => ({
        value: job.id,
        label: `${job.title} (${job.status})`,
      })),
    [jobsQuery.data]
  );

  const currentJobStatus = statusQuery.data?.status?.toUpperCase();
  const isPolling =
    Boolean(activeAsyncJobId) &&
    !statusQuery.isError &&
    currentJobStatus !== "COMPLETED" &&
    currentJobStatus !== "FAILED";
  const isGenerating = generateMutation.isPending || isPolling;

  const handleGenerate = async () => {
    if (!selectedJobId) {
      toast.error("Please select a job first.");
      return;
    }

    notifiedJobIdRef.current = null;
    try {
      const response = await generateMutation.mutateAsync({
        jobId: selectedJobId,
        format: selectedFormat,
      });

      if (response.async_job_id) {
        if (activeAsyncJobId === response.async_job_id) {
          await queryClient.invalidateQueries({
            queryKey: ["report-job-status", response.async_job_id],
          });
        } else {
          setActiveAsyncJobId(response.async_job_id);
        }
      } else if (response.status.toUpperCase() === "FAILED") {
        toast.error("Report generation failed.");
      } else {
        toast.success("Report generated successfully.");
        void queryClient.invalidateQueries({ queryKey: ["reports"] });
      }
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleDownload = async (report: ReportResponse) => {
    setDownloadingId(report.id);
    try {
      const blob = await downloadReportBlob(report.id);
      const url = URL.createObjectURL(blob);
      const ext = report.report_type.trim().toLowerCase() || "pdf";
      const link = document.createElement("a");
      link.href = url;
      link.download = `report_${report.id}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 animate-in fade-in-50">
      <header className="flex flex-col gap-3 border-b border-[hsl(var(--border))] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Exports &amp; summaries
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Reports</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Generate and download structured recruitment reports in PDF, CSV, or XLSX formats.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void reportsQuery.refetch()}
          disabled={reportsQuery.isFetching}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            size={16}
            className={reportsQuery.isFetching ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </header>

      {canGenerate && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Generate Report</CardTitle>
            <CardDescription>
              Select a job opening and output format to generate a candidate ranking report.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
              <div className="space-y-2 sm:col-span-1">
                <Label htmlFor="report-job-select">Job Opening</Label>
                <Select
                  id="report-job-select"
                  value={selectedJobId}
                  onChange={(event) => setSelectedJobId(event.target.value)}
                  placeholder={jobsQuery.isPending ? "Loading jobs..." : "Select a job"}
                  options={jobOptions}
                  disabled={jobsQuery.isPending || jobsQuery.isError}
                />
              </div>

              <div className="space-y-2 sm:col-span-1">
                <Label htmlFor="report-format-select">Format</Label>
                <Select
                  id="report-format-select"
                  value={selectedFormat}
                  onChange={(event) => setSelectedFormat(event.target.value as ReportFormat)}
                  options={FORMAT_OPTIONS}
                />
              </div>

              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={!selectedJobId || isGenerating || jobsQuery.isError}
                  className="w-full gap-2 sm:w-auto"
                >
                  {isGenerating ? (
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <PlusCircle size={16} aria-hidden="true" />
                  )}
                  {isGenerating ? "Generating..." : "Generate Report"}
                </Button>
              </div>
            </div>

            {jobsQuery.isError && (
              <p className="mt-3 text-sm text-rose-700" role="alert">
                Could not load jobs: {errorMessage(jobsQuery.error)}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-emerald-700" aria-hidden="true" />
            <CardTitle className="text-lg">Generated Reports</CardTitle>
          </div>
          <CardDescription>
            Previously generated hiring reports available for download.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {reportsQuery.isPending ? (
            <div
              className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              <span>Loading reports...</span>
            </div>
          ) : reportsQuery.isError ? (
            <ErrorState
              className="min-h-56"
              title="Unable to load reports"
              description={errorMessage(reportsQuery.error)}
              onRetry={() => void reportsQuery.refetch()}
            />
          ) : reportsQuery.data.length === 0 ? (
            <EmptyState
              className="min-h-56"
              title="No reports yet"
              description={
                canGenerate
                  ? "Select a job above and generate your first report."
                  : "Reports generated by recruiters or admins will appear here."
              }
              icon={<FileSpreadsheet className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Job Title
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Format
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Generated
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--border))]">
                  {reportsQuery.data.map((report) => {
                    const jobTitle = report.job_id
                      ? (jobTitles.get(report.job_id) ?? "Unknown job")
                      : "General report";
                    const isCompleted = report.status.toLowerCase() === "completed";
                    const isDownloading = downloadingId === report.id;

                    return (
                      <tr key={report.id} className="hover:bg-[hsl(var(--muted))]/50">
                        <td className="px-4 py-3.5 font-medium">{jobTitle}</td>
                        <td className="px-4 py-3.5">
                          <Badge variant="outline" className="uppercase">
                            {report.report_type}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge
                            variant={reportStatusVariant(report.status)}
                            className="capitalize"
                          >
                            {report.status.toLowerCase()}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 text-[hsl(var(--muted-foreground))]">
                          {formatTimestamp(report.generated_at ?? report.created_at)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!isCompleted || isDownloading}
                            onClick={() => void handleDownload(report)}
                            className="gap-1.5"
                          >
                            {isDownloading ? (
                              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Download size={14} aria-hidden="true" />
                            )}
                            Download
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
    </section>
  );
}
