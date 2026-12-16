// Обсуждение проекта с агентом
export const chat = {
  scope: {
    next: 'for the next iteration',
    always: 'for all iterations until you cancel it',
    plan: 'for planning sessions',
  },
  loading: 'Loading…',
  reading: 'reading: {{activity}}',
  thinking: 'thinking…',
  placeholder:
    'What do we build next? For example: split the payments task into parts. A screenshot or a file — ⌘V or drag it in',
  about:
    'The agent reads the code, loop files and your attachments but changes nothing by itself: the backlog, settings and notes are applied with a button.',
  send: 'send',
  contextTitle: 'This is how much the agent rereads on every message of this conversation',
  context: ' · context ~{{tokens}}k',
  newChat: 'New conversation',
  stop: 'Stop',
  sendButton: 'Send',
  coldTitle: 'The conversation is large and has been quiet for a while',
  coldConfirm: 'Send anyway',
  cold: 'The context of this conversation is ~{{tokens}}k tokens, and the last answer was more than {{minutes}} minutes ago: the session cache has most likely expired. This message loads the whole context again and costs noticeably more than usual. If you only need the gist, it is cheaper to start a new conversation and retell it.',
  resetTitle: 'Start a new conversation?',
  resetConfirm: 'Start over',
  reset:
    'The current conversation goes to the archive — you can return to it through “History”. The agent starts without its context.',
  introTitle: 'Discuss the project with the agent',
  intro1:
    'It sees the idea and goals, the backlog, done and blocked work, recent iterations and settings, and reads the code itself. Ask what to do next, ask it to split or reorder tasks, argue about the quality bar.',
  intro2:
    'When you agree, the agent sends a proposal: a new backlog, a settings edit or a note for the loop. Nothing changes until you press “Apply”. You can talk while the loop is running too: the loop agent does not see the conversation until it is applied.',
  noAnswer: 'No answer received',
  proposal: {
    task: 'Task with a spec',
    backlog: 'New tasks',
    config: 'Settings edit',
    note: 'Note {{scope}}',
    applied: 'applied',
    dismissed: 'declined',
    pending: 'awaiting decision',
    apply: 'Apply',
    dismiss: 'Decline',
    hide: 'Hide the text',
    fullSpec: 'Full spec',
    fullText: 'Full text',
  },
  spec: {
    top: 'To the top of the backlog',
    bottom: 'To the end of the backlog',
    counts: ' · requirements {{requirements}} · subtasks {{subtasks}}',
    requirements: 'Requirements',
    outOfScope: 'Excluded',
    subtasks: 'Subtasks',
    more: 'and {{count}} more',
  },
  diff: {
    top: 'New tasks: {{count}}, to the top of the backlog',
    bottom: 'New tasks: {{count}}, to the end of the backlog',
    skipped: '; already open and will be skipped: {{count}}',
  },
};
