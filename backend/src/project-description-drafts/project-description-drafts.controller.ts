import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { parseDocumentPaths } from '../repository-task-drafts/draft-request';
import { ProjectDescriptionDraftResponseDto } from './dto/project-description-draft.dto';
import { ProjectDescriptionDraftsService } from './project-description-drafts.service';

/**
 * 연결 저장소 문서로 프로젝트 제목·설명 초안 만들기 (12회차 팀원 A).
 * 새 프로젝트 만들기 2단계에서 레포를 고른 사용자에게 제목·설명을 추천한다.
 */
@Controller('projects/:projectId/description-drafts')
@UseGuards(JwtAuthGuard)
export class ProjectDescriptionDraftsController {
  constructor(private readonly drafts: ProjectDescriptionDraftsService) {}

  /**
   * 초안은 저장하지 않으므로 201이 아니라 200. AI 호출 제한을 쓰는 요청이라 POST로 둔다.
   * 요청 본문은 선택이다: { documentPaths?: string[] }(최대 3개, Task Tree 초안과 같은 검증).
   * 잘못된 documentPaths는 권한·GitHub·AI 확인 전에 400 VALIDATION_ERROR.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  create(
    @Param('projectId') projectId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProjectDescriptionDraftResponseDto> {
    const documentPaths = parseDocumentPaths(body);
    return this.drafts.generate(projectId, user.userId, documentPaths);
  }
}
