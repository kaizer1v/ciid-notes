// The panel on the right that shows the notes of the clicked node
import { Marked } from 'https://cdn.jsdelivr.net/npm/marked@15.0.7/+esm'
import DOMPurify from 'https://cdn.jsdelivr.net/npm/dompurify@3.2.4/+esm'

const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Video players that may be embedded in the notes with an <iframe>
const VIDEO_HOSTS = ['player.vimeo.com', 'www.youtube.com', 'www.youtube-nocookie.com']

function isVideo(src) {
  try {
    const url = new URL(src)
    return url.protocol === 'https:' && VIDEO_HOSTS.includes(url.hostname)
  } catch {
    return false
  }
}

// True for a whole embed on its own, with a player from VIDEO_HOSTS. Example:
//   '<iframe src="https://player.vimeo.com/video/1" allowfullscreen></iframe>' -> true
//   '<iframe src="https://example.com/page"></iframe>'                          -> false
function isVideoEmbed(html) {
  const match = html.trim().match(/^<iframe\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/iframe>$/i)
  return !!match && isVideo(match[1])
}

const marked = new Marked({
  breaks: true,   // a single new line in the notes stays a new line
  renderer: {
    // Notes like "<video-eq: show kiln>" are text, not HTML, so keep them visible.
    // Only video embeds are kept as HTML
    html: token => isVideoEmbed(token.text) ? token.text : escape(token.text)
  },
  tokenizer: {
    // A line of dashes under text is a divider in these notes, not a heading
    lheading: () => undefined
  }
})

function el(tag, className, text) {
  const node = document.createElement(tag)
  if(className) node.className = className
  if(text) node.textContent = text
  return node
}

function renderMarkdown(markdown, base) {
  const div = el('div', 'markdown')
  div.append(DOMPurify.sanitize(marked.parse(markdown), {
    RETURN_DOM_FRAGMENT: true,
    ADD_TAGS: ['iframe'],
    ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'referrerpolicy']
  }))
  for(const frame of div.querySelectorAll('iframe')) {
    // A second check after DOMPurify, so only video players are ever loaded
    if(!isVideo(frame.getAttribute('src') ?? '')) {
      frame.remove()
      continue
    }
    frame.loading = 'lazy'
    frame.removeAttribute('frameborder')   // old attribute, the border is set in style.css
  }
  for(const img of div.querySelectorAll('img')) {
    img.loading = 'lazy'
    const src = img.getAttribute('src') ?? ''
    // "01.png" in a project becomes "notes/projects/prj-.../01.png"
    if(!/^https?:/.test(src)) img.src = `notes/${base}${src}`
    img.addEventListener('error', () => img.replaceWith(el('p', 'empty', `Image not found: ${src}`)))
  }
  for(const link of div.querySelectorAll('a')) {
    link.target = '_blank'
    link.rel = 'noopener'
  }
  return div
}

// All notes are in one file. It is loaded on the first click and then kept
let content = null
function loadContent() {
  content ??= fetch('content.json').then(response => {
    if(!response.ok) throw new Error(`Status ${response.status}`)
    return response.json()
  }).catch(error => {
    content = null   // so the next click tries again
    throw error
  })
  return content
}

// Lets the reader change the width of the panel by dragging its left edge.
// The width is kept in localStorage, so it is the same on the next visit.
// Example: with the panel's right side at x = 1400, dragging the edge to x = 600
// makes the panel 800px wide, as long as the chart keeps at least MIN_CHART px
const MIN_PANEL = 320
const MIN_CHART = 240
const STEP = 40   // pixels per arrow key press
const STORAGE_KEY = 'panel-width'

