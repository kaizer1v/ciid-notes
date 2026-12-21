import * as d3 from 'https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm'
import { createPanel } from './panel.js'

const SIZE = 1260          // the drawing is a square, centred on 0,0
const RING = { root: 0, title: 145, leaf: 410 }
const TYPES = ['tutor', 'tools', 'exercises', 'projects']
const NAMES = { root: 'Programme', title: 'Module', tutor: 'Tutor', tools: 'Tool', exercises: 'Exercise', projects: 'Project' }
// Each type has its own shape too, so colour is never the only clue
const SHAPES = {
  root: d3.symbolCircle, title: d3.symbolCircle,
  tutor: d3.symbolTriangle, tools: d3.symbolCircle,
  exercises: d3.symbolSquare, projects: d3.symbolDiamond
}
const AREA = { root: 4200, title: 260 }

const shape = type => d3.symbol(SHAPES[type], AREA[type] ?? 130)()
const ringOf = d => RING[d.type] ?? RING.leaf
const shorten = s => s.length > 30 ? `${s.slice(0, 29).trimEnd()}…` : s
const weekText = d => d.weeks.length ? `Week ${d.weeks.join(', ')}` : ''

// Gives every node a "home" on its ring, so modules stay in week order (clockwise
// from the top) and leaves sit next to their module.
// Example: a module with 8 leaves gets a slice about 8 times wider than one with 1
function setHomes(nodes, neighbours) {
  const titles = nodes.filter(d => d.type === 'title')
  const leavesOf = new Map(titles.map(t => [t, []]))
  for(const leaf of nodes.filter(d => TYPES.includes(d.type))) {
    // A shared leaf goes beside the middle one of its modules
    const parents = titles.filter(t => neighbours.get(leaf.id).has(t.id))
    leavesOf.get(parents[Math.floor(parents.length / 2)]).push(leaf)
  }

  const slots = t => Math.max(leavesOf.get(t).length, 1) + 1.2
  const step = 2 * Math.PI / d3.sum(titles, slots)
  const place = (d, angle) => {
    d.homeX = Math.sin(angle) * ringOf(d)
    d.homeY = -Math.cos(angle) * ringOf(d)
    // Start near the centre, so the network grows outwards
    d.x = d.homeX * 0.15
    d.y = d.homeY * 0.15
  }

  let start = 0
  for(const title of titles) {
    const width = slots(title) * step
    place(title, start + width / 2)
    leavesOf.get(title).forEach((leaf, i) => place(leaf, start + (i + 1.1) * step))
    start += width
  }
}

