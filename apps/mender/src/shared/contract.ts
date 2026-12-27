import { filesContract } from '@emdash/core/runtimes/files/api';
import { gitContract } from '@emdash/core/runtimes/git/api';
import { resourceUsageContract } from '@emdash/core/runtimes/resource-usage/api';
import { terminalsContract } from '@emdash/core/runtimes/terminals/api';
import { tuiAgentsContract } from '@emdash/core/runtimes/tui-agents/api';
import { workspaceRegistryContract } from '@emdash/core/runtimes/workspace-registry/api';
import { hostDependenciesContract } from '@emdash/core/services/host-dependencies/api';
import { defineContract } from '@emdash/wire/rpc';
import { pullRequestsContract } from '@upstream/services/pull-requests/api/contract';
import { agentsContract } from './agents';
import { appSettingsContract } from './app-settings';
import { boardContract } from './board';
import { buildingContract } from './building';
import { changesContract } from './changes';
import { crewContract } from './crew';
import { draftingContract } from './drafting';
import { findingContract } from './finding';
import { githubContract } from './github';
import { jiraContract } from './jira';
import { jobContract } from './job';
import { projectsContract } from './projects';
import { promptsContract } from './prompts';
import { schedulesContract } from './schedules';
import { skyContract } from './sky';
import { tasksContract } from './tasks';
import { updatesContract } from './updates';
import { villageContract } from './village';

/**
 * Mender's renderer-facing contract.
 *
 * Two kinds of domain sit here and always will. The runtime ones are emdash's,
 * forwarded straight through from @emdash/core to the subprocess that serves
 * them. The village's own — what is on the island and what state it is in —
 * are ours, and nothing upstream has an opinion about them.
 */
export const menderDomainContracts = {
  agents: agentsContract,
  appSettings: appSettingsContract,
  board: boardContract,
  building: buildingContract,
  changes: changesContract,
  crew: crewContract,
  drafting: draftingContract,
  files: filesContract,
  finding: findingContract,
  git: gitContract,
  github: githubContract,
  host: hostDependenciesContract,
  jira: jiraContract,
  jobs: jobContract,
  projects: projectsContract,
  prompts: promptsContract,
  pulls: pullRequestsContract,
  resourceUsage: resourceUsageContract,
  schedules: schedulesContract,
  sky: skyContract,
  tasks: tasksContract,
  terminals: terminalsContract,
  tuiAgents: tuiAgentsContract,
  updates: updatesContract,
  village: villageContract,
  workspaces: workspaceRegistryContract,
} as const;

export const menderWireContract = defineContract(menderDomainContracts);

export type MenderWireContract = typeof menderWireContract;
