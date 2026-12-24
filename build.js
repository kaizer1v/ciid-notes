// Builds the static site into docs/, the folder GitHub Pages can host.
// Run "npm run build" after committing notes on main, then commit and push docs/ on vis
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BRANCH, openNotes } from './notes.js'
import { loadWeeks, buildGraph } from './graph.js'
import { loadAllContent, removePrivate } from './content.js'
import { fixImagePaths } from './images.js'

// Set to true to also publish the "# Feedback" chapters and email addresses
const INCLUDE_PRIVATE = false
const MAX_IMAGE_SIZE = 1400   // longest side in pixels

const run = promisify(execFile)
const PUBLIC = fileURLToPath(new URL('./public', import.meta.url))
const OUT = fileURLToPath(new URL('./docs', import.meta.url))

// docs/ is emptied on every build, so first make sure it is ours
async function prepareFolder() {
  const files = await readdir(OUT).catch(() => [])
  if(files.length && !files.includes('graph.json')) {
    throw new Error('docs/ has files that were not made by this script. Move them first')
  }
  await rm(OUT, { recursive: true, force: true })
  await cp(PUBLIC, OUT, { recursive: true, filter: file => !file.endsWith('.DS_Store') })
}

async function copyImage(path) {
  const to = resolve(OUT, 'notes', path)
  await mkdir(dirname(to), { recursive: true })
  await writeFile(to, await notes.read(path))
  // sips comes with macOS. Elsewhere the original size is kept
  try {
    const { stdout } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', to])
    const longest = Math.max(...stdout.match(/\d+$/gm).map(Number))
    if(longest > MAX_IMAGE_SIZE) await run('sips', ['-Z', MAX_IMAGE_SIZE, to])
  } catch {
    console.warn(`Not resized: ${path}`)
  }
}

const notes = await openNotes()
const graph = buildGraph(await loadWeeks(notes))
const content = await loadAllContent(notes)
const sections = Object.values(content).flatMap(c => c.sections)
if(!INCLUDE_PRIVATE) {
  for(const section of sections) section.markdown = removePrivate(section.markdown)
}

// Point every image at a file that exists, so the site and the copied files agree.
// The notes on main are not changed: fix the paths listed below there too
const images = new Set()
const fixed = new Map()
const missing = new Set()
for(const section of sections) {
  const result = fixImagePaths(section.markdown, section.base, notes.files)
  section.markdown = result.markdown
  result.found.forEach(path => images.add(path))
  result.fixed.forEach(([from, to]) => fixed.set(from, to))
  result.missing.forEach(path => missing.add(path))
}
for(const [from, to] of fixed) console.warn(`Image path fixed: ${from} -> ${to}`)
for(const path of missing) console.warn(`Image not found, skipped: ${path}`)

await prepareFolder()
await writeFile(resolve(OUT, 'graph.json'), JSON.stringify(graph))
await writeFile(resolve(OUT, 'content.json'), JSON.stringify(content))
await writeFile(resolve(OUT, '.nojekyll'), '')   // tells GitHub to serve the files as they are
for(const path of images) await copyImage(path)

console.log(`Built ${graph.nodes.length} nodes from "${BRANCH}" (${notes.commit.slice(0, 7)}) into ${OUT}`)
