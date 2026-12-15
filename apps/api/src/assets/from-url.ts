// Pictures a brand adds from outside, from a link or a website's logo, fetched through the safe fetch, or sent to an
// agent's upload link: stored by their hash and recorded with the upload path's checks (the hash, the header,
// CanvasKit's decode, the SVG reader), as an upload is, one at a time.
import { createHash } from 'node:crypto'

import { type FetchedFile, outsidePictureType, safeFetch, type SafeFetchSettings } from '@dazbee/ai'
import type { Db } from '@dazbee/db'
import {
  type AddAssetFromUrl,
  type AssetSummary,
  FROM_URL_TIMEOUT_MS,
  type ImageType,
  MAX_UPLOAD_BYTES,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { assertAssetOwner, type AssetOwner, InvalidUpload, recordAsset, withTags } from './assets.ts'

/** Another picture is being added from a link; this one is refused until it ends. */
export class AddingFromUrlBusy extends Error {
  constructor() {
    super('Dazbee is busy adding another picture from a link; try again in a moment')
  }
}

/** The pictures from links a member may add in an hour, themselves and their agents together. */
export const FROM_URL_PER_HOUR = 60
/**
 * The most pictures added from links at once in the process: one, as each holds up to `MAX_UPLOAD_BYTES` and a
 * decode while it is fetched and recorded.
 */
const MAX_ADDING_AT_ONCE = 1

/** The pictures being added from links now. */
let adding = 0

/**
 * The asset of the picture at `input.url` in the brand's library: a new one named `input.name` (else by the link's
 * file name, else its host), or the brand's asset of the same bytes; either way with `input.tags` joining its own.
 * It throws `FetchRefused` for a link the safe fetch refuses, `InvalidUpload` for a file that isn't a picture
 * Dazbee takes from a link, and `AddingFromUrlBusy` past `MAX_ADDING_AT_ONCE`.
 */
export async function addAssetFromUrl(
  db: Db,
  storage: Storage,
  outside: SafeFetchSettings,
  workspaceId: string,
  brandId: string,
  input: AddAssetFromUrl,
): Promise<AssetSummary> {
  const owner = await assertAssetOwner(db, workspaceId, brandId, {
    projectId: input.projectId,
    designId: input.designId,
    boardId: input.boardId,
    folderId: input.folderId,
  })
  return addingFromOutside(async () => {
    const file = await safeFetch(input.url, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: FROM_URL_TIMEOUT_MS }, outside)
    return recordFetched(db, storage, workspaceId, brandId, file, {
      name: input.name ?? nameOf(input.url),
      tags: input.tags ?? [],
      owner,
    })
  })
}

/**
 * What `add` gives, run while it holds one of the `MAX_ADDING_AT_ONCE` places for a picture from outside, as each
 * holds a file and its decode; it throws `AddingFromUrlBusy` when none is free.
 */
export async function addingFromOutside<T>(add: () => Promise<T>): Promise<T> {
  if (adding >= MAX_ADDING_AT_ONCE) throw new AddingFromUrlBusy()
  adding++
  try {
    return await add()
  } finally {
    adding--
  }
}

/**
 * The asset of a picture fetched from outside, recorded as an upload is: stored by its hash, a new asset named
 * `name` or the brand's asset of the same bytes, with `tags` joining its own. It runs inside `addingFromOutside`,
 * and throws `InvalidUpload` for a file that isn't a picture Dazbee takes from outside.
 */
export async function recordFetched(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  file: FetchedFile,
  named: {
    name: string
    tags: readonly string[]
    initialTags?: readonly string[] | undefined
    owner?: AssetOwner | undefined
  },
): Promise<AssetSummary> {
  return recordPicture(
    db,
    storage,
    workspaceId,
    brandId,
    file.bytes,
    outsidePictureType(file, (message) => new InvalidUpload(message)),
    named,
  )
}

/**
 * The asset of a picture from outside whose type is `contentType`, checked already: stored by its hash and recorded
 * as an upload is, a new asset named `name` or the brand's asset of the same bytes, with `tags` joining its own. It
 * runs inside `addingFromOutside`, and throws `InvalidUpload` for bytes the upload path refuses.
 */
export async function recordPicture(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  bytes: Uint8Array,
  contentType: ImageType,
  {
    name,
    tags,
    initialTags,
    owner,
  }: {
    name: string
    tags: readonly string[]
    initialTags?: readonly string[] | undefined
    owner?: AssetOwner | undefined
  },
): Promise<AssetSummary> {
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const key = originalKey(workspaceId, sha256)
  if (!(await storage.exists(key))) await storage.put(key, bytes, contentType)
  const asset = await recordAsset(db, storage, workspaceId, brandId, sha256, name, bytes, owner, initialTags)
  return withTags(db, workspaceId, brandId, asset, tags)
}

/** A picture's name from its link: the last part of its path, else its host, at most 120 characters. */
function nameOf(link: string): string {
  const url = new URL(link)
  const last = url.pathname.split('/').findLast(Boolean) ?? ''
  let name: string
  try {
    name = decodeURIComponent(last)
  } catch {
    name = last
  }
  return (name.trim() || url.hostname).slice(0, 120)
}
