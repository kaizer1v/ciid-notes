// Finds the real file behind each image in the markdown, even when the path in
// the notes is slightly off, and rewrites the markdown to point at that file
import { posix } from 'node:path'

const IMAGE = /(!\[[^\]]*\]\()([^)\s]+)/g

// A file name with case and leading zeros ignored, used to match near misses.
// Example: "w3-d2-image.PNG" and "w03-d2-image.png" both give "w3-d2-image.png"
function loose(path) {
  return posix.basename(path).toLowerCase().replace(/\d+/g, digits => String(Number(digits)))
}

// The file in `files` that `path` means, or null. Tries, in this order:
//   1. the exact path                    "projects/p/01.png"
//   2. a near match in the same folder   "projects/p/1.PNG"     -> "projects/p/01.png"
//   3. a near match anywhere, if only one exists
//                                        "notes-assets/x.png"  -> "projects/p/x.png"
export function resolveImage(path, files) {
  if(files.includes(path)) return path
  const matches = files.filter(file => loose(file) === loose(path))
  const sameFolder = matches.find(file => posix.dirname(file) === posix.dirname(path))
  if(sameFolder) return sameFolder
  return matches.length === 1 ? matches[0] : null
}

// Rewrites the image links of one piece of markdown. `base` is the folder its
// paths are relative to, '' for the root of the repo.
// Example, with base "projects/p/" and the file "projects/p/01.png" in `files`:
//   fixImagePaths('![a](./1.PNG)', 'projects/p/', files)
//   -> { markdown: '![a](01.png)', found: ['projects/p/01.png'],
//        fixed: [['projects/p/1.PNG', 'projects/p/01.png']], missing: [] }
export function fixImagePaths(markdown, base, files) {
  const found = []
  const fixed = []
  const missing = []
  const result = markdown.replace(IMAGE, (all, start, src) => {
    if(/^[a-z]+:/i.test(src)) return all   // web links stay as they are
    let path
    try {
      // normalize drops a leading "./", so "./01.png" is the same as "01.png"
      path = posix.normalize(base + decodeURIComponent(src))
    } catch {
      missing.push(base + src)   // a broken "%" escape
      return all
    }
    const file = resolveImage(path, files)
    if(!file) {
      missing.push(path)
      return all
    }
    found.push(file)
    if(file === path) return all
    fixed.push([path, file])
    return start + encodeURI(posix.relative(base || '.', file))
  })
  return { markdown: result, found, fixed, missing }
}
