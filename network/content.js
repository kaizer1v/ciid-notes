// Finds the markdown that belongs to a node of the chart
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadNotes, buildGraph } from './graph.js'

const PARENT = { tools: 'Tools', exercises: 'Exercises' }

// Text below a heading, up to the next heading of the same or a higher level.
// The heading must be written exactly as in the front matter. `parent` is the level 1
// heading to look under, as "Forest Bathing" is both a tool and an exercise.
// Example: getSection(text, 'Camera', 'Tools') -> the text under "## Camera"
export function getSection(text, name, parent) {
  const lines = text.split(/\r?\n/)
  let top = ''
  let inCode = false
  let start = -1
  let level = 0

  for(let i = 0; i < lines.length; i++) {
    if(/^\s*```/.test(lines[i])) inCode = !inCode
    const heading = !inCode && lines[i].match(/^(#{1,6})\s+(.*?)\s*$/)
    if(!heading) continue

    const depth = heading[1].length
    if(start >= 0) {
      if(depth <= level) return lines.slice(start, i).join('\n').trim()
      continue
    }
    if(depth === 1) top = heading[2]
    if(heading[2] === name && (!parent || top === parent)) {
      start = i + 1
      level = depth
    }
  }
  return start >= 0 ? lines.slice(start).join('\n').trim() : null
}

// All write-ups inside projects/<name>/
async function loadProject(folder, name) {
  const base = `projects/${name}/`
  const files = await readdir(join(folder, base)).catch(() => [])
  return Promise.all(files.filter(f => f.endsWith('.md')).sort().map(async file => ({
    base, markdown: await readFile(join(folder, base, file), 'utf8')
  })))
}

// Returns { modules, sections }, or null if the node does not exist.
// `base` is the folder that image paths in the markdown are relative to
async function loadContent(folder, notes, id) {
  const split = id.indexOf(':')
  const type = split < 0 ? id : id.slice(0, split)
  const key = id.slice(split + 1)
  const module = note => ({ id: `title:${note.file}`, label: note.data.title?.[0] ?? note.file, weeks: note.data.week ?? [] })

  if(type === 'root') return { modules: notes.map(module), sections: [] }

  if(type === 'title') {
    const note = notes.find(n => n.file === key)
    if(!note) return null
    return { modules: [], sections: [{ base: '', markdown: note.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '') }] }
  }

  if(!['tutor', 'projects', 'tools', 'exercises'].includes(type)) return null
  const labelIn = note => note.data[type]?.find(l => l.toLowerCase() === key)
  const found = notes.filter(labelIn)
  if(!found.length) return null

  if(type === 'projects') {
    return { modules: found.map(module), sections: await loadProject(folder, labelIn(found[0])) }
  }
  return {
    modules: [],
    sections: found.map(note => ({
      base: '',
      module: module(note),
      markdown: getSection(note.text, type === 'tutor' ? 'Tutor' : labelIn(note), PARENT[type]) ?? ''
    }))
  }
}

// The content of every node in one object: { 'tools:camera': { modules, sections }, ... }
export async function loadAllContent(folder) {
  const notes = await loadNotes(folder)
  const { nodes } = buildGraph(notes)
  const entries = nodes.map(async ({ id }) => [id, await loadContent(folder, notes, id)])
  return Object.fromEntries(await Promise.all(entries))
}

// Used for the public site: drops the "# Feedback" chapters and hides email addresses.
// Example: "# Tools\na@b.com\n# Feedback\nsecret\n# Links" -> "# Tools\n[email removed]\n# Links"
export function removePrivate(markdown) {
  let inCode = false
  let skip = false
  return markdown.split(/\r?\n/).filter(line => {
    if(/^\s*```/.test(line)) inCode = !inCode
    if(!inCode && /^#\s/.test(line)) skip = /^#\s+feedback\b/i.test(line)
    return !skip
  }).join('\n').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)*/g, '[email removed]')
}
