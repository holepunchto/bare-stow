const pack = require('bare-pack')
const fs = require('bare-pack/fs')
const { resolve } = require('bare-module-traverse')
const { pathToFileURL } = require('url')
const javascript = require('./language/javascript')

// The modules that `bare-stow` brings along into the bundles it makes, so that
// the package of the entry needn't depend on them. Wherever `bare-stow` is
// installed, they appear to the bundle in this directory next to the module
// that imports them, so that the keys of the bundle don't climb out of the app
// and reveal the paths of this machine.
const PREFIX = 'node_modules/.bare-stow/'

const specifiers = [
  'bare-stow-runtime',
  'bare-stow-runtime/process',
  'bare-rpc',
  'compact-encoding'
]

let loading = null
let vendored = null

// Find the deepest directory that holds the modules and everything they
// import, which is what the directory of the bundle stands in for.
exports.load = function load() {
  loading ??= find()

  return loading
}

async function find() {
  const dir = await fs.resolveModule(new URL('./', pathToFileURL(__filename)))
  const entry = new URL('__vendor__.cjs', dir)
  const source = specifiers.map((specifier) => `require('${specifier}')\n`).join('')

  const bundle = await pack(entry, { resolve: resolve.bare }, (url) =>
    url.href === entry.href ? source : fs.readModule(url)
  )

  const imports = bundle.resolutions[entry.href]
  const modules = [...bundle.keys()].filter(
    (href) => href !== entry.href && href !== imports['#package']
  )

  const root = outside(pack.root(modules))

  vendored = {
    root,
    paths: Object.fromEntries(
      specifiers.map((specifier) => [specifier, imports[specifier].slice(root.href.length)])
    )
  }
}

// The modules look up what they import in the `node_modules` directories above
// them, so the directory must hold the one they're in, or the lookups would
// continue in those of the app.
function outside(url) {
  const index = url.pathname.lastIndexOf('/node_modules/')

  return index === -1 ? url : new URL(url.pathname.slice(0, index + 1), url)
}

// The specifier that imports one of the modules from the module at `from`.
exports.reference = function reference(from, specifier) {
  if (vendored === null) throw new Error('The modules of bare-stow are not loaded')

  return javascript.reference(from, new URL(vendored.paths[specifier], new URL(PREFIX, from)))
}

// Read the modules from where `bare-stow` is installed.
exports.hooks = function hooks({ readModule, listPrefix, resolveModule }) {
  return {
    readModule(url) {
      const found = split(url)

      return found ? fs.readModule(found.url) : readModule(url)
    },

    async *listPrefix(url) {
      const found = split(url)

      if (found) {
        for await (const entry of fs.listPrefix(found.url)) yield found.back(entry)
      } else {
        yield* listPrefix(url)
      }
    },

    async resolveModule(url) {
      const found = split(url)

      return found ? found.back(await fs.resolveModule(found.url)) : resolveModule(url)
    }
  }
}

function split(url) {
  if (vendored === null) return null

  const { root } = vendored
  const index = url.href.indexOf('/' + PREFIX)

  if (index === -1) return null

  const prefix = url.href.slice(0, index + 1 + PREFIX.length)

  return {
    url: new URL(url.href.slice(prefix.length), root),
    back: (resolved) =>
      resolved.href.startsWith(root.href)
        ? new URL(resolved.href.slice(root.href.length), prefix)
        : resolved
  }
}
