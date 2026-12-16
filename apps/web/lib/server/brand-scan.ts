// The API's brand scan calls, from the web app's server only: what a brand's scans learned, its looks, the person's
// edits of its brand profile, its website, and its scan, read and started, with the pictures it shows as it plays.
import 'server-only'

import { z } from 'zod'

import {
  AccountCorrected,
  BrandProfile,
  BrandProfileView,
  BrandScanStatus,
  BrandWebsite,
  KitLooksView,
} from '@dazbee/schema'

import { ApiFailure, brandRoot, call, callBytes, type CallOptions } from './api.ts'

/** What the brand's scans learned: its website, its brand profile and the site's fonts Dazbee doesn't have. */
export const getBrandProfile = (workspaceId: string, brandId: string, options?: CallOptions) =>
  call(BrandProfileView, `${brandRoot(workspaceId, brandId)}/kit/profile`, undefined, options)

/** The brand's looks and brand core, and every design its scans kept, the removed ones too. */
export const getKitLooks = (workspaceId: string, brandId: string, options?: CallOptions) =>
  call(KitLooksView, `${brandRoot(workspaceId, brandId)}/kit/looks`, undefined, options)

/** Stores the person's edit of a profile field, or with `value` undefined drops it; the profile as it then is. */
export const editBrandProfile = (workspaceId: string, brandId: string, field: string, value: unknown) =>
  call(
    BrandProfile,
    `${brandRoot(workspaceId, brandId)}/kit/profile/${encodeURIComponent(field)}`,
    value === undefined ? { method: 'DELETE' } : { method: 'PUT', body: { value } },
    { signIn: false },
  )

/** Saves the brand's website, without scanning it. */
export const setBrandWebsite = (workspaceId: string, brandId: string, website: string) =>
  call(
    BrandWebsite,
    `${brandRoot(workspaceId, brandId)}/website`,
    { method: 'PUT', body: { website } },
    {
      signIn: false,
    },
  )

/** The brand's latest scan, stage by stage, and when the next may start. */
export const getBrandScan = (workspaceId: string, brandId: string, options?: CallOptions) =>
  call(BrandScanStatus, `${brandRoot(workspaceId, brandId)}/scan`, undefined, options)

/** The picture at `place` the brand's scan `job` shows as it plays, scaled down, with its type; null when it has none. */
export async function scanPicture(workspaceId: string, brandId: string, jobId: string, place: string) {
  try {
    const bytes = await callBytes(
      `${brandRoot(workspaceId, brandId)}/scan/${encodeURIComponent(jobId)}/pictures/${encodeURIComponent(place)}`,
    )
    // The API scales a picture down to a PNG or a JPEG, and a PNG starts with this byte.
    return { bytes, type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 404) return null
    throw e
  }
}

/** Starts a scan of the brand's website; refused with the API's refusal and when the next may start. */
export const startBrandScan = (workspaceId: string, brandId: string) =>
  call(BrandScanStatus, `${brandRoot(workspaceId, brandId)}/scan`, { method: 'POST' }, { signIn: false })

/** Starts a kit rebuild: the brand's looks worked out again from the past ads left in; its AI job. */
export const startKitRebuild = (workspaceId: string, brandId: string) =>
  call(
    z.object({ job: z.string() }),
    `${brandRoot(workspaceId, brandId)}/kit/rebuild`,
    { method: 'POST' },
    { signIn: false },
  )

/** Removes a past ad from every later profile, or puts it back. */
export const setPastAdRemoved = (workspaceId: string, brandId: string, pastAdId: string, removed: boolean) =>
  call(
    z.null(),
    `${brandRoot(workspaceId, brandId)}/kit/past-ads/${encodeURIComponent(pastAdId)}`,
    { method: 'PATCH', body: { removed } },
    { signIn: false },
  )

/** Switches one of the brand's looks off, so new drafts don't use it, or back on. */
export const setLookOff = (workspaceId: string, brandId: string, lookId: string, off: boolean) =>
  call(
    z.null(),
    `${brandRoot(workspaceId, brandId)}/kit/looks/${encodeURIComponent(lookId)}`,
    { method: 'PUT', body: { off } },
    { signIn: false },
  )

/** Stores the person's correction of an account and starts a Refresh under the day's limits. */
export const correctAccount = (workspaceId: string, brandId: string, kind: string, link: string | null) =>
  call(
    AccountCorrected,
    `${brandRoot(workspaceId, brandId)}/kit/accounts/${encodeURIComponent(kind)}`,
    { method: 'PUT', body: { link } },
    { signIn: false },
  )
