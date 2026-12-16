// Конфигурация проекта: подписи видов задач и наполнения, значения по умолчанию для нового проекта
export const config = {
  focus: {
    features: {
      label: 'New features',
      prompt: 'new features and mechanics the project does not have yet',
    },
    polish: {
      label: 'Polishing what exists',
      prompt: 'polishing and extending existing features: missing details, rules, edge cases',
    },
    hardening: {
      label: 'Reliability and security',
      prompt: 'hardening: bugs, races, security holes, resilience to failures',
    },
    performance: {
      label: 'Performance',
      prompt: 'performance: measurements, load, profiling, optimization',
    },
  },
  content: {
    none: {
      label: 'Not needed',
      prompt: 'no content is needed: the mechanics and empty interface states are enough',
    },
    sample: {
      label: 'For testing',
      prompt:
        'a few sample data and content items so the feature is visible and can be tried by hand',
    },
    full: {
      label: 'Release ready',
      prompt:
        'full content within reason: all the content, data and texts without which the feature is not ready for users',
    },
  },
  defaults: {
    layers: {
      server: 'Logic and data on the server',
      contracts: 'Contracts and APIs between parts',
      ui: 'Interface: windows, buttons, empty states, loading and errors',
      content: 'Content and data',
      check: 'End to end check (the interface — in the browser)',
    },
    aspects: {
      ui: 'Interface: everything is reachable and clickable, clear without hints, consistent with the rest',
      states: 'Interface states: empty, loading, error, no access',
      logic: 'Logic: correctness, edge cases, input errors',
      reliability:
        'Reliability and security: permissions, races, repeated actions, state persistence',
      performance: 'Performance: no extra requests or lag on typical volumes',
    },
    commitRules:
      'Conventional Commits: type(scope): description; type is feat, fix, refactor, perf, docs, test or chore, scope is the affected part of the project.\nSmall self contained commits, one logical change each, a short and to the point description.',
  },
};
