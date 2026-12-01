// The layer split app's warm-up after a deploy that changed it, run in the live worker's container by the Deploy
// workflow's job `layering`, with the worker's database and Modal token: plain splits until a container starts from
// a GPU memory snapshot (packages/ai/src/warm-up.ts). Prints each call's seconds and cost, and their total; the
// admin page's costs show them as the feature Deploy warm-up.
//   node apps/worker/src/scripts/warm-up-split.ts <label, such as deploy-<commit>>
import { modalSeller, warmUpLayerSplit } from '@dazbee/ai'
import { openDatabase } from '@dazbee/db'

/** Millionths of a rupee as rupees, to the paisa. */
const rupees = (millionths: bigint) => Number(millionths / 10_000n) / 100

const [label] = process.argv.slice(2)
if (!label) throw new Error('Give the warm-up a label, such as deploy-<commit>')
const { DATABASE_URL, MODAL_TOKEN_ID, MODAL_TOKEN_SECRET } = process.env
if (!DATABASE_URL) throw new Error('DATABASE_URL is not set')
if (!MODAL_TOKEN_ID || !MODAL_TOKEN_SECRET) throw new Error('MODAL_TOKEN_ID and MODAL_TOKEN_SECRET are not set')

const { db, close } = openDatabase(DATABASE_URL)
try {
  const calls = await warmUpLayerSplit(db, modalSeller(MODAL_TOKEN_ID, MODAL_TOKEN_SECRET), label)
  for (const [n, call] of calls.entries()) {
    console.log(JSON.stringify({ call: n + 1, ...call.timing, rupees: rupees(call.realCost) }))
  }
  const total = calls.reduce((sum, call) => sum + call.realCost, 0n)
  console.log(JSON.stringify({ msg: 'layer split warmed up', label, calls: calls.length, rupees: rupees(total) }))
} finally {
  await close()
}
