import { ProjectShell } from "@/components/project-sidebar";

export default async function ProjectLayout({
  children,
  params,
}: LayoutProps<"/projects/[id]">) {
  const { id } = await params;

  return <ProjectShell projectId={id}>{children}</ProjectShell>;
}
