import { MemberRole, ProjectVisibility } from '@prisma/client';

export interface CreateProjectDto {
  name: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  repositoryFullName?: string | null;
}

export interface UpdateProjectDto {
  name?: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  repositoryFullName?: string | null;
}

export interface AddProjectMemberDto {
  githubLogin: string;
  role?: MemberRole;
}

export interface UpdateProjectMemberDto {
  role: MemberRole;
}
