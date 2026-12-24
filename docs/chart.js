import * as d3 from 'https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm'
import { createPanel } from './panel.js'

// Every type has its own ring, from the centre out: modules, people, tools, then
// exercises and projects. Labels point outwards, so the gap between two rings
// is as long as the longest label on the inner one (MAX_CHARS, 9px a letter)
const RING = { root: 0, title: 100, tutor: 270, tools: 460, exercises: 650, projects: 650 }
const MAX_CHARS = { title: 17, tutor: 17, tools: 17, exercises: 24, projects: 24 }
const BAND_GAP = 22        // a dotted circle this far inside a ring starts its band
const BANDS = [
  { radius: RING.tutor - BAND_GAP, label: 'People' },
  { radius: RING.tools - BAND_GAP, label: 'Tools' },
  { radius: RING.exercises - BAND_GAP, label: 'Exercises & projects' }
]
const ZONE = 895           // radius of the week zones, just past the longest outer label
const SIZE = 2 * (ZONE + 50)   // the drawing is a square, centred on 0,0, with room for the week names
const MIN_SLOTS = 3.3      // width of a zone without leaves, enough for its title
const EDGE = 8             // space between a node and the edge of its zone
const TYPES = ['tutor', 'tools', 'exercises', 'projects']
// Words shown to readers. The keys stay as in the front matter, so "tutor:" in a
// note still works and is shown as "Person" in the panel and "People" on the button
const NAMES = { root: 'Programme', title: 'Module', tutor: 'Person', tools: 'Tool', exercises: 'Exercise', projects: 'Project' }
const PLURALS = { tutor: 'People', tools: 'Tools', exercises: 'Exercises', projects: 'Projects' }
// Each type has its own shape too, so colour is never the only clue
const SHAPES = {
  root: d3.symbolCircle, title: d3.symbolCircle,
  tutor: d3.symbolTriangle, tools: d3.symbolCircle,
  exercises: d3.symbolSquare, projects: d3.symbolDiamond
}
const AREA = { root: 4200, title: 260 }

const shape = type => d3.symbol(SHAPES[type], AREA[type] ?? 130)()
const ringOf = d => RING[d.type]
// Cuts a label to fit the gap before the next ring. The full name is in the tooltip
// Example: shorten({ type: 'tools', label: 'Interaction design process framework' }) -> 'Interaction desi…'
function shorten({ type, label }) {
  const max = MAX_CHARS[type]
  return max && label.length > max ? `${label.slice(0, max - 1).trimEnd()}…` : label
}
// ['5', '6'] -> "Weeks 5–6"
const weekText = ({ weeks }) => weeks.length > 1 ? `Weeks ${weeks[0]}–${weeks.at(-1)}` : weeks.length ? `Week ${weeks[0]}` : ''

// The filter is kept in the address, so a filtered view can be shared or bookmarked:
//   ?show=tools,projects  -> only tools and projects
//   ?show=                -> none of the types
//   no "show" at all      -> everything
function readHidden() {
  const show = new URLSearchParams(location.search).get('show')
  if(show === null) return new Set()
  const visible = show.toLowerCase().split(',').map(s => s.trim())
  return new Set(TYPES.filter(type => !visible.includes(type)))
}

function writeHidden(hidden) {
  const url = new URL(location.href)
  if(hidden.size) url.searchParams.set('show', TYPES.filter(type => !hidden.has(type)).join(','))
  else url.searchParams.delete('show')
  // Commas are allowed in an address, keep them readable instead of "%2C"
  url.search = url.search.replaceAll('%2C', ',')
  // Replace instead of push, so the back button leaves the page and not every filter step
  history.replaceState(history.state, '', url)
}