function makeResizable(panel, handle) {
  const maxWidth = () => panel.parentElement.clientWidth - MIN_CHART
  const clamp = width => Math.round(Math.max(MIN_PANEL, Math.min(width, maxWidth())))

  let wanted = Number(localStorage.getItem(STORAGE_KEY)) || null   // the width the reader chose

  // Shows `width`, made to fit the window. With save, it also becomes the chosen width
  function setWidth(width, save = true) {
    if(save) {
      wanted = width
      if(width === null) localStorage.removeItem(STORAGE_KEY)
    }
    if(width === null) {
      panel.style.removeProperty('--panel-width')   // back to the width in style.css
      handle.removeAttribute('aria-valuenow')
      return
    }
    const value = clamp(width)
    panel.style.setProperty('--panel-width', `${value}px`)
    handle.setAttribute('aria-valuenow', value)
    if(save) localStorage.setItem(STORAGE_KEY, value)
  }

  setWidth(wanted, false)
  handle.setAttribute('aria-valuemin', MIN_PANEL)

  handle.addEventListener('pointerdown', event => {
    if(event.button !== 0) return
    event.preventDefault()
    // Capture keeps the moves coming even over the video iframes
    handle.setPointerCapture(event.pointerId)
    document.body.classList.add('resizing')
    const right = panel.getBoundingClientRect().right
    const move = event => setWidth(right - event.clientX, false)
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      document.body.classList.remove('resizing')
      setWidth(panel.getBoundingClientRect().width)   // save once, at the end
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', stop, { once: true })
  })

  handle.addEventListener('dblclick', () => setWidth(null))

  handle.addEventListener('keydown', event => {
    const width = panel.getBoundingClientRect().width
    const change = { ArrowLeft: STEP, ArrowRight: -STEP }[event.key]
    if(change) setWidth(width + change)
    else if(event.key === 'Home') setWidth(maxWidth())
    else if(event.key === 'End') setWidth(MIN_PANEL)
    else return
    event.preventDefault()
  })

  // Fit the chosen width again when the window changes size. Not saved, so
  // the panel grows back when the window does
  addEventListener('resize', () => setWidth(wanted, false))
}

// onStep(-1) or onStep(1) asks the chart for the previous or next node
export function createPanel({ onModule, onClose, onStep }) {
  const panel = document.querySelector('#panel')
  const typeLine = document.querySelector('#panel-type')
  const title = document.querySelector('#panel-title')
  const body = document.querySelector('#panel-body')
  const previous = document.querySelector('#panel-previous')
  const next = document.querySelector('#panel-next')
  let current = null

  makeResizable(panel, document.querySelector('#panel-resize'))
  previous.addEventListener('click', () => onStep(-1))
  next.addEventListener('click', () => onStep(1))

  // Names the neighbours on the buttons, or turns a button off at either end.
  // Example: setSteps({ previous: 'Camera', next: null }) -> "‹" reads "Previous: Camera", "›" is off
  function setSteps(steps) {
    for(const [button, word, label] of [[previous, 'Previous', steps.previous], [next, 'Next', steps.next]]) {
      button.disabled = !label
      button.title = label ? `${word}: ${label}` : `No ${word.toLowerCase()} item`
      button.setAttribute('aria-label', button.title)
    }
  }
  document.querySelector('#panel-close').addEventListener('click', () => panel.close())
  document.addEventListener('keydown', event => {
    if(event.key === 'Escape' && panel.open) panel.close()
  })
  panel.addEventListener('close', () => {
    current = null
    onClose()
  })

  function moduleButton({ id, label, weeks }) {
    const button = el('button', 'module', `${label} · Week ${weeks.join(', ')}`)
    button.type = 'button'
    button.addEventListener('click', () => onModule(id))
    return button
  }

  function render({ modules, sections }) {
    const parts = []
    if(modules.length) {
      const list = el('div', 'modules')
      list.append(...modules.map(moduleButton))
      parts.push(list)
    }
    for(const { module, markdown, base } of sections) {
      const section = el('section')
      if(module) section.append(moduleButton(module))
      section.append(markdown ? renderMarkdown(markdown, base) : el('p', 'empty', 'Nothing written in this section yet.'))
      parts.push(section)
    }
    if(!sections.length && current.type === 'projects') {
      parts.push(el('p', 'empty', 'No write-up in this project folder yet.'))
    }
    body.replaceChildren(...parts)
  }

  async function show(item) {
    current = item
    panel.className = item.type   // sets the colour, see --c in style.css
    typeLine.innerHTML = `<svg width="14" height="14" viewBox="-10 -10 20 20" aria-hidden="true"><path class="mark"></path></svg>`
    // The root and module marks are bigger than the others, so use a plain circle
    typeLine.querySelector('path').setAttribute('d', ['root', 'title'].includes(item.type) ? 'M-7,0a7,7 0 1,0 14,0a7,7 0 1,0 -14,0' : item.icon)
    typeLine.append(item.name)
    title.textContent = item.label
    setSteps(item)
    body.replaceChildren(el('p', 'empty', 'Loading…'))
    body.scrollTop = 0
    // show() and not showModal(), so the chart stays clickable
    if(!panel.open) panel.show()

    try {
      const content = await loadContent()
      if(current === item) render(content[item.id])   // ignore if another node was clicked meanwhile
    } catch(error) {
      console.error(error)
      if(current === item) body.replaceChildren(el('p', 'empty', 'Could not load these notes. Try refreshing the page.'))
    }
  }

  return { show, setSteps }
}
