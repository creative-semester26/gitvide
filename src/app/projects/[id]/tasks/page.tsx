import { TaskTree } from "@/components/task-tree";
import { mockTaskTree } from "@/lib/domains/task";

export default function TasksPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">Task Tree</h1>

      <TaskTree tasks={mockTaskTree} />
    </div>
  );
}
