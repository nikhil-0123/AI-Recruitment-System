import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Database,
  LoaderCircle,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";

import { getAdminHealth, listAuditLogs } from "@/shared/api/arasApi";
import { ApiError, type SubsystemStatus } from "@/shared/types";
import { Badge, type BadgeProps } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/Card";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { ErrorState } from "@/shared/components/feedback/ErrorState";

const PAGE_SIZE = 25;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Unable to load admin audit logs.";
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function healthBadgeVariant(status: SubsystemStatus | "healthy" | "degraded"): BadgeProps["variant"] {
  switch (status) {
    case "healthy":
      return "success";
    case "degraded":
      return "warning";
    case "unavailable":
      return "destructive";
    default:
      return "secondary";
  }
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);

  const healthQuery = useQuery({
    queryKey: ["admin", "health"],
    queryFn: getAdminHealth,
  });

  const auditLogsQuery = useQuery({
    queryKey: ["admin", "audit-logs", page, PAGE_SIZE],
    queryFn: () => listAuditLogs({ page, page_size: PAGE_SIZE }),
  });

  const handleRefresh = () => {
    void Promise.all([healthQuery.refetch(), auditLogsQuery.refetch()]);
  };

  const isRefreshing = healthQuery.isFetching || auditLogsQuery.isFetching;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 animate-in fade-in-50">
      <header className="flex flex-col gap-3 border-b border-[hsl(var(--border))] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            System administration
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Audit Logs</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Monitor subsystem health and inspect PII-free administrative audit trails.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            size={16}
            className={isRefreshing ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </header>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-emerald-700" aria-hidden="true" />
            <CardTitle className="text-lg">System Health</CardTitle>
          </div>
          <CardDescription>
            Live status checks for core application infrastructure.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {healthQuery.isPending ? (
            <div
              className="flex min-h-20 items-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              <span>Checking system health...</span>
            </div>
          ) : healthQuery.isError ? (
            <ErrorState
              className="min-h-40"
              title="Health check unavailable"
              description={errorMessage(healthQuery.error)}
              onRetry={() => void healthQuery.refetch()}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex items-center justify-between rounded-md border border-[hsl(var(--border))] p-4">
                <div className="flex items-center gap-3">
                  <ShieldCheck size={18} className="text-[hsl(var(--muted-foreground))]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">Overall Status</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      v{healthQuery.data.version} · {healthQuery.data.environment}
                    </p>
                  </div>
                </div>
                <Badge variant={healthBadgeVariant(healthQuery.data.status)} className="capitalize">
                  {healthQuery.data.status}
                </Badge>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[hsl(var(--border))] p-4">
                <div className="flex items-center gap-3">
                  <Database size={18} className="text-[hsl(var(--muted-foreground))]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">Database</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">Primary PostgreSQL</p>
                  </div>
                </div>
                <Badge variant={healthBadgeVariant(healthQuery.data.database)} className="capitalize">
                  {healthQuery.data.database}
                </Badge>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[hsl(var(--border))] p-4">
                <div className="flex items-center gap-3">
                  <Server size={18} className="text-[hsl(var(--muted-foreground))]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">Redis</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">Broker &amp; Cache</p>
                  </div>
                </div>
                <Badge variant={healthBadgeVariant(healthQuery.data.redis)} className="capitalize">
                  {healthQuery.data.redis}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">Audit Trail</CardTitle>
              <CardDescription>
                Recorded security and operational events across the platform.
              </CardDescription>
            </div>
            {auditLogsQuery.data && (
              <span className="text-sm text-[hsl(var(--muted-foreground))]">
                {auditLogsQuery.data.total} {auditLogsQuery.data.total === 1 ? "entry" : "entries"}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {auditLogsQuery.isPending ? (
            <div
              className="flex min-h-48 items-center justify-center gap-2 text-sm text-[hsl(var(--muted-foreground))]"
              role="status"
            >
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              <span>Loading audit logs...</span>
            </div>
          ) : auditLogsQuery.isError ? (
            <ErrorState
              className="min-h-56"
              title="Unable to load audit logs"
              description={errorMessage(auditLogsQuery.error)}
              onRetry={() => void auditLogsQuery.refetch()}
            />
          ) : auditLogsQuery.data.items.length === 0 ? (
            <EmptyState
              className="min-h-56"
              title="No audit logs recorded"
              description="Administrative actions will be listed here as they occur."
              icon={<ShieldCheck className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
            />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        Timestamp
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        Action
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        Entity Type
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        Entity ID
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        User ID
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[hsl(var(--border))]">
                    {auditLogsQuery.data.items.map((item) => (
                      <tr key={item.id} className="hover:bg-[hsl(var(--muted))]/50">
                        <td className="px-4 py-3.5 text-[hsl(var(--muted-foreground))]">
                          {formatTimestamp(item.timestamp)}
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant="outline">{item.action}</Badge>
                        </td>
                        <td className="px-4 py-3.5 font-medium">{item.entity_type}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[hsl(var(--muted-foreground))]">
                          {item.entity_id ?? "—"}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[hsl(var(--muted-foreground))]">
                          {item.user_id ?? "System"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[hsl(var(--border))] pt-4 text-sm">
                <span className="text-[hsl(var(--muted-foreground))]">
                  Page {auditLogsQuery.data.page} of {Math.max(1, auditLogsQuery.data.pages)}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!auditLogsQuery.data.has_prev || auditLogsQuery.isFetching}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                    className="gap-1"
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!auditLogsQuery.data.has_next || auditLogsQuery.isFetching}
                    onClick={() => setPage((prev) => prev + 1)}
                    className="gap-1"
                  >
                    Next
                    <ChevronRight size={16} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
