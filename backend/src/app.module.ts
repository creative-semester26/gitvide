import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProjectsModule } from './projects/projects.module';
import { TasksModule } from './tasks/tasks.module';
import { GithubLinkModule } from './github-link/github-link.module';
import { GithubModule } from './github/github.module';
import { ProgressModule } from './progress/progress.module';
import { LinkSuggestionsModule } from './link-suggestions/link-suggestions.module';
import { SyncsModule } from './syncs/syncs.module';
import { RepositoryTaskDraftsModule } from './repository-task-drafts/repository-task-drafts.module';
import { SnapshotsModule } from './snapshots/snapshots.module';
import { TaskIssuesModule } from './task-issues/task-issues.module';
import { DiscordModule } from './discord/discord.module';
import { TaskIssueAiDraftsModule } from './task-issue-ai-drafts/task-issue-ai-drafts.module';
import { ProjectDescriptionDraftsModule } from './project-description-drafts/project-description-drafts.module';

@Module({
  imports: [
    // isGlobal: 모든 모듈에서 ConfigService 주입 가능 (3주차 auth 모듈에서 JWT/OAuth 설정 사용)
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    UsersModule,
    ProjectsModule,
    TasksModule,
    GithubLinkModule,
    GithubModule,
    ProgressModule,
    SyncsModule,
    LinkSuggestionsModule,
    RepositoryTaskDraftsModule,
    SnapshotsModule,
    TaskIssuesModule,
    DiscordModule,
    TaskIssueAiDraftsModule,
    ProjectDescriptionDraftsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