// Divides the circle into one zone per module, clockwise from the top in week order.
// Every node gets a `zone` and an `angle` to aim for inside it. Angles are in radians,
// 0 is 12 o'clock. The more leaves a module has, the wider its zone.
function makeZones(nodes, neighbours) {
  const titles = nodes.filter(d => d.type === 'title')
  const zones = titles.map(title => ({ id: title.id, title, weeks: title.weeks, leaves: [] }))
  for(const leaf of nodes.filter(d => TYPES.includes(d.type))) {
    // A leaf shared by several modules goes into the zone of the middle one
    const parents = zones.filter(z => neighbours.get(leaf.id).has(z.id))
    parents[Math.floor(parents.length / 2)].leaves.push(leaf)
  }

  // Leaves on different rings do not take each other's place, so a zone is as
  // wide as its busiest ring. Example: 12 tools and 5 exercises -> 12 slots, plus a margin
  const busiest = z => Math.max(0, ...d3.rollup(z.leaves, v => v.length, ringOf).values())
  const slots = z => Math.max(busiest(z) + 1.2, MIN_SLOTS)
  const step = 2 * Math.PI / d3.sum(zones, slots)
  let start = 0
  for(const zone of zones) {
    zone.start = start
    zone.end = start += slots(zone) * step
    const middle = (zone.start + zone.end) / 2
    const place = (d, angle) => {
      // Start near the centre, so the network grows outwards
      const r = ringOf(d) * 0.15
      Object.assign(d, { zone, angle, x: Math.sin(angle) * r, y: -Math.cos(angle) * r })
    }
    place(zone.title, middle)
    // Each ring of the zone is centred on its own, one slot (step) apart
    for(const ring of d3.groups(zone.leaves, ringOf).map(([, leaves]) => leaves)) {
      ring.forEach((leaf, i) => place(leaf, middle + (i - (ring.length - 1) / 2) * step))
    }
  }
  return zones
}

// Shortest way from angle b to angle a, so 350 and 10 degrees are 20 apart, not 340
const angleBetween = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

// Custom d3 force that groups the nodes by week. It pushes nodes along the circle:
// 1. gently towards their own angle, fading out as the chart settles (alpha)
// 2. firmly back inside when they are about to cross the edge of their zone
function forceZone(strength) {
  let nodes = []
  function force(alpha) {
    for(const d of nodes) {
      if(!d.zone) continue   // the root belongs to every zone
      const x = d.x + d.vx
      const y = d.y + d.vy
      const r = Math.hypot(x, y) || 1
      const angle = Math.atan2(x, -y)
      let turn = angleBetween(d.angle, angle) * strength * alpha

      const middle = (d.zone.start + d.zone.end) / 2
      const room = Math.max((d.zone.end - d.zone.start) / 2 - EDGE / r, 0)
      const offset = angleBetween(angle, middle)
      if(Math.abs(offset) > room) turn -= offset - Math.sign(offset) * room

      // An angle becomes a distance along the circle by multiplying with the radius
      d.vx += Math.cos(angle) * turn * r
      d.vy += Math.sin(angle) * turn * r
    }
  }
  force.initialize = all => nodes = all
  return force
}

