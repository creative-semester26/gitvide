import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ProjectProgressResponseDto, toProjectProgressResponse } from './dto/project-progress.dto';
import { ProgressService } from './progress.service';

/** Dashboard 진행률 API. 경로와 응답 형태는 프론트 3주차 명세(목 API)를 따른다. */
@Controller('projects/:projectId/progress')
@UseGuards(JwtAuthGuard)
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Get()
  async get(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProjectProgressResponseDto> {
    return toProjectProgressResponse(await this.progressService.getProjectProgress(projectId, user.userId));
  }
}
