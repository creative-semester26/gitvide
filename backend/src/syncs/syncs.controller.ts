import { Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { SyncResultDto } from './dto/sync-result.dto';
import { SyncsService } from './syncs.service';

/** 수동 GitHub 동기화. 경로와 응답 형태는 프론트 3주차 명세(목 API)를 따른다. */
@Controller('projects/:projectId/syncs')
@UseGuards(JwtAuthGuard)
export class SyncsController {
  constructor(private readonly syncsService: SyncsService) {}

  // 저장할 새 리소스를 만드는 게 아니라 동기화 작업을 실행하므로 201 대신 200을 돌려준다.
  @Post()
  @HttpCode(HttpStatus.OK)
  sync(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SyncResultDto> {
    return this.syncsService.sync(projectId, user.userId);
  }
}
