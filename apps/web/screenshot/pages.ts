import type { Locator, Page } from '@playwright/test';

/** The audience the screenshot run creates, for the pages that show one audience. */
export interface Fixture {
  audienceId: string;
  audienceName: string;
}

export interface ScreenshotPage {
  id: string;
  /** Names the page in file lists, headings and alt text. */
  title: string;
  /** The route in src/router.tsx that this page covers. */
  route: string;
  /** The file, from apps/web, with the component the route renders: where its import tree starts. */
  component: string;
  path: (fixture: Fixture) => string;
  // Structure, not wording: a visual change may reword the page.
  /** The page's main content, visible once its data is shown. */
  content: (page: Page) => Locator;
}

const table = (page: Page) => page.getByRole('table');
const firstCombobox = (page: Page) => page.getByRole('combobox').first();

export const PAGES = [
  {
    id: 'audience-list',
    title: 'Audience list',
    route: '/',
    component: 'src/audiences/AudienceListPage.tsx',
    path: () => '/',
    content: table,
  },
  {
    id: 'new-audience',
    title: 'New audience',
    route: '/audiences/new',
    component: 'src/audiences/AudienceBuilderPage.tsx',
    path: () => '/audiences/new',
    content: firstCombobox,
  },
  {
    id: 'edit-audience',
    title: 'Edit audience',
    route: '/audiences/:id',
    component: 'src/audiences/AudienceBuilderPage.tsx',
    path: ({ audienceId }) => `/audiences/${audienceId}`,
    content: firstCombobox,
  },
  {
    id: 'members',
    title: 'Audience members',
    route: '/audiences/:id/members',
    component: 'src/audiences/AudienceMembersPage.tsx',
    path: ({ audienceId }) => `/audiences/${audienceId}/members`,
    content: table,
  },
  {
    id: 'run-history',
    title: 'Run history',
    route: '/runs',
    component: 'src/runs/RunHistoryPage.tsx',
    path: () => '/runs',
    content: table,
  },
] as const satisfies readonly ScreenshotPage[];

export type PageId = (typeof PAGES)[number]['id'];

export const PAGE_IDS: readonly PageId[] = PAGES.map((page) => page.id);

export const isPageId = (id: string): id is PageId => PAGE_IDS.some((known) => known === id);

export function pageById(id: PageId): ScreenshotPage {
  const page = PAGES.find((candidate) => candidate.id === id);
  if (!page) throw new Error(`Unknown page: ${id}`);
  return page;
}
