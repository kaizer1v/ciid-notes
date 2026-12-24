import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFrontMatter, buildGraph } from './graph.js'
import { getSection, removePrivate } from './content.js'
import { fixImagePaths } from './images.js'

test('reads single values, inline lists, nested lists and empty values', () => {
  const data = parseFrontMatter(
    '---\ntitle: A\nweek: [5, 6]\ntutor:\ntools:\n  - One\n    - Two\nexercises: []\nideas:\n  - \n---\n# A'
  )
  assert.deepEqual(data, {
    title: ['A'], week: ['5', '6'], tutor: [], tools: ['One', 'Two'], exercises: [], ideas: []
  })
})

test('returns null without front matter', () => {
  assert.equal(parseFrontMatter('# Just notes\n\n---\n'), null)
})

test('shares one node between weeks with the same item', () => {
  const { nodes, links } = buildGraph([
    { file: 'a.md', data: { title: ['A'], projects: ['P'] } },
    { file: 'b.md', data: { title: ['B'], projects: ['p'], tools: ['P'] } }
  ])
  assert.equal(nodes.filter(n => n.type === 'projects').length, 1)
  assert.equal(nodes.length, 5)
  assert.equal(links.length, 5)
})

test('gets a section up to the next heading of the same or a higher level', () => {
  const text = '# Tools\n## A\none\n### A1\ntwo\n```\n# not a heading\n```\n## B\nthree\n# Exercises\n## A\nfour'
  assert.equal(getSection(text, 'A', 'Tools'), 'one\n### A1\ntwo\n```\n# not a heading\n```')
  assert.equal(getSection(text, 'A1', 'Tools'), 'two\n```\n# not a heading\n```')
  assert.equal(getSection(text, 'A', 'Exercises'), 'four')
  assert.equal(getSection(text, 'B', 'Exercises'), null)
})

test('removes feedback chapters and emails for the public site', () => {
  const text = '# Tools\nmail a.b@c.com now\n# Feedback / Thoughts\nsecret\n## For X\nsecret\n# References\nend'
  assert.equal(removePrivate(text), '# Tools\nmail [email removed] now\n# References\nend')
})

test('finds the real file behind a near miss image path and rewrites the link', () => {
  const files = ['projects/p/01.png', 'notes-assets/w03-d2-image.png', 'a/same.png', 'b/same.png']
  const fix = (markdown, base) => fixImagePaths(markdown, base, files)
  assert.equal(fix('![a](./01.png)', 'projects/p/').markdown, '![a](./01.png)')
  assert.equal(fix('![a](1.PNG "title")', 'projects/p/').markdown, '![a](01.png "title")')
  assert.equal(fix('![b](notes-assets/w3-d2-image.png)', '').markdown, '![b](notes-assets/w03-d2-image.png)')
  assert.deepEqual(fix('![c](same.png) ![d](http://x.com/e.png)', '').missing, ['same.png'])
  assert.deepEqual(fix('![c](same.png)', 'b/').found, ['b/same.png'])
})
