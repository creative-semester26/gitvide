import { AuthGuard } from "@/components/auth-guard";

export default function ProjectsLayout({
  children,
}: LayoutProps<"/projects">) {
  return <AuthGuard>{children}</AuthGuard>;
}
