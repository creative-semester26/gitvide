import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { EncryptionModule } from '../common/crypto/encryption.module';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { TasksModule } from '../tasks/tasks.module';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

/** 프로젝트 CRUD, 팀원 초대/권한(Member), 프로젝트별 GitHub 연동 설정 담당. */
@Module({
  imports: [AiModule, TokenModule, TasksModule, ProjectAccessModule, EncryptionModule],
  controllers: [ProjectsController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
