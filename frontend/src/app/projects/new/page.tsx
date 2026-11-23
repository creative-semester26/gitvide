"use client";

import { useState } from "react";
import { toast } from "sonner";
import { WizardStepper, type WizardStep } from "@/components/wizard-stepper";
import { describeApiError } from "@/lib/api-error-messages";
import type { Repository } from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { DescribeStep } from "./describe-step";
import { RepositoryStep } from "./repository-step";
import { SetupStep } from "./setup-step";

const STEPS: WizardStep[] = [
  { label: "GitHub 연결", description: "작업 중인 레포 고르기" },
  { label: "프로젝트 설명", description: "제목·설명과 Task 만들기" },
  { label: "초기 설정", description: "마감일·팀원·Discord" },
];

/**
 * 새 프로젝트 만들기 마법사(12회차, Issue #17). 상단 진행선과 세 단계로 나눈다.
 * 1. GitHub 연결 — 레포를 고르면 레포 이름으로 프로젝트를 만들고 바로 연결한다.
 *    GitVide는 레포의 Issue·PR로 진행률을 계산하므로 레포 없이 만드는 길은 두지 않는다.
 * 2. 프로젝트 설명 — AI가 README·문서로 제목·설명을 추천한다. 직접 고치거나 기획안 md로 채울 수도 있다.
 *    설명으로 AI Task를 만들거나(서버가 즉시 저장), README·Issue로 만들거나, Task 없이 넘어간다.
 * 3. 초기 설정 — 마감일·팀원 초대·Discord 일일 요약. 모두 선택이다.
 *
 * 프로젝트는 1단계에서 한 번만 만든다. 만든 뒤에는 앞 단계로 돌아가지 않아 같은 프로젝트가 두 번 생기지 않게
 * 한다. 레포 연결만 실패하면 만든 프로젝트를 그대로 두고 연결만 다시 한다.
 */
export default function NewProjectPage() {
  const [step, setStep] = useState(0);
  const [project, setProject] = useState<Project | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  async function handleSelectRepository(repo: Repository) {
    if (isConnecting) return;
    setIsConnecting(true);
    let target = project;
    try {
      if (!target) {
        target = await projectApi.create({ name: repo.name, description: "" });
        setProject(target);
      }
    } catch (err) {
      toast.error(describeApiError(err, "프로젝트 생성에 실패했어요"));
      setIsConnecting(false);
      return;
    }
    try {
      const connection = await githubApi.connectRepository(target.id, repo.fullName);
      setProject({ ...target, repositoryFullName: connection.repositoryFullName });
      toast.success(`${connection.repositoryFullName}을(를) 연결했어요`);
      setStep(1);
    } catch (err) {
      // 프로젝트는 남겨 두고(target 기억) 다시 누르면 연결만 다시 시도한다.
      toast.error(describeApiError(err, "레포를 연결하지 못했어요. 다시 시도해 주세요"));
    } finally {
      setIsConnecting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-1 text-heading-page font-semibold text-foreground">새 프로젝트 만들기</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        세 단계만 거치면 AI가 Task를 나누고 진행 상황을 추적할 준비가 끝나요
      </p>

      <div className="mb-8">
        <WizardStepper steps={STEPS} current={step} />
      </div>

      {step === 0 && (
        <RepositoryStep submitting={isConnecting} onSelect={handleSelectRepository} />
      )}
      {step === 1 && project && (
        <DescribeStep project={project} onProjectSaved={setProject} onNext={() => setStep(2)} />
      )}
      {step === 2 && project && <SetupStep projectId={project.id} />}
    </div>
  );
}
