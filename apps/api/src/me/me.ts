// The signed-in person across their workspaces: who they are, the workspaces they are a member of, and
// the one to open.
import { asc, eq } from 'drizzle-orm'

import { type Db, memberships, users, workspaces } from '@dazbee/db'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type Me,
  NotificationPreferences,
  type UpdateNotificationPreferences,
} from '@dazbee/schema'

import { workspaceToOpen } from '../workspace/workspace.ts'

/**
 * The person, their workspaces by name with their role and whether they are limited to some brands there,
 * and the one to open; null when there is no such person.
 */
export async function findMe(db: Db, userId: string): Promise<Me | null> {
  const [[user], theirs, open] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, userId)),
    db
      .select({ id: workspaces.id, name: workspaces.name, role: memberships.role, limited: memberships.limited })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(workspaces.name), asc(workspaces.id)),
    workspaceToOpen(db, userId),
  ])
  return user ? { ...user, workspaces: theirs, open } : null
}

/** The person's saved notification preferences, or the defaults when none have been saved yet. */
export async function findNotificationPreferences(db: Db, userId: string): Promise<NotificationPreferences | null> {
  const [user] = await db
    .select({ notificationPrefs: users.notificationPrefs })
    .from(users)
    .where(eq(users.id, userId))
  if (!user) return null
  const parsed = NotificationPreferences.safeParse(user.notificationPrefs)
  return parsed.success ? parsed.data : { ...DEFAULT_NOTIFICATION_PREFERENCES }
}

/** Atomically merges `patch` into the person's saved notification preferences and returns the updated values. */
export async function updateNotificationPreferences(
  db: Db,
  userId: string,
  patch: UpdateNotificationPreferences,
): Promise<NotificationPreferences | null> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ notificationPrefs: users.notificationPrefs })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
    if (!user) return null
    const parsed = NotificationPreferences.safeParse(user.notificationPrefs)
    const current = parsed.success ? parsed.data : { ...DEFAULT_NOTIFICATION_PREFERENCES }
    const next: NotificationPreferences = {
      aiDone: patch.aiDone ?? current.aiDone,
      comments: patch.comments ?? current.comments,
      invites: patch.invites ?? current.invites,
    }
    await tx.update(users).set({ notificationPrefs: next }).where(eq(users.id, userId))
    return next
  })
}
