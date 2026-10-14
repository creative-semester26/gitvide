import { ProjectSidebar } from "@/components/project-sidebar";

export default async function ProjectLayout({
  children,
  params,
}: LayoutProps<"/projects/[id]">) {
  const { id } = await params;

  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <ProjectSidebar projectId={id} />
      <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
    </div>
  );
}
