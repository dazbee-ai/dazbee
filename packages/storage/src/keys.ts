// Where an object several apps store sits in storage.

export const originalKey = (workspaceId: string, sha256: string) => `workspaces/${workspaceId}/originals/${sha256}`

/** Where a workspace's temporary files sit: pictures a job only looks at, deleted once it is done with them. */
export const temporaryFolder = (workspaceId: string) => `workspaces/${workspaceId}/temporary/`
