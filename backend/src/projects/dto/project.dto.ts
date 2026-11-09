import { MemberRole, ProjectVisibility } from '@prisma/client';

export interface CreateProjectDto {
  name: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  repositoryFullName?: string | null;
  /** 'YYYY-MM-DD'. 마감일 기준 완료 예측에 쓴다 */
  dueDate?: string | null;
}

export interface UpdateProjectDto {
  name?: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  repositoryFullName?: string | null;
  dueDate?: string | null;
  /** Discord 일일 요약을 보낼 웹훅. 응답에는 discordWebhookConfigured(설정 여부)만 내려간다 */
  discordWebhookUrl?: string | null;
}

export interface AddProjectMemberDto {
  githubLogin: string;
  role?: MemberRole;
}

export interface UpdateProjectMemberDto {
  role: MemberRole;
}
