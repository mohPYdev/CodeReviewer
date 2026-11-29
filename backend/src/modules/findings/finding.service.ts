import { Errors } from '../../lib/errors.ts';
import type { Logger } from '../../lib/logger.ts';
import type { AuthUser } from '../auth/auth.types.ts';
import type { Finding, FindingResolution } from '../reviews/review.types.ts';
import type { FindingRepository } from './finding.repository.ts';

export class FindingService {
  readonly #findings: FindingRepository;
  readonly #logger: Logger;
  readonly #now: () => Date;

  constructor(deps: { findings: FindingRepository; logger: Logger; now?: () => Date }) {
    this.#findings = deps.findings;
    this.#logger = deps.logger.child({ module: 'findings' });
    this.#now = deps.now ?? (() => new Date());
  }

  /** Accept, dismiss, or reopen a finding. Only the snippet owner may do this. */
  resolve(findingId: number, resolution: FindingResolution, user: AuthUser): Finding {
    const finding = this.#findings.findById(findingId);
    if (!finding) throw Errors.notFound('Finding not found');
    if (this.#findings.findSnippetOwnerId(findingId) !== user.id) {
      throw Errors.forbidden('Only the snippet owner can resolve findings');
    }

    if (finding.resolution !== resolution) {
      this.#findings.setResolution(findingId, resolution, user.id, this.#now());
      this.#logger.info(
        { findingId, from: finding.resolution, to: resolution },
        'Finding resolution changed',
      );
    }
    return this.#findings.findById(findingId) as Finding;
  }
}
