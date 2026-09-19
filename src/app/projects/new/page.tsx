"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TaskStatusBadge } from "@/components/status-badge";
import type { TaskStatus } from "@/lib/domains/task";
import { mockMembers } from "@/lib/domains/member";

type DraftTask = {
  id: string;
  title: string;
  assignee: string;
  status: TaskStatus;
  checked: boolean;
};

const initialDraftTasks: DraftTask[] = [
  { id: "d1", title: "회원가입 / GitHub OAuth 로그인", assignee: "김도현", status: "미시작", checked: true },
  { id: "d2", title: "프로젝트 생성 및 관리 API", assignee: "김도현", status: "미시작", checked: true },
  { id: "d3", title: "GitHub Repository 연동", assignee: "이서연", status: "미시작", checked: true },
  { id: "d4", title: "AI 기능 자동 분해 모듈", assignee: "이서연", status: "미시작", checked: true },
  { id: "d5", title: "Task Tree UI 구현", assignee: "박지민", status: "미시작", checked: true },
  { id: "d6", title: "Dashboard 시각화", assignee: "박지민", status: "미시작", checked: true },
];

export default function NewProjectPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [tasks, setTasks] = useState<DraftTask[]>([]);

  function handleDecompose() {
    setIsDecomposing(true);
    setTimeout(() => {
      setTasks(initialDraftTasks);
      setIsDecomposing(false);
      setStep(2);
    }, 900);
  }

  function updateTask(id: string, patch: Partial<DraftTask>) {
    setTasks((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...patch } : task))
    );
  }

  function removeTask(id: string) {
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }

  function addTask() {
    setTasks((prev) => [
      ...prev,
      {
        id: `d${prev.length + 1}-${Date.now()}`,
        title: "새 Task",
        assignee: mockMembers[0]?.name ?? "",
        status: "미시작",
        checked: true,
      },
    ]);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-1 text-2xl font-semibold text-foreground">
        새 프로젝트 만들기
      </h1>
      <p className="mb-8 text-sm text-muted-foreground">
        프로젝트 설명을 입력하면 AI가 기능을 자동으로 분해해드려요
      </p>

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-sm font-medium text-muted-foreground">
            1단계 · 프로젝트 정보
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-name">프로젝트 이름</Label>
            <Input
              id="project-name"
              placeholder="예: GitVide"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-description">프로젝트 설명</Label>
            <Textarea
              id="project-description"
              rows={5}
              placeholder="어떤 서비스를 만들고 싶은지 자유롭게 설명해주세요. AI가 기능 목록으로 분해해드립니다."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <Button
            onClick={handleDecompose}
            disabled={!name || !description || isDecomposing}
            className="w-full gap-2 bg-gradient-to-r from-primary to-emerald-400 text-primary-foreground hover:opacity-90"
          >
            <Sparkles className="h-4 w-4" />
            {isDecomposing ? "AI가 기능을 분해하는 중..." : "AI로 기능 분해하기"}
          </Button>
        </CardContent>
      </Card>

      {step === 2 && (
        <Card className="mt-6 border-border bg-card">
          <CardHeader>
            <h2 className="text-sm font-medium text-muted-foreground">
              2단계 · AI 분해 결과 확인 및 수정
            </h2>
          </CardHeader>
          <CardContent className="space-y-3">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="flex flex-col gap-3 rounded-md border border-border bg-secondary/40 p-3 sm:flex-row sm:items-center"
              >
                <input
                  type="checkbox"
                  checked={task.checked}
                  onChange={(e) =>
                    updateTask(task.id, { checked: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
                <Input
                  value={task.title}
                  onChange={(e) => updateTask(task.id, { title: e.target.value })}
                  className="flex-1"
                />
                <Select
                  value={task.assignee}
                  onValueChange={(value: string | null) =>
                    updateTask(task.id, { assignee: value ?? "" })
                  }
                >
                  <SelectTrigger className="w-full sm:w-36">
                    <SelectValue placeholder="담당자" />
                  </SelectTrigger>
                  <SelectContent>
                    {mockMembers.map((member) => (
                      <SelectItem key={member.id} value={member.name}>
                        {member.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <TaskStatusBadge status={task.status} />
                <button
                  type="button"
                  onClick={() => removeTask(task.id)}
                  className="text-muted-foreground hover:text-red-400"
                  aria-label="Task 삭제"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}

            <Button
              variant="outline"
              onClick={addTask}
              className="w-full gap-2 border-dashed border-border text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-4 w-4" />
              Task 추가
            </Button>
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <div className="mt-6 flex justify-end">
          <Button
            onClick={() => {
              toast.success(`"${name}" 프로젝트를 생성했어요`);
              router.push("/projects/1/dashboard");
            }}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            프로젝트 생성 완료
          </Button>
        </div>
      )}
    </div>
  );
}
