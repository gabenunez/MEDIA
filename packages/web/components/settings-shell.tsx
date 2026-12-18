import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

export function SettingsSection({
  icon: Icon,
  title,
  description,
  children,
  className,
  ...cardProps
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  children: React.ReactNode;
} & Pick<ComponentProps<typeof Card>, "id" | "className" | "tabIndex" | "ref">) {
  return (
    <Card className={className} {...cardProps}>
      <CardContent className="p-4 sm:p-5">
        <div className="mb-4 flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">{title}</h2>
            {description ? (
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
        {children}
      </CardContent>
    </Card>
  );
}
