import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "./Card";
import { cn } from "@/shared/utils/cn";

export interface StatsCardProps {
  title: string;
  value: string | number;
  description?: string;
  icon?: LucideIcon | React.ReactNode;
  trend?: {
    value: string | number;
    label?: string;
    positive?: boolean;
  };
  className?: string;
}

function renderIcon(icon?: LucideIcon | React.ReactNode): React.ReactNode {
  if (!icon) return null;
  if (React.isValidElement(icon)) return icon;
  if (typeof icon === "function" || typeof icon === "object") {
    const IconComponent = icon as LucideIcon;
    return <IconComponent className="h-5 w-5" aria-hidden="true" />;
  }
  return icon;
}

export const StatsCard: React.FC<StatsCardProps> = ({
  title,
  value,
  description,
  icon,
  trend,
  className,
}) => {
  const renderedIcon = renderIcon(icon);

  return (
    <Card className={cn("transition-shadow hover:shadow-md", className)}>
      <CardContent className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-sm font-medium text-[hsl(var(--muted-foreground))] truncate">
              {title}
            </p>
            <p className="text-2xl font-bold tracking-tight text-[hsl(var(--foreground))]">
              {value}
            </p>
          </div>
          {renderedIcon && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[hsl(var(--primary)/0.1)] text-[hsl(var(--primary))]">
              {renderedIcon}
            </div>
          )}
        </div>

        {(description || trend) && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            {trend && (
              <span
                className={cn(
                  "font-medium",
                  trend.positive === false
                    ? "text-[hsl(var(--destructive))]"
                    : "text-emerald-600"
                )}
              >
                {trend.value}
                {trend.label ? ` ${trend.label}` : ""}
              </span>
            )}
            {description && (
              <span className="text-[hsl(var(--muted-foreground))] truncate">
                {description}
              </span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
