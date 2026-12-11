import {
  LayoutDashboard,
  Briefcase,
  FileText,
  Users,
  Trophy,
  Sparkles,
  BarChart3,
  FileSpreadsheet,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/shared/types";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  roles?: UserRole[];
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard" },
  { label: "Jobs", icon: Briefcase, to: "/jobs" },
  {
    label: "Resumes",
    icon: FileText,
    to: "/resumes",
    roles: ["admin", "recruiter"],
  },
  { label: "Candidates", icon: Users, to: "/candidates" },
  { label: "Rankings", icon: Trophy, to: "/rankings" },
  { label: "AI Insights", icon: Sparkles, to: "/ai-insights" },
  { label: "Analytics", icon: BarChart3, to: "/analytics" },
  { label: "Reports", icon: FileSpreadsheet, to: "/reports" },
  { label: "Settings", icon: Settings, to: "/settings" },
  {
    label: "Audit Logs",
    icon: ShieldCheck,
    to: "/admin/audit-logs",
    roles: ["admin"],
  },
];

export function filterNavItemsByRole(
  items: NavItem[],
  role?: UserRole
): NavItem[] {
  return items.filter(
    (item) => !item.roles || (role !== undefined && item.roles.includes(role))
  );
}
