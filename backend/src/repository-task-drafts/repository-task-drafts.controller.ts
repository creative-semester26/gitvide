import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AppliedRepositoryTaskDraftDto } from './dto/apply-repository-task-draft.dto';
import { parseDocumentPaths } from './draft-request';
import {
  RepositoryDocumentListResponseDto,
  RepositoryTaskDraftResponseDto,
} from './dto/repository-task-draft.dto';
import { RepositoryTaskDraftApplyService } from './repository-task-draft-apply.service';
import { RepositoryTaskDraftsService } from './repository-task-drafts.service';

/**
 * 기존 레포에서 Task Tree 만들기 — 초안 생성 API (10주차 팀원 B).
 * 경로·응답 형식은 프론트 팀원 C와 협의 전 초안이다(docs/api/api-github.md).
 */
@Controller('projects/:projectId/repository-task-drafts')
@UseGuards(JwtAuthGuard)
export class RepositoryTaskDraftsController {
  constructor(
    private readonly draftsService: RepositoryTaskDraftsService,
    private readonly applyService: RepositoryTaskDraftApplyService,
  ) {}

  /**
   * 초안은 저장하지 않으므로 새 리소스 생성(201)이 아니라 200으로 돌려준다.
   * 요청 본문은 선택이다(11회차 B): { documentPaths?: string[] }(최대 3개). 다른 필드는 무시한다.
   * 잘못된 documentPaths는 권한·GitHub·AI 확인 전에 400 VALIDATION_ERROR. 문서를 고르지 않으면 기존과 같은 호출이다.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  create(
    @Param('projectId') projectId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RepositoryTaskDraftResponseDto> {
    const documentPaths = parseDocumentPaths(body);
    return documentPaths.length > 0
      ? this.draftsService.createDraft(projectId, user.userId, documentPaths)
      : this.draftsService.createDraft(projectId, user.userId);
  }

  /** 분석에 추가할 수 있는 저장소 문서(.md/.txt) 목록. 프로젝트 멤버면 누구나, AI 호출 횟수를 쓰지 않는다(11회차 B) */
  @Get('documents')
  listDocuments(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RepositoryDocumentListResponseDto> {
    return this.draftsService.listDocuments(projectId, user.userId);
  }

  /**
   * 사용자가 확인·수정한 초안을 Task와 Issue 매핑으로 저장한다(201).
   * 본문 검증은 서비스(parseApplyRequest)가 한다. 프로젝트의 다른 DTO 검증과 같이 ValidationPipe를 쓰지 않는다.
   */
  @Post('apply')
  apply(
    @Param('projectId') projectId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AppliedRepositoryTaskDraftDto> {
    return this.applyService.apply(projectId, body, user.userId);
  }
}
