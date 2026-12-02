import { mkdir, readdir, copyFile } from 'node:fs/promises'

async function copyDirectory(from, to) {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const path = encodeURIComponent(entry.name) + (entry.isDirectory() ? '/' : '')
    const source = new URL(path, from)
    const destination = new URL(path, to)
    if (entry.isDirectory()) await copyDirectory(source, destination)
    else if (entry.isFile()) await copyFile(source, destination)
  }
}

const source = new URL('../node_modules/mathjax/', import.meta.url)
const assets = new URL('../public/mathjax/', import.meta.url)
await copyDirectory(new URL('es5/', source), assets)
await copyFile(new URL('LICENSE', source), new URL('LICENSE.txt', assets))
