import { AuthGuard } from "@/components/auth-guard";
import { ProjectsHeader, ProjectsMain } from "@/components/app-header";

export default function ProjectsLayout({
  children,
}: LayoutProps<"/projects">) {
  return (
    <AuthGuard>
      {/* 프로젝트 목록·새 프로젝트 화면의 GNB. 프로젝트 안쪽 화면은 ProjectShell이 자기 GNB를 그린다. */}
      <ProjectsHeader />
      <ProjectsMain>{children}</ProjectsMain>
    </AuthGuard>
  );
}
