import type { Clock } from '../../shared/clock';
import type { EventBus } from '../../shared/event-bus';
import type { BacklogModule } from '../backlog';
import type { IterationModule } from '../iteration';
import type { LoopModule } from '../loop';
import { LimitPolicy } from '../loop';
import type { ProjectModule } from '../project';

import { AssistService } from './application/assist.service';
import { ChatService } from './application/chat.service';
import { ReadOnlyAgent } from './application/read-only-agent';
import { AssistPolicy } from './domain/assist.policy';
import { ChatPromptPolicy } from './domain/chat-prompt.policy';
import { ChatProposalPolicy } from './domain/chat-proposal.policy';
import { ChatStore } from './infrastructure/chat-store';
import { ClaudeTranscripts } from './infrastructure/claude-transcripts';

export interface ChatModuleDeps {
  projects: ProjectModule;
  iterations: IterationModule;
  backlog: BacklogModule;
  loop: LoopModule;
  bus: EventBus;
  clock: Clock;
}

export function createChatModule(deps: ChatModuleDeps) {
  const reader = new ReadOnlyAgent(deps.loop.agents, new LimitPolicy());
  const service = new ChatService({
    projects: deps.projects.service,
    files: deps.projects.files,
    iterations: deps.iterations.repository,
    backlog: deps.backlog.service,
    markdown: deps.backlog.markdown,
    reader,
    store: new ChatStore(new ClaudeTranscripts()),
    proposals: new ChatProposalPolicy(),
    prompts: new ChatPromptPolicy(),
    bus: deps.bus,
    clock: deps.clock,
    loopPhase: projectId => deps.loop.supervisor.status(projectId).phase,
  });
  const assist = new AssistService({
    projects: deps.projects.service,
    reader,
    policy: new AssistPolicy(),
    clock: deps.clock,
  });
  return { service, assist };
}

export type ChatModule = ReturnType<typeof createChatModule>;
