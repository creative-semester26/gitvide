import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateTaskIssueDto, TaskIssuesService } from './task-issues.service';

/** Task에서 GitHub Issue 만들기 (팀원 A 10회차). 화면은 11회차 C(진입 버튼)·D(미리보기·생성). */
@Controller('tasks/:taskId/github-issues')
@UseGuards(JwtAuthGuard)
export class TaskIssuesController {
  constructor(private readonly taskIssues: TaskIssuesService) {}

  @Get('draft')
  preview(@Param('taskId') taskId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.taskIssues.preview(taskId, user.userId);
  }

  @Post()
  create(
    @Param('taskId') taskId: string,
    @Body() body: CreateTaskIssueDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.taskIssues.create(taskId, body, user.userId);
  }
}
