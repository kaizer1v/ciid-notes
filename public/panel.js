// The panel on the right that shows the notes of the clicked node
import { Marked } from 'https://cdn.jsdelivr.net/npm/marked@15.0.7/+esm'
import DOMPurify from 'https://cdn.jsdelivr.net/npm/dompurify@3.2.4/+esm'

const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const marked = new Marked({
  breaks: true,   // a single new line in the notes stays a new line
  renderer: {
    // Notes like "<video-eq: show kiln>" are text, not HTML, so keep them visible
    html: token => escape(token.text)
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
  div.append(DOMPurify.sanitize(marked.parse(markdown), { RETURN_DOM_FRAGMENT: true }))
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

export function createPanel({ onModule, onClose }) {
  const panel = document.querySelector('#panel')
  const typeLine = document.querySelector('#panel-type')
  const title = document.querySelector('#panel-title')
  const body = document.querySelector('#panel-body')
  let current = null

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

  return { show }
}
