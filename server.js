// Tiny server without dependencies. The notes are re-read from the main branch on
// every request, so after committing a change there you only need to refresh the browser
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { BRANCH, openNotes } from './notes.js'
import { loadWeeks, buildGraph } from './graph.js'
import { loadAllContent } from './content.js'

const PORT = Number(process.env.PORT) || 4173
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

const server = createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-store' })
    res.end(body)
  }
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if(path === '/graph.json') {
      return send(200, 'application/json', JSON.stringify(buildGraph(await loadWeeks(await openNotes()))))
    }
    if(path === '/content.json') {
      return send(200, 'application/json', JSON.stringify(await loadAllContent(await openNotes())))
    }
    if(path.startsWith('/notes/')) {
      const file = decodeURIComponent(path.slice('/notes/'.length))
      const image = IMAGES[extname(file).toLowerCase()]
      const notes = await openNotes()
      if(!image || !notes.files.includes(file)) return send(404, 'text/plain', 'Not found')
      return send(200, image, await notes.read(file))
    }
    if(!FILES[path]) return send(404, 'text/plain', 'Not found')
    const [name, type] = FILES[path]
    send(200, type, await readFile(new URL(`./public/${name}`, import.meta.url)))
  } catch(error) {
    if(error.code === 'ENOENT') return send(404, 'text/plain', 'Not found')
    console.error(error)
    send(500, 'text/plain', 'Something went wrong, see the terminal')
  }
})

// If the port is taken, for example by a server in another terminal, try the next one
let port = PORT
server.on('error', error => {
  if(error.code !== 'EADDRINUSE' || port >= PORT + 10) throw error
  console.log(`Port ${port} is already in use, trying ${port + 1}`)
  server.listen(++port, '127.0.0.1')
})
server.on('listening', () => console.log(`CIID network: http://localhost:${port} (notes from the "${BRANCH}" branch)`))
server.listen(port, '127.0.0.1')
