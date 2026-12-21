// Reads the notes straight from a git branch, without checking it out.
// The notes live on "main" and the site lives on "vis", so nothing is duplicated.
// Only committed changes are visible here
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

export const BRANCH = process.env.NOTES_BRANCH || 'main'

const run = promisify(execFile)
const REPO = fileURLToPath(new URL('..', import.meta.url))

async function git(...args) {
  // Buffers and no size limit, because images are read this way too
  const { stdout } = await run('git', args, { cwd: REPO, encoding: 'buffer', maxBuffer: Infinity })
  return stdout
}

// Opens the branch as it is right now. Example:
//   const notes = await openNotes()
//   notes.files                       -> ['README.md', 'projects/prj-01-.../01.png', ...]
//   await notes.text('README.md')     -> '# The Toolkit...'
export async function openNotes() {
  const commit = (await git('rev-parse', '--verify', `${BRANCH}^{commit}`).catch(() => {
    throw new Error(`Git branch "${BRANCH}" not found. Get it with: git fetch origin ${BRANCH}:${BRANCH}`)
  })).toString().trim()
  // -z separates names with \0, so spaces and accents in file names are safe
  const files = (await git('ls-tree', '-r', '--name-only', '-z', '--full-tree', commit)).toString().split('\0').filter(Boolean)
  const read = path => git('show', `${commit}:${path}`)
  return { commit, files, read, text: async path => (await read(path)).toString() }
}
