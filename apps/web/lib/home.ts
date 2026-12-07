// Where the app opens (#84, ADR-0013): a workspace with one brand starts on that brand's brief; one
// with several starts on the list. A person in several workspaces moves between them from the crumb.
import type { BrandSummary, WorkspaceSummary } from '@dazbee/schema'

/** A brand's own pages, beside its home: its designs, its templates and its kit. */
export type BrandPage = 'designs' | 'templates' | 'kit'

/** What the sidebar switcher shows for the current screen. */
export type SwitcherMode = 'brand' | 'workspace' | 'none'

const FROM_PANEL: Record<string, BrandPage> = { recent: 'designs', templates: 'templates', kit: 'kit' }

/** The brand to open straight away, or null to show the list. */
export function openingBrand(brands: readonly BrandSummary[]): BrandSummary | null {
  return brands.length === 1 ? (brands[0] ?? null) : null
}

/** Whether the brand list shows beside a brand's page: once there are two. */
export const showsBrandList = (brands: readonly BrandSummary[]) => brands.length > 1

/** Whether the crumb starts with the workspace and a menu of the person's workspaces: once there are two. */
export const showsWorkspaceList = (workspaces: readonly WorkspaceSummary[]) => workspaces.length > 1

/**
 * Inside a brand, show the full brand/workspace switcher; on workspace-level screens, show a
 * workspaces-only switcher when there are multiple workspaces, and nothing for a single workspace.
 */
export function sidebarSwitcherMode(
  activeBrand: BrandSummary | undefined,
  workspaces: readonly WorkspaceSummary[],
): SwitcherMode {
  if (activeBrand) return 'brand'
  return showsWorkspaceList(workspaces) ? 'workspace' : 'none'
}

/**
 * The app opens on onboarding (#109) until the workspace has a brand; never for a member limited to some
 * brands, whose page says they have none yet.
 */
export const needsWelcome = (brands: readonly BrandSummary[], limited: boolean) => brands.length === 0 && !limited

/** The page an old ?show= panel link means now, or null. */
export const brandPage = (show: string | undefined): BrandPage | null => (show ? (FROM_PANEL[show] ?? null) : null)
