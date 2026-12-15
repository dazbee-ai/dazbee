// Where an object several apps store sits in storage.

export const originalKey = (workspaceId: string, sha256: string) => `workspaces/${workspaceId}/originals/${sha256}`

/**
 * Where a workspace's temporary files sit, in a folder of their own, such as a job's: pictures a job only looks at,
 * deleted once it is done with them.
 */
export const temporaryFolder = (workspaceId: string, folder: string) => {
  if (!/^[\w-]+$/.test(folder)) throw new Error(`the temporary folder ${folder} is not one`)
  return `workspaces/${workspaceId}/temporary/${folder}/`
}
