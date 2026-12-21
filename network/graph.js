// Turns the front matter of the week notes into { nodes, links } for the chart
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const TYPES = ['tutor', 'tools', 'exercises', 'projects']

const unquote = s => s.trim().replace(/^(["'])(.*)\1$/, '$2')

// Reads the small subset of YAML used in the notes. Every value becomes a list:
//   tutor: Erik Dahl        -> { tutor: ['Erik Dahl'] }
//   week: [5, 6]            -> { week: ['5', '6'] }
//   tools:
//     - Synthesis           -> { tools: ['Synthesis', 'Tracking the Trail'] }
//       - Tracking the Trail     (nested items are flattened)
export function parseFrontMatter(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if(!block) return null

  const data = {}
  let key = null
  for(const line of block[1].split(/\r?\n/)) {
    const pair = line.match(/^(\w+):\s*(.*)$/)
    const item = line.match(/^\s*-\s*(.*)$/)
    if(pair) {
      key = pair[1]
      const value = pair[2].trim()
      const list = value.match(/^\[(.*)\]$/)
      data[key] = (list ? list[1].split(',') : [value]).map(unquote).filter(Boolean)
    } else if(item && key) {
      // "Synthesis:" is a parent of a nested list, so drop the colon
      const value = unquote(item[1].replace(/:\s*$/, ''))
      if(value) data[key].push(value)
    }
  }
  return data
}

// Items with the same type and name share one node. Example: weeks 7, 8 and 9-10
// all list the same project, so it is drawn once with three links
export function buildGraph(notes) {
  const nodes = new Map([['root', { id: 'root', type: 'root', label: 'CIID' }]])
  const links = []

  for(const { file, data } of notes) {
    const titleId = `title:${file}`
    nodes.set(titleId, {
      id: titleId, type: 'title', label: data.title?.[0] ?? file, weeks: data.week ?? []
    })
    links.push({ source: 'root', target: titleId })

    for(const type of TYPES) {
      const added = new Set()
      for(const label of data[type] ?? []) {
        const id = `${type}:${label.toLowerCase()}`
        if(added.has(id)) continue
        added.add(id)
        if(!nodes.has(id)) nodes.set(id, { id, type, label })
        links.push({ source: titleId, target: id })
      }
    }
  }
  return { nodes: [...nodes.values()], links }
}

// Markdown files without front matter (README.md, people.md...) are skipped
export async function loadNotes(folder) {
  const files = (await readdir(folder)).filter(f => f.endsWith('.md')).sort()
  const notes = await Promise.all(files.map(async file => {
    const text = await readFile(join(folder, file), 'utf8')
    return { file, text, data: parseFrontMatter(text) }
  }))
  return notes.filter(n => n.data)
}
