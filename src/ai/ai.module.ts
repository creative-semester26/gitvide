import { Module } from '@nestjs/common';
import { AiRateLimiterService } from './ai-rate-limiter.service';
import { AiService } from './ai.service';

@Module({
  providers: [AiService, AiRateLimiterService],
  exports: [AiService, AiRateLimiterService],
})
export class AiModule {}