import { ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type SettingsStatusTone = "neutral" | "positive" | "attention";

const STATUS_TONE_CLASSES: Record<SettingsStatusTone, string> = {
  neutral: "bg-muted/60 text-muted-foreground",
  positive: "bg-accent/15 text-accent",
  attention: "bg-red-500/15 text-red-300",
};

export function SettingsSection({
  icon: Icon,
  title,
  description,
  children,
  className,
  collapsible = false,
  defaultOpen = true,
  open,
  onOpenChange,
  status,
  statusTone = "neutral",
  ...cardProps
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  children: React.ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  status?: string;
  statusTone?: SettingsStatusTone;
} & Pick<ComponentProps<typeof Card>, "id" | "className" | "tabIndex" | "ref">) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const contentId = useId();
  const expanded = open ?? uncontrolledOpen;

  if (!collapsible) {
    return (
      <Card className={cn("min-w-0", className)} {...cardProps}>
        <CardContent className="min-w-0 p-4 sm:p-5">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{title}</h2>
                {status ? (
                  <span
                    className={cn(
                      "max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium",
                      STATUS_TONE_CLASSES[statusTone],
                    )}
                  >
                    {status}
                  </span>
                ) : null}
              </div>
              {description ? (
                <p className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">{description}</p>
              ) : null}
            </div>
          </div>
          {children}
        </CardContent>
      </Card>
    );
  }

  const toggle = () => {
    const next = !expanded;
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Card className={cn("min-w-0", className)} {...cardProps}>
      <CardContent className="min-w-0 p-4 sm:p-5">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={toggle}
          className="group -m-1 flex w-[calc(100%+0.5rem)] items-start gap-3 rounded-xl p-1 text-left transition-colors hover:bg-muted/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{title}</span>
            {status ? (
              <span
                className={cn(
                  "max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium",
                  STATUS_TONE_CLASSES[statusTone],
                )}
              >
                {status}
              </span>
            ) : null}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150",
              expanded && "rotate-180",
            )}
          />
        </button>
        {expanded && description ? (
          <div className="mt-1 pl-12 text-sm leading-relaxed text-muted-foreground">
            {description}
          </div>
        ) : null}
        <div id={contentId} hidden={!expanded} className={expanded ? "mt-4" : "hidden"}>
          {children}
        </div>
      </CardContent>
    </Card>
  );
}
