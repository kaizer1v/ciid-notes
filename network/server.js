// Tiny server without dependencies. The notes are re-read on every request,
// so after editing front matter you only need to refresh the browser
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadNotes, buildGraph } from './graph.js'
import { loadAllContent } from './content.js'

const PORT = process.env.PORT || 4173
const NOTES = fileURLToPath(new URL('..', import.meta.url))
const FILES = {
  '/': ['index.html', 'text/html'],
  '/chart.js': ['chart.js', 'text/javascript'],
  '/panel.js': ['panel.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css']
}
// Only images are served from the notes folder
const IMAGES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
}

createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-store' })
    res.end(body)
  }
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if(path === '/graph.json') {
      return send(200, 'application/json', JSON.stringify(buildGraph(await loadNotes(NOTES))))
    }
    if(path === '/content.json') {
      return send(200, 'application/json', JSON.stringify(await loadAllContent(NOTES)))
    }
    if(path.startsWith('/notes/')) {
      const file = resolve(NOTES, decodeURIComponent(path.slice('/notes/'.length)))
      const image = IMAGES[extname(file).toLowerCase()]
      // "../" in the address must not reach files outside the notes
      if(!image || !file.startsWith(resolve(NOTES) + sep)) return send(404, 'text/plain', 'Not found')
      return send(200, image, await readFile(file))
    }
    if(!FILES[path]) return send(404, 'text/plain', 'Not found')
    const [name, type] = FILES[path]
    send(200, type, await readFile(new URL(`./public/${name}`, import.meta.url)))
  } catch(error) {
    if(error.code === 'ENOENT') return send(404, 'text/plain', 'Not found')
    console.error(error)
    send(500, 'text/plain', 'Something went wrong, see the terminal')
  }
}).listen(PORT, '127.0.0.1', () => console.log(`CIID network: http://localhost:${PORT}`))
