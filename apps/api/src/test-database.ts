// Vitest's global setup: brings the test database up to the latest migration and ensures the test storage
// bucket exists once, so test files running side by side never race on migrations or bucket creation.
import { migrateDatabase, openDatabase } from '@dazbee/db'
import { openStorage, storageSettings } from '@dazbee/storage'

export const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://dazbee:dazbee-local@127.0.0.1:55432/dazbee'

export async function setup() {
  const { db, close } = openDatabase(DATABASE_URL, { max: 2 })
  const storage = openStorage(
    storageSettings({
      STORAGE_ENDPOINT: 'http://127.0.0.1:59000',
      STORAGE_BUCKET: 'dazbee-test',
      STORAGE_ACCESS_KEY_ID: 'dazbee',
      STORAGE_SECRET_ACCESS_KEY: 'dazbee-local-secret',
      STORAGE_REGION: 'us-east-1',
      ...process.env,
    }),
  )
  try {
    await Promise.all([migrateDatabase(db), storage.ensureBucket()])
  } finally {
    await close()
  }
}
