// Operator-only: process only opaque filenames already committed by authenticated account erasure.
import { DatabaseSync } from 'node:sqlite'
import { unlinkSync, existsSync, realpathSync } from 'node:fs'
import { resolve, dirname, join, relative, isAbsolute, sep } from 'node:path'
const source = process.env.NEXORA_DB_PATH
if (!source || !isAbsolute(source) || !existsSync(source))
  throw new Error(
    'Set the absolute existing NEXORA_DB_PATH. This command cannot initialize a new database.',
  )
const db = new DatabaseSync(source)
try {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='pending_media_deletions'",
      )
      .get()
  )
    console.log('No deletion queue.')
  else {
    const rows = db
      .prepare('SELECT object_name FROM pending_media_deletions LIMIT 250')
      .all()
    if (rows.length) {
      const root = realpathSync(
          process.env.NEXORA_MEDIA_PATH || join(dirname(source), 'media'),
        ),
        rel = relative(resolve('public'), root)
      if (
        !rel ||
        (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
      )
        throw new Error('Refusing public media location.')
      for (const row of rows) {
        const name = row.object_name
        if (
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:png|jpg)$/i.test(
            name,
          )
        )
          throw new Error(
            'Invalid object in deletion queue; manual review required.',
          )
        try {
          unlinkSync(join(root, name))
        } catch (e) {
          if (e.code !== 'ENOENT')
            throw new Error('Private object cleanup failed; queued for retry.')
        }
        db.prepare(
          'DELETE FROM pending_media_deletions WHERE object_name=?',
        ).run(name)
      }
    }
    const pending = db
      .prepare('SELECT COUNT(*) AS n FROM pending_media_deletions')
      .get().n
    console.log(`Private media cleanup: ${pending} remaining.`)
    if (pending) process.exitCode = 2
  }
} finally {
  db.close()
}
