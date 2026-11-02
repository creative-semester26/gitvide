import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/**
 * 원형 아바타. src(GitHub 프로필 사진 주소)가 있으면 사진을, 없거나 불러오지 못하면 label 글자를 보여준다.
 */
export function AvatarFallbackCircle({
  label,
  src,
  alt = "",
  className,
}: {
  label: string;
  src?: string | null;
  alt?: string;
  className?: string;
}) {
  return (
    <Avatar className={cn("border border-border", className)}>
      {src && <AvatarImage src={src} alt={alt} />}
      <AvatarFallback className="bg-accent text-accent-foreground font-medium">
        {label}
      </AvatarFallback>
    </Avatar>
  );
}
