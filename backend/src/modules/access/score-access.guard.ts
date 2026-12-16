import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AccessService } from './access.service';

const SCORE_PROFILE_FIELDS = [
  'province',
  'subjectType',
  'score',
  'rank',
  'subjectScores',
  'selectedSubjects',
  'userSubjects',
  'examMode',
  'firstSubject',
];

@Injectable()
export class ScoreAccessGuard implements CanActivate {
  constructor(private readonly accessService: AccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    request.scoreAccess = await this.accessService.assertScoreAccess(request.user, this.scoreProfilePayload(request));
    return true;
  }

  private scoreProfilePayload(request: any) {
    const source = request?.body && Object.keys(request.body).length ? request.body : request?.query || {};
    const context = source?.context && typeof source.context === 'object' ? source.context : null;
    const payload = context ? { ...context, ...this.pickScoreProfileFields(source) } : { ...source };
    for (const key of SCORE_PROFILE_FIELDS) {
      if (payload[key] === undefined && context && context[key] !== undefined) payload[key] = context[key];
    }
    return payload;
  }

  private pickScoreProfileFields(source: any) {
    const result: Record<string, unknown> = {};
    for (const key of SCORE_PROFILE_FIELDS) {
      if (source?.[key] !== undefined) result[key] = source[key];
    }
    return result;
  }
}
