// Ревью итерации человеком и просмотр коммита
export const iteration = {
  decision: {
    accepted: 'accepted',
    changes: 'in rework',
    reverted: 'reverted',
  },
  review: 'Review',
  optional: 'optional: the loop does not wait for a decision, nothing happens without it',
  hideHelp: 'hide',
  showHelp: 'what do the buttons do?',
  change: 'Change the decision',
  acceptTitle:
    'Mark that you have looked and agree. Only a mark: code, backlog and loop do not change',
  accept: 'Accept',
  reworkTitle: 'Your comment becomes the first backlog task: the agent reworks this iteration next',
  rework: 'Rework',
  revertTitle:
    'Revert the iteration commits with git revert: right away if the loop is stopped, or as a task for the agent if it is running',
  revert: 'Revert',
  resume: 'Finish from the branch',
  helpAccept:
    '<b>Accept</b> — only a mark “looked, all good”. Removes the iteration from the unreviewed counter; does not touch code or the loop.',
  helpRework:
    '<b>Rework</b> — write what is wrong, and it becomes the first backlog task: the agent takes it next.',
  helpRevert:
    '<b>Revert</b> — the iteration commits are reverted by new commits (git revert), history is not rewritten. Loop stopped — right away; running — the revert becomes the agent’s first task.',
  helpResume:
    '<b>Finish from the branch</b> — the rolled back work lies in a separate branch; the agent carries over what is needed and fixes the cause of the rollback.',
  helpNothing: 'Pressing nothing is fine too: the loop keeps working.',
  reworkPlaceholder: 'What to fix — goes to the agent as the first task',
  notePlaceholder: 'A clarification for the agent (optional)',
  comment: 'Comment',
  cancel: 'Cancel',
  queue: 'Create the task',
  confirmTitle: 'Revert iteration #{{number}}?',
  confirm: 'Revert the commits',
  confirmAbout:
    'If the loop is stopped, the commits are reverted right away with git revert — by new commits, history is not rewritten. If the loop is running, the revert becomes the agent’s first task.',
  close: 'Close',
  commitChanges: 'Commit changes',
  readingCommit: 'Reading the commit…',
  commitTruncated: 'The commit is large: only part is shown, the whole thing — in git',
};
