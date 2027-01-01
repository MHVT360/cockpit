import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Tone } from "../lib/plan-view";

export const TONE_TEXT: Record<Tone, string> = {
  good: "text-green-800",
  wait: "text-blue-800",
  bad: "text-destructive",
};

const TONE_BADGE: Record<Tone, string> = {
  good: "border-green-200 bg-green-50",
  wait: "border-blue-200 bg-blue-50",
  bad: "border-red-200 bg-red-50",
};

export function StatusBadge({
  tone,
  children,
}: {
  tone: Tone;
  children: React.ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("px-2.5 font-semibold", TONE_BADGE[tone], TONE_TEXT[tone])}
    >
      {children}
    </Badge>
  );
}
