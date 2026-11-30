import './test-env'
import { randomUUID } from 'node:crypto'
import { describeStorage } from './contract'
import { createWebdavStorage } from './webdav'

/**
 * Against a real WebDAV server (`docker compose up -d` starts one on 9200).
 * Skipped when WEBDAV_TEST_URL is not set.
 */
const url = process.env.WEBDAV_TEST_URL

describeStorage(
  'webdav',
  async () => {
    const prefix = `tests/${randomUUID()}`
    const storage = createWebdavStorage({
      url: url!,
      username: process.env.WEBDAV_TEST_USER ?? 'ariane',
      password: process.env.WEBDAV_TEST_PASSWORD ?? 'ariane-secret',
      prefix,
    })
    return {
      storage,
      // The run's own folder goes with everything in it (a prefix cannot be a key).
      cleanup: async () => {
        for (const key of ['p', 'q', 'a', '.tmp']) await storage.remove(key)
      },
    }
  },
  { skip: !url },
)
