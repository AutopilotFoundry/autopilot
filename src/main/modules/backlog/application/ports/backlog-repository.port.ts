import type {
  BacklogItemRecord,
  HumanCheckState,
  ItemHolder,
  Requirement,
  SubtaskRecord,
  TaskDraft,
  TaskOrigin,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';

// Пачка правок стоящих задач: patches — поля, remove — удаляемые, moves — перестановки (index с 0) по порядку
export interface EditBatch {
  patches: { itemId: string; patch: ItemPatch }[];
  remove: string[];
  moves: { itemId: string; index: number }[];
}

// Что меняется в задаче помимо статуса: текст, требования продакт-менеджера и ход приёмки
export type ItemPatch = Partial<
  Pick<
    BacklogItemRecord,
    | 'title'
    | 'body'
    | 'tags'
    | 'specced'
    | 'goal'
    | 'requirements'
    | 'outOfScope'
    | 'branch'
    | 'reviewReturns'
    | 'pmReturns'
    | 'lastReturned'
    | 'after'
    | 'merge'
    | 'check'
    | 'bases'
    | 'reviewed'
    | 'accepted'
  >
>;
export type SubtaskPatch = Partial<Pick<SubtaskRecord, 'title' | 'body' | 'tags'>>;

// Новая запись: черновик, кто её завёл и итерация агента (null — не агент), чей откат её уберёт
export interface NewEntry extends TaskDraft {
  origin: TaskOrigin;
  // Заранее выбранный id: так задачи одного списка ссылаются друг на друга в одной транзакции
  id?: string;
  // Задачи, после которых берётся новая (id)
  after?: string[];
  // Задача приходит сразу с требованиями (ТЗ из обсуждения): пишутся вместе с ней, и цикл не заказывает их снова
  spec?: NewSpec;
}

export interface NewSpec {
  goal: string;
  requirements: Requirement[];
  outOfScope: string[];
  subtasks: TaskDraft[];
}

// Найденное в истории проекта: задача или подзадача, сделанная или заблокированная
export interface HistoryHit {
  title: string;
  item: string | null;
  status: TaskStatus;
  note: string | null;
  finishedAt: string | null;
}

// Состояние задачи для порядка «после задачи X»: статус, слияние её ветки и итог
export type ItemState = ItemHolder;

export interface BacklogRepositoryPort {
  // Открытые задачи проекта по порядку, с подзадачами
  open(projectId: string): Promise<BacklogItemRecord[]>;
  // Сделанные или заблокированные задачи, последние закрытые первыми; query — только подходящие под поиск
  finished(
    projectId: string,
    status: Exclude<TaskStatus, 'open'>,
    limit: number,
    offset: number,
    query: string,
  ): Promise<{ items: BacklogItemRecord[]; total: number }>;
  finishedBetween(
    projectId: string,
    status: Exclude<TaskStatus, 'open'>,
    from: string,
    to: string,
  ): Promise<BacklogItemRecord[]>;
  get(itemId: string): Promise<BacklogItemRecord | null>;
  // Сделанные задачи, чьи ветки ждут слияния или не слились, в порядке сдачи
  merging(projectId: string): Promise<BacklogItemRecord[]>;
  // Состояния задач по id; удалённых в ответе нет
  states(ids: string[]): Promise<Map<string, ItemState>>;
  getSubtask(subtaskId: string): Promise<SubtaskRecord | null>;
  countOpen(projectId: string): Promise<number>;
  search(projectId: string, query: string, limit: number): Promise<HistoryHit[]>;

  // Перенос старых файлов одной транзакцией: открытые по порядку, история закрытыми
  importAll(
    projectId: string,
    groups: { open: NewEntry[]; done: NewEntry[]; blocked: NewEntry[] },
    now: string,
  ): Promise<number>;
  countAll(projectId: string): Promise<number>;
  insertItems(
    projectId: string,
    entries: NewEntry[],
    place: TaskPlace,
    createdBy: string | null,
    now: string,
  ): Promise<BacklogItemRecord[]>;
  updateItem(itemId: string, patch: ItemPatch): Promise<void>;
  // Закрыть задачу; её открытые подзадачи закрываются тем же статусом и причиной. check — проверка человеком
  // сделанной задачи (pending — ждёт его); у прочих закрытий сбрасывается
  finishItem(
    itemId: string,
    status: Exclude<TaskStatus, 'open'>,
    note: string | null,
    by: string | null,
    now: string,
    check?: HumanCheckState | null,
  ): Promise<void>;
  // Задача снова открыта: сделанные подзадачи как были, заблокированные открыты
  reopenItem(itemId: string): Promise<void>;
  // Задача и все её подзадачи снова открыты, счётчики возвратов приёмки обнулены
  restartItem(itemId: string): Promise<void>;
  deleteItem(itemId: string): Promise<void>;
  // Задачу вернули с проверки: она снова открыта (слияние и проверка сброшены), замечание — её новая подзадача, сама
  // задача — первой в бэклоге. Одной транзакцией
  returnItem(projectId: string, itemId: string, entry: NewEntry, now: string): Promise<void>;
  // Сделанные задачи, которые ждут проверки человеком, по времени окончания
  awaitingCheck(projectId: string): Promise<BacklogItemRecord[]>;
  // Поставить открытую задачу на место index среди открытых
  moveItem(projectId: string, itemId: string, index: number): Promise<void>;
  // Пачка правок одной транзакцией: поля, удаления, затем перестановки по порядку. undoBy — итерация агента: прежние
  // значения запоминаются, и её откат вернёт их
  applyEdits(
    projectId: string,
    batch: EditBatch,
    undoBy: string | null,
    now: string,
  ): Promise<void>;

  // after — подзадача, сразу за которой встают новые; null — в конец задачи
  insertSubtasks(
    itemId: string,
    entries: NewEntry[],
    after: string | null,
    createdBy: string | null,
    now: string,
  ): Promise<SubtaskRecord[]>;
  updateSubtask(subtaskId: string, patch: SubtaskPatch): Promise<void>;
  finishSubtask(
    subtaskId: string,
    status: Exclude<TaskStatus, 'open'>,
    note: string | null,
    by: string | null,
    now: string,
  ): Promise<void>;
  reopenSubtask(subtaskId: string): Promise<void>;
  // Переделать подзадачу закрытой задачи: задача и эта подзадача открываются вместе, остальные подзадачи как были
  redoSubtask(itemId: string, subtaskId: string): Promise<void>;
  deleteSubtask(subtaskId: string): Promise<void>;

  // Изменения агента в итерации: сколько записей он завёл или закрыл, и какие задачи завёл
  changesBy(iterationId: string): Promise<{ count: number; createdItems: BacklogItemRecord[] }>;
  // Откат итерации: заведённое агентом удаляется, закрытое им снова открыто
  revert(iterationId: string): Promise<void>;
}
