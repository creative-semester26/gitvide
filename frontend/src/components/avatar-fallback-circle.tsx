import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export function AvatarFallbackCircle({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <Avatar className={cn("border border-border", className)}>
      <AvatarFallback className="bg-accent text-accent-foreground font-medium">
        {label}
      </AvatarFallback>
    </Avatar>
  );
}