function drawChart({ nodes, links }) {
  const neighbours = new Map(nodes.map(d => [d.id, new Set([d.id])]))
  for(const { source, target } of links) {
    neighbours.get(source).add(target)
    neighbours.get(target).add(source)
  }
  const byId = new Map(nodes.map(d => [d.id, d]))
  setHomes(nodes, neighbours)
  Object.assign(byId.get('root'), { x: 0, y: 0, fx: 0, fy: 0, homeX: 0, homeY: 0 })

  const svg = d3.select('#chart').append('svg')
    .attr('viewBox', [-SIZE / 2, -SIZE / 2, SIZE, SIZE])
    .attr('role', 'group')
    .attr('aria-label', 'Network of CIID modules with their tutors, tools, exercises and projects')
  const scene = svg.append('g')

  const link = scene.append('g').selectAll('line').data(links).join('line').attr('class', 'link')

  const node = scene.append('g').selectAll('g').data(nodes, d => d.id).join('g')
    .attr('class', d => `node ${d.type}`)
    .attr('tabindex', 0)
    .attr('role', 'button')
    .attr('aria-label', d => `${NAMES[d.type]}: ${d.label}`)
  node.append('circle').attr('r', 13).attr('fill', 'transparent')   // easier to hover
  node.append('path').attr('class', 'mark').attr('d', d => shape(d.type))
  const label = node.append('text').text(d => d.type === 'title' ? d.label : shorten(d.label))

  const simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id).strength(0.04)
      .distance(l => ringOf(l.target) - ringOf(l.source)))
    .force('charge', d3.forceManyBody().strength(-30).distanceMax(150))
    .force('collide', d3.forceCollide(d => d.type === 'root' ? 45 : 11))
    .force('ring', d3.forceRadial(ringOf).strength(0.6))
    .force('homeX', d3.forceX(d => d.homeX).strength(0.25))
    .force('homeY', d3.forceY(d => d.homeY).strength(0.25))
    .on('tick', render)

  function render() {
    link
      .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x).attr('y2', d => d.target.y)
    node.attr('transform', d => `translate(${d.x},${d.y})`)
    // Labels point away from the centre. On the left half they are turned
    // around by 180 degrees, otherwise they would be upside down
    label.filter(d => d.type !== 'root').each(function(d) {
      const angle = Math.atan2(d.y, d.x) * 180 / Math.PI
      const left = Math.abs(angle) > 90
      d3.select(this)
        .attr('transform', `rotate(${left ? angle + 180 : angle})`)
        .attr('x', left ? -13 : 13)
        .attr('text-anchor', left ? 'end' : 'start')
    })
  }

  if(matchMedia('(prefers-reduced-motion: reduce)').matches) {
    simulation.stop().tick(300)
    render()
  }

  // --- Highlight and tooltip ---
  const tooltip = d3.select('#tooltip')
  const hidden = new Set()
  let dragging = false
  let selected = null   // the node shown in the panel, stays highlighted

  function highlight(d) {
    // Hovering a leaf or module lights up its direct connections
    const near = d && neighbours.get(d.id)
    scene.classed('reading', Boolean(d) && d === selected)
    node.classed('dim', n => near && !near.has(n.id))
    link
      .classed('active', l => d && (l.source === d || l.target === d))
      .classed('dim', l => d && l.source !== d && l.target !== d)
  }

  function showTooltip(d, x, y) {
    const modules = [...neighbours.get(d.id)].map(id => byId.get(id)).filter(n => n.type === 'title')
    const detail = d.type === 'root' ? `${modules.length} modules`
      : d.type === 'title' ? weekText(d)
      : `In ${modules.map(n => n.label).join(', ')}`
    tooltip.property('hidden', false).text(d.label)
    tooltip.append('span').text(`${NAMES[d.type]}${detail ? ` · ${detail}` : ''}`)
    const box = tooltip.node().getBoundingClientRect()
    tooltip
      .style('left', `${Math.max(8, Math.min(x + 14, innerWidth - box.width - 8))}px`)
      .style('top', `${Math.max(8, Math.min(y + 14, innerHeight - box.height - 8))}px`)
  }

  function clear() {
    if(dragging) return
    highlight(selected)
    tooltip.property('hidden', true)
  }

  node
    // Not 'pointerenter': that also fires when the chart shifts under a still mouse,
    // which happens when the panel opens
    .on('pointermove', (event, d) => {
      if(dragging) return
      highlight(d)
      showTooltip(d, event.clientX, event.clientY)
    })
    .on('pointerleave', clear)
    .on('focus', function(event, d) {
      if(!this.matches(':focus-visible')) return   // only for keyboard use
      const box = this.querySelector('.mark').getBoundingClientRect()
      highlight(d)
      showTooltip(d, box.right, box.bottom)
    })
    .on('blur', clear)
    .on('click', (event, d) => open(d))
    .on('keydown', (event, d) => {
      if(event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      open(d)
    })

  // --- Panel with the notes of the clicked node ---
  const panel = createPanel({
    onModule: id => open(byId.get(id)),
    onClose: () => {
      const last = selected
      selected = null
      node.classed('selected', false)
      clear()
      node.filter(d => d === last).node()?.focus({ preventScroll: true })
    }
  })

  function open(d) {
    selected = d
    node.classed('selected', n => n === d)
    clear()
    panel.show({ id: d.id, type: d.type, label: d.label, name: NAMES[d.type], icon: shape(d.type) })
  }

  // --- Drag a node, scroll to zoom, drag the background to pan ---
  node.filter(d => d.type !== 'root').call(d3.drag()
    .on('start', (event, d) => {
      d.fx = d.x
      d.fy = d.y
    })
    .on('drag', (event, d) => {
      // Wake the simulation on the first move, so a plain click doesn't shake it
      if(!dragging) simulation.alphaTarget(0.3).restart()
      dragging = true
      tooltip.property('hidden', true)
      d.fx = event.x
      d.fy = event.y
    })
    .on('end', (event, d) => {
      dragging = false
      if(!event.active) simulation.alphaTarget(0)
      d.fx = d.fy = null
      clear()
    }))

  const zoom = d3.zoom().scaleExtent([0.5, 6]).on('zoom', event => scene.attr('transform', event.transform))
  svg.call(zoom)
  d3.select('#reset').on('click', () => svg.call(zoom.transform, d3.zoomIdentity))

  // --- Legend, also used to show or hide a type ---
  const button = d3.select('#legend').selectAll('button').data(TYPES).join('button')
    .attr('type', 'button')
    .attr('class', d => d)
    .attr('aria-pressed', 'true')
    .on('click', function(event, type) {
      if(!hidden.delete(type)) hidden.add(type)
      d3.select(this).attr('aria-pressed', String(!hidden.has(type)))
      node.style('display', d => hidden.has(d.type) ? 'none' : null)
      link.style('display', d => hidden.has(d.target.type) ? 'none' : null)
    })
  button.append('svg').attr('width', 14).attr('height', 14).attr('viewBox', '-8 -8 16 16').attr('aria-hidden', 'true')
    .append('path').attr('class', 'mark').attr('d', shape)
  button.append('span').text(d => `${d[0].toUpperCase()}${d.slice(1)} (${nodes.filter(n => n.type === d).length})`)

  // --- Table with the same data ---
  const table = d3.select('#table')
  table.append('thead').append('tr').selectAll('th').data(['Module', 'Week', ...TYPES]).join('th').text(d => d[0].toUpperCase() + d.slice(1))
  table.append('tbody').selectAll('tr').data(nodes.filter(d => d.type === 'title')).join('tr')
    .selectAll('td').data(d => {
      const near = [...neighbours.get(d.id)].map(id => byId.get(id))
      return [d.label, d.weeks.join(', '), ...TYPES.map(t => near.filter(n => n.type === t).map(n => n.label).join(', '))]
    }).join('td').text(d => d || '–')
}

try {
  const graph = await d3.json('graph.json')
  if(graph.nodes.length > 1) drawChart(graph)
  else d3.select('#chart').append('p').text('No notes with front matter found.')
} catch(error) {
  console.error(error)
  d3.select('#chart').append('p').text('Could not load the notes. Try refreshing the page.')
}
