# Contributing to Autopilot

Autopilot is open source, and changes from the community are welcome: new features, fixes, translations and docs. Every pull request gets reviewed.

## Ideas and bugs

Open an [issue](../../issues/new). For a bug, include the Autopilot version (Settings → bottom of the sidebar), your system, the agent you use and what the loop journal showed. For an idea, describe the problem first, then the solution you have in mind.

## Pull requests

1. Fork the repository and create a branch from `main`: `feat/…`, `fix/…`, `refactor/…`, `docs/…` or `chore/…`.
2. Set up and run the app:

   ```bash
   npm install
   npm run rebuild:native
   npm run dev
   ```

3. Keep one change per pull request. Read [CLAUDE.md](CLAUDE.md): it describes the architecture (modules by DDD layers, IPC checked with zod, settings with defaults in the zod schema) and the conventions.
4. Before you open the pull request, `npm run typecheck`, `npm run lint` and `npm run build` must pass.
5. Every user-facing string goes through `src/shared/i18n`: add it to `en` and `ru`. English is the source, the other languages are type checked against it.
6. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org) (`feat(loop): …`, `fix(settings): …`); commitlint checks them.

In the description, say what changed and why, and how you checked it. Screenshots help for interface changes.

## License of contributions

Autopilot is licensed under the [Functional Source License 1.1](LICENSE.md). By opening a pull request, you agree that your contribution is licensed under the same terms and that Autopilot Foundry may also use it in commercial editions of Autopilot.
