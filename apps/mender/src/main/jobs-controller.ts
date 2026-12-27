import { createController, type Controller } from '@emdash/wire/rpc';
import { expose } from '@emdash/wire/state';
import { jobContract } from '../shared/job';
import type { Jobs } from './jobs';

/** The jobs going on, and what he says about an idea nobody asked for. */
export function createJobsController(jobs: Jobs): Controller {
  return createController(jobContract, {
    jobs: expose(jobContract.jobs, { all: () => jobs.all() }),
    ruleOnExtra: async ({ task, extra, rule }) => await jobs.rule(task, extra, rule),
  });
}
