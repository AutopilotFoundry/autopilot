import type { BacklogModule } from '../backlog';
import type { IterationModule } from '../iteration';
import type { ProjectModule } from '../project';

import { LegacyImportService } from './application/legacy-import.service';
import { LegacyJournalParser } from './domain/legacy-journal.parser';
import { LegacyScriptParser } from './domain/legacy-script.parser';
import { LegacySourceReader } from './infrastructure/legacy-source.reader';

export function createLegacyImportModule(
  projects: ProjectModule,
  iterations: IterationModule,
  backlog: BacklogModule,
) {
  const service = new LegacyImportService(
    new LegacySourceReader(),
    new LegacyScriptParser(),
    new LegacyJournalParser(),
    projects.inspector,
    projects.service,
    projects.files,
    iterations.repository,
    backlog.service,
    backlog.markdown,
  );
  return { service };
}

export type LegacyImportModule = ReturnType<typeof createLegacyImportModule>;
