// Workspace RBAC authorization matrix across Owner, Admin, Editor, and Reviewer roles.
import { describe, expect, it } from 'vitest'

import { MEMBER_ROLES } from '@dazbee/schema'

import {
  asksBeforeRole,
  canAddBrand,
  canChange,
  canChangeTemplate,
  canInvite,
  canLeave,
  canLimit,
  canRenameWorkspace,
  rowControls,
} from './settings-rights.ts'

const shown = ({ role, brands, remove, handOver }: ReturnType<typeof rowControls>) =>
  [role && 'R', brands && 'B', remove && 'X', handOver && 'H'].filter(Boolean).join('') || '-'

describe('settings RBAC rights', () => {
  it('enforces workspace, invite, library, brand, and template permissions per role and brand-limit state', () => {
    expect(
      MEMBER_ROLES.map((r) => [
        r,
        canRenameWorkspace(r),
        canInvite(r),
        canChange(r),
        canAddBrand(r, false),
        canAddBrand(r, true),
        canChangeTemplate(r, true, 'brand'),
        canChangeTemplate(r, true, 'workspace'),
      ]),
    ).toEqual([
      ['owner', true, true, true, true, false, true, false],
      ['admin', true, true, true, true, false, true, false],
      ['editor', false, false, true, true, false, true, false],
      ['reviewer', false, false, false, false, false, false, false],
    ])
  })

  it('enforces brand-limit eligibility, promotion confirmation, and leave rules', () => {
    expect(MEMBER_ROLES.map((r) => [r, canLimit(r), canLeave(r)])).toEqual([
      ['owner', false, false],
      ['admin', false, true],
      ['editor', true, true],
      ['reviewer', true, true],
    ])
    expect([
      asksBeforeRole(['b1'], 'admin'),
      asksBeforeRole([], 'admin'),
      asksBeforeRole(null, 'admin'),
      asksBeforeRole(['b1'], 'editor'),
    ]).toEqual([true, true, false, false])
  })

  it('computes member row controls across every viewer × target role combination and self-rows', () => {
    expect(
      MEMBER_ROLES.map((viewer) => [
        viewer,
        ...MEMBER_ROLES.map((row) => shown(rowControls(viewer, row, false))),
        shown(rowControls(viewer, viewer, true)),
      ]),
    ).toEqual([
      ['owner', '-', 'RXH', 'RBX', 'RBX', '-'],
      ['admin', '-', 'RX', 'RBX', 'RBX', '-'],
      ['editor', '-', '-', '-', '-', '-'],
      ['reviewer', '-', '-', '-', '-', '-'],
    ])
  })
})
