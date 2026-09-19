import { ProjectSidebar } from "@/components/project-sidebar";
import { mockProjects } from "@/lib/domains/project";

export default async function ProjectLayout({
  children,
  params,
}: LayoutProps<"/projects/[id]">) {
  const { id } = await params;
  const project = mockProjects.find((p) => p.id === id);

  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <ProjectSidebar projectId={id} projectName={project?.name ?? "프로젝트"} />
      <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
    </div>
  );
}
