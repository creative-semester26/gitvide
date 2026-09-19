import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskTree } from "@/components/task-tree";
import { mockTaskTree } from "@/lib/mock-data";

export default function TasksPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold text-foreground">Task Tree</h1>
        <Button className="gap-2 bg-gradient-to-r from-primary to-emerald-400 text-primary-foreground hover:opacity-90">
          <Sparkles className="h-4 w-4" />
          AI 기능 분해
        </Button>
      </div>

      <TaskTree tasks={mockTaskTree} />

      <Button
        variant="outline"
        className="mt-4 w-full gap-2 border-dashed border-border text-muted-foreground hover:text-foreground"
      >
        <Plus className="h-4 w-4" />
        Task 추가
      </Button>
    </div>
  );
}
