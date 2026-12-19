import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { z } from 'zod';

import { LOOP_FILE_KEYS } from '@shared/loop';
import { reportRangeSchema } from '@shared/report';

import { Shell } from './components/shell';
import { APP_SETTINGS_SECTION_IDS, PROJECT_SETTINGS_TAB_IDS } from './lib/settings-index';
import { useTheme } from './lib/use-theme';
import { AnalyticsScreen } from './screens/analytics';
import { AppSettingsScreen } from './screens/app-settings';
import { BacklogScreen } from './screens/backlog';
import { ChatScreen } from './screens/chat';
import { FilesScreen } from './screens/files';
import { HomeScreen } from './screens/home';
import { MiniScreen } from './screens/mini';
import { NewProjectScreen } from './screens/new-project';
import { OverviewScreen } from './screens/overview';
import { ProjectLayout } from './screens/project-layout';
import { ProjectSettingsScreen } from './screens/project-settings';
import { ReportScreen } from './screens/report';
import { VideoScreen } from './screens/video';

// Корень применяет тему из настроек ко всем окнам: основному и мини
function Root() {
  useTheme();
  return <Outlet />;
}

const rootRoute = createRootRoute({ component: Root });

// Основные экраны живут в оболочке с боковой панелью; мини-окно — отдельно, без неё
const appRoute = createRoute({ getParentRoute: () => rootRoute, id: '_app', component: Shell });
const miniRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mini',
  component: MiniScreen,
});

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: HomeScreen });
const newRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/new',
  component: NewProjectScreen,
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: AppSettingsScreen,
  validateSearch: z.object({
    mode: z.enum(['advanced']).optional(),
    section: z.enum(APP_SETTINGS_SECTION_IDS).optional(),
  }),
});

export const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects/$projectId',
  component: ProjectLayout,
  // task — окно задачи поверх любого экрана проекта: ссылки на задачи открывают его, не уводя с экрана
  validateSearch: z.object({ task: z.string().optional() }),
});

export const overviewRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/',
  component: OverviewScreen,
  validateSearch: z.object({ iteration: z.string().optional() }),
});

export const backlogRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/backlog',
  component: BacklogScreen,
});

export const chatRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/chat',
  component: ChatScreen,
});

export const filesRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/files',
  component: FilesScreen,
  validateSearch: z.object({ file: z.enum(LOOP_FILE_KEYS).optional() }),
});

export const reportRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/report',
  component: ReportScreen,
  validateSearch: z.object({ range: reportRangeSchema.optional() }),
});

export const videoRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/video',
  component: VideoScreen,
});

export const analyticsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/analytics',
  component: AnalyticsScreen,
});

export const projectSettingsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/settings',
  component: ProjectSettingsScreen,
  validateSearch: z.object({
    tab: z.enum(PROJECT_SETTINGS_TAB_IDS).optional(),
    section: z.string().optional(),
  }),
});

const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    homeRoute,
    newRoute,
    settingsRoute,
    projectRoute.addChildren([
      overviewRoute,
      chatRoute,
      reportRoute,
      analyticsRoute,
      backlogRoute,
      videoRoute,
      filesRoute,
      projectSettingsRoute,
    ]),
  ]),
  miniRoute,
]);

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultNotFoundComponent: () => <Outlet />,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
