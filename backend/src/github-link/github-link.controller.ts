import { Controller } from '@nestjs/common';
import { GithubLinkService } from './github-link.service';

@Controller('github-links')
export class GithubLinkController {
  constructor(private readonly githubLinkService: GithubLinkService) {}
}