function drawChart({ nodes, links }) {
  const neighbours = new Map(nodes.map(d => [d.id, new Set([d.id])]))
  for(const { source, target } of links) {
    neighbours.get(source).add(target)
    neighbours.get(target).add(source)
  }
  const byId = new Map(nodes.map(d => [d.id, d]))
  const zones = makeZones(nodes, neighbours)
  Object.assign(byId.get('root'), { x: 0, y: 0, fx: 0, fy: 0 })

  const svg = d3.select('#chart').append('svg')
    .attr('viewBox', [-SIZE / 2, -SIZE / 2, SIZE, SIZE])
    .attr('role', 'group')
    .attr('aria-label', 'Network of CIID modules with their people, tools, exercises and projects')
  const scene = svg.append('g')

  // --- Zones, every second one is grey ---
  const isGrey = zone => zones.indexOf(zone) % 2 === 1
  const zoneGroup = scene.append('g').attr('class', 'zones').selectAll('g').data(zones, d => d.id).join('g')
  zoneGroup.append('path')
    .attr('class', d => isGrey(d) ? 'zone grey' : 'zone')
    .attr('d', d3.arc().innerRadius(0).outerRadius(ZONE).startAngle(d => d.start).endAngle(d => d.end))
  zoneGroup.append('text')
    .attr('transform', d => {
      const degrees = (d.start + d.end) / 2 * 180 / Math.PI
      const below = degrees > 90 && degrees < 270   // turned around to stay readable
      return `rotate(${degrees}) translate(0,${-ZONE - 14}) rotate(${below ? 180 : 0})`
    })
    .text(weekText)
  // Marks where the year starts
  scene.append('line').attr('class', 'start').attr('y1', -ZONE - 26).attr('y2', 0)

  // --- Dotted circles between the rings, named at the top, left of the start line
  // where the last weeks have few nodes ---
  const band = scene.append('g').attr('class', 'bands').selectAll('g').data(BANDS).join('g')
  band.append('circle').attr('r', d => d.radius)
  band.append('text').attr('x', -8).attr('y', d => -d.radius - 10).text(d => d.label)

  const link = scene.append('g').selectAll('line').data(links).join('line').attr('class', 'link')

  const node = scene.append('g').selectAll('g').data(nodes, d => d.id).join('g')
    .attr('class', d => `node ${d.type}${d.zone && isGrey(d.zone) ? ' on-grey' : ''}`)
    .attr('tabindex', 0)
    .attr('role', 'button')
    .attr('aria-label', d => `${NAMES[d.type]}: ${d.label}`)
  node.append('circle').attr('r', 13).attr('fill', 'transparent')   // easier to hover
  node.append('path').attr('class', 'mark').attr('d', d => shape(d.type))
  const label = node.append('text').text(shorten)

  const simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id).strength(0.04)
      .distance(l => ringOf(l.target) - ringOf(l.source)))
    .force('charge', d3.forceManyBody().strength(-30).distanceMax(150))
    .force('collide', d3.forceCollide(d => d.type === 'root' ? 45 : 9.5))
    .force('ring', d3.forceRadial(ringOf).strength(0.6))
    .force('zone', forceZone(0.4))   // last, so it can correct the other forces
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
  const hidden = readHidden()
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
  // Reading order for the previous and next buttons: the centre, then clockwise
  // around the circle, each module followed by the items in its zone.
  // Example: CIID, Team Building, Momo Miyazaki, Ice breakers, ..., Intro Labs, ...
  const order = [byId.get('root'), ...zones.flatMap(zone => [zone.title, ...zone.leaves])]

  // The nearest node before (-1) or after (1) `d` whose type is not hidden
  function stepFrom(d, direction) {
    for(let i = order.indexOf(d) + direction; i >= 0 && i < order.length; i += direction) {
      if(!hidden.has(order[i].type)) return order[i]
    }
    return null
  }
  const steps = d => ({ previous: stepFrom(d, -1)?.label, next: stepFrom(d, 1)?.label })

  const panel = createPanel({
    onModule: id => open(byId.get(id)),
    onStep: direction => {
      const d = selected && stepFrom(selected, direction)
      if(d) open(d)
    },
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
    panel.show({ id: d.id, type: d.type, label: d.label, name: NAMES[d.type], icon: shape(d.type), ...steps(d) })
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
    .on('click', (event, type) => {
      if(!hidden.delete(type)) hidden.add(type)
      writeHidden(hidden)
      applyFilter()
    })

  function applyFilter() {
    button.attr('aria-pressed', type => String(!hidden.has(type)))
    node.style('display', d => hidden.has(d.type) ? 'none' : null)
    link.style('display', d => hidden.has(d.target.type) ? 'none' : null)
    if(selected) panel.setSteps(steps(selected))   // hidden types are skipped
  }
  applyFilter()   // the address may already contain a filter

  button.append('svg').attr('width', 14).attr('height', 14).attr('viewBox', '-8 -8 16 16').attr('aria-hidden', 'true')
    .append('path').attr('class', 'mark').attr('d', shape)
  button.append('span').text(d => `${PLURALS[d]} (${nodes.filter(n => n.type === d).length})`)

  // --- Table with the same data ---
  const table = d3.select('#table')
  table.append('thead').append('tr').selectAll('th').data(['Module', 'Week', ...TYPES.map(t => PLURALS[t])]).join('th').text(d => d)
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
