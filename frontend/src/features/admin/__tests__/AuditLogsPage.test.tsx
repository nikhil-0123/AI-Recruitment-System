import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { AuditLogsPage } from "@/features/admin/pages/AuditLogsPage";
import * as arasApi from "@/shared/api/arasApi";

vi.mock("@/shared/api/arasApi", () => ({
  getAdminHealth: vi.fn(),
  listAuditLogs: vi.fn(),
}));

const mockedGetAdminHealth = vi.mocked(arasApi.getAdminHealth);
const mockedListAuditLogs = vi.mocked(arasApi.listAuditLogs);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuditLogsPage />
    </QueryClientProvider>
  );
}

describe("AuditLogsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetAdminHealth.mockResolvedValue({
      status: "healthy",
      database: "healthy",
      redis: "degraded",
      version: "1.0.0",
      environment: "production",
      timestamp: "2026-02-01T00:00:00Z",
    });
  });

  it("renders DB and Redis health badges and audit log rows", async () => {
    mockedListAuditLogs.mockResolvedValue({
      items: [
        {
          id: "log-1",
          user_id: "user-99",
          action: "GENERATE_REPORT",
          entity_type: "report",
          entity_id: "rep-42",
          timestamp: "2026-02-01T12:30:00Z",
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      pages: 1,
      has_next: false,
      has_prev: false,
    });

    renderPage();

    expect(await screen.findByText("Database")).toBeInTheDocument();
    expect(screen.getByText("Redis")).toBeInTheDocument();
    expect(screen.getAllByText("healthy").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("degraded")).toBeInTheDocument();

    expect(screen.getByText("GENERATE_REPORT")).toBeInTheDocument();
    expect(screen.getByText("report")).toBeInTheDocument();
    expect(screen.getByText("rep-42")).toBeInTheDocument();
    expect(screen.getByText("user-99")).toBeInTheDocument();
  });

  it("supports pagination controls across pages", async () => {
    const user = userEvent.setup();
    mockedListAuditLogs
      .mockResolvedValueOnce({
        items: [
          {
            id: "log-1",
            user_id: "user-1",
            action: "CREATE_JOB",
            entity_type: "job",
            entity_id: "job-1",
            timestamp: "2026-02-01T10:00:00Z",
          },
        ],
        total: 30,
        page: 1,
        page_size: 25,
        pages: 2,
        has_next: true,
        has_prev: false,
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: "log-26",
            user_id: "user-2",
            action: "DELETE_RESUME",
            entity_type: "resume",
            entity_id: "res-26",
            timestamp: "2026-02-01T11:00:00Z",
          },
        ],
        total: 30,
        page: 2,
        page_size: 25,
        pages: 2,
        has_next: false,
        has_prev: true,
      });

    renderPage();

    expect(await screen.findByText("CREATE_JOB")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();

    const nextBtn = screen.getByRole("button", { name: /next/i });
    expect(nextBtn).toBeEnabled();
    await user.click(nextBtn);

    await waitFor(() => {
      expect(mockedListAuditLogs).toHaveBeenCalledWith({ page: 2, page_size: 25 });
      expect(screen.getByText("DELETE_RESUME")).toBeInTheDocument();
      expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    });
  });

  it("renders empty state when there are no audit logs", async () => {
    mockedListAuditLogs.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 25,
      pages: 0,
      has_next: false,
      has_prev: false,
    });

    renderPage();

    expect(await screen.findByText("No audit logs recorded")).toBeInTheDocument();
  });

  it("renders error state with retry when listAuditLogs fails", async () => {
    const user = userEvent.setup();
    mockedListAuditLogs.mockRejectedValueOnce(new Error("Forbidden"));

    renderPage();

    expect(await screen.findByText("Unable to load audit logs")).toBeInTheDocument();
    expect(screen.getByText("Forbidden")).toBeInTheDocument();

    mockedListAuditLogs.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 25,
      pages: 0,
      has_next: false,
      has_prev: false,
    });

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(screen.getByText("No audit logs recorded")).toBeInTheDocument();
    });
  });
});
