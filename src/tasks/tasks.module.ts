import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

/** Task Tree CRUD 및 상태 관리 담당 (팀원 B의 Issue/PR 매핑·진행률 계산과 경계). */
@Module({
  imports: [TokenModule, ProjectAccessModule],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
