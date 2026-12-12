import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Briefcase } from "lucide-react";

import { Badge } from "@/shared/components/ui/Badge";
import { Modal } from "@/shared/components/ui/Modal";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { Select } from "@/shared/components/ui/Select";
import { StatsCard } from "@/shared/components/ui/StatsCard";
import { Textarea } from "@/shared/components/ui/Textarea";
import { Sidebar } from "@/shared/components/navigation/Sidebar";
import { filterNavItemsByRole, NAV_ITEMS } from "@/shared/config/navigation";
import * as arasApi from "@/shared/api/arasApi";

describe("ARAS shared frontend infrastructure smoke tests", () => {
  it("renders shared UI primitives cleanly", () => {
    render(
      <div>
        <Badge variant="success">Active</Badge>
        <StatsCard title="Total Jobs" value={12} icon={Briefcase} />
        <ProgressBar value={75} label="Skill Match" showValue />
        <Select
          aria-label="Format"
          options={[{ value: "pdf", label: "PDF" }]}
          defaultValue="pdf"
        />
        <Textarea aria-label="Notes" defaultValue="Strong candidate" />
        <Modal isOpen={true} onClose={vi.fn()} title="Details">
          <p>Modal body</p>
        </Modal>
      </div>
    );

    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Total Jobs")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "75");
    expect(screen.getByRole("combobox", { name: "Format" })).toHaveValue("pdf");
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Strong candidate");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("filters navigation items by user role", () => {
    const adminItems = filterNavItemsByRole(NAV_ITEMS, "admin");
    const recruiterItems = filterNavItemsByRole(NAV_ITEMS, "recruiter");
    const hmItems = filterNavItemsByRole(NAV_ITEMS, "hiring_manager");

    expect(adminItems.some((item) => item.to === "/admin/audit-logs")).toBe(true);
    expect(adminItems.some((item) => item.to === "/resumes")).toBe(true);

    expect(recruiterItems.some((item) => item.to === "/admin/audit-logs")).toBe(false);
    expect(recruiterItems.some((item) => item.to === "/resumes")).toBe(true);

    expect(hmItems.some((item) => item.to === "/admin/audit-logs")).toBe(false);
    expect(hmItems.some((item) => item.to === "/resumes")).toBe(false);
  });

  it("renders Sidebar filtered by role", () => {
    render(
      <MemoryRouter>
        <Sidebar isOpen={false} onClose={vi.fn()} isDesktopCollapsed={false} userRole="hiring_manager" />
      </MemoryRouter>
    );

    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Rankings")).toBeInTheDocument();
    expect(screen.queryByText("Resumes")).not.toBeInTheDocument();
    expect(screen.queryByText("Audit Logs")).not.toBeInTheDocument();
  });

  it("exports all required arasApi functions", () => {
    expect(typeof arasApi.listJobs).toBe("function");
    expect(typeof arasApi.getJobStatus).toBe("function");
    expect(typeof arasApi.searchCandidates).toBe("function");
    expect(typeof arasApi.uploadBulkResumes).toBe("function");
    expect(typeof arasApi.generateRanking).toBe("function");
    expect(typeof arasApi.generateAiInsights).toBe("function");
    expect(typeof arasApi.getAnalyticsDashboard).toBe("function");
    expect(typeof arasApi.generateReport).toBe("function");
    expect(typeof arasApi.listAuditLogs).toBe("function");
    expect(typeof arasApi.updateCurrentUser).toBe("function");
  });
});
