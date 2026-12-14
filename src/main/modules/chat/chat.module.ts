import type { Clock } from '../../shared/clock';
import type { EventBus } from '../../shared/event-bus';
import type { IterationModule } from '../iteration';
import type { LoopModule } from '../loop';
import { LimitPolicy } from '../loop';
import type { ProjectModule } from '../project';

import { ChatService } from './application/chat.service';
import { ChatPromptPolicy } from './domain/chat-prompt.policy';
import { ChatProposalPolicy } from './domain/chat-proposal.policy';
import { ChatStore } from './infrastructure/chat-store';

export interface ChatModuleDeps {
  projects: ProjectModule;
  iterations: IterationModule;
  loop: LoopModule;
  bus: EventBus;
  clock: Clock;
}

export function createChatModule(deps: ChatModuleDeps) {
  const service = new ChatService({
    projects: deps.projects.service,
    files: deps.projects.files,
    iterations: deps.iterations.repository,
    agents: deps.loop.agents,
    limits: new LimitPolicy(),
    store: new ChatStore(),
    proposals: new ChatProposalPolicy(),
    prompts: new ChatPromptPolicy(),
    bus: deps.bus,
    clock: deps.clock,
    loopPhase: projectId => deps.loop.supervisor.status(projectId).phase,
  });
  return { service };
}

export type ChatModule = ReturnType<typeof createChatModule>;
