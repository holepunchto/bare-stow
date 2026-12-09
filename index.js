const path = require('path')
const id = require('bare-bundle-id')
const compressBundle = require('bare-bundle-compress')
const lowerBundle = require('bare-bundle-lower')
const fs = require('bare-pack/fs')
const assets = require('./lib/assets')
const clear = require('./lib/clear')
const graph = require('./lib/graph')
const rpcs = require('./lib/rpc')
const prepare = require('./lib/prepare')
const shim = require('./lib/shim')
const { select, options } = require('./lib/provider')

module.exports = exports = async function* stow(entry, target, out, opts = {}) {
  let { client, compress = true } = opts

  if (!out) throw new Error("'out' is required")

  const setup = await prepare([entry], target, opts)
  const { profile, language, harness, languageOptions, targetOptions, hosts } = setup
  const layout = language.layout(prepare.toURL(out, true), languageOptions)

  if (client) {
    const library = rpcs(client)
    const clientOptions = options('RPC library', library, opts.rpcOptions)

    client = select('RPC library', library, language.name)

    if (!layout.client) {
      throw new Error(`Language '${language.name}' does not support RPC clients`)
    }

    client = {
      url: layout.client,
      type: 'client',
      ...client.generate({ role: 'client', languageOptions, options: clientOptions })
    }
  }

  const bundleURL = new URL('index.' + profile.format, layout.artifacts ?? layout.harness)

  if (profile.packing === 'app') {
    yield* stowUnpacked(setup, layout, client, bundleURL, opts)
    return
  }

  // Linked bundles leave their assets out, as files that the runtime loads from
  // next to the bundle or from the application.
  const shared = profile.linked === 'app' ? assets.app : null
  const name = shared ?? 'index'

  const files = [
    {
      url: layout.harness,
      type: 'harness',
      ...harness.generate({
        bundle: language.reference(layout.harness, bundleURL),
        client: client && language.reference(layout.harness, client.url),
        assets: shared,
        options: targetOptions,
        languageOptions
      })
    }
  ]

  if (client) files.push(client)

  const { bundle, base, offloaded, unpacked, packages } = await build(setup, bundleURL, 'index', {
    base: opts.base,
    compress,
    addons: true
  })

  // The manifest lists the offloaded files only once it's known there are any.
  const artifacts = offloaded.length > 0 ? [bundleURL, offloadURL(bundleURL)] : [bundleURL]

  if (unpacked.length > 0) {
    artifacts.push(new URL(name + '/', bundleURL), new URL(name + '.assets', bundleURL))
  }

  if (layout.listing) artifacts.push(listingURL(bundleURL))

  const addons = []

  if (profile.linked === 'package') {
    if (!layout.addons) {
      throw new Error(`Language '${language.name}' does not support linked addons`)
    }

    await clear(layout.addons)

    for await (const artifact of graph.link(
      packages,
      layout.addons,
      setup.traversal,
      setup.hooks
    )) {
      addons.push(artifact.url)
      yield artifact
    }
  }

  files.push({
    url: layout.manifest,
    type: 'manifest',
    source: language.manifest({
      name: layout.name,
      dependencies: Object.assign({}, ...files.map((file) => file.dependencies)),
      options: languageOptions,
      hosts,
      artifacts: artifacts.map((url) => language.reference(layout.manifest, url)),
      addons: addons.map((url) => language.reference(layout.manifest, url))
    })
  })

  yield* writeFiles(files, language)

  await clearArtifacts(bundleURL, name)

  await fs.writeFile(bundleURL, encodeBundle(bundle, profile.format))
  yield { url: bundleURL, type: 'bundle', base }

  if (unpacked.length > 0) yield* assets.write(new URL('./', bundleURL), name, unpacked)

  for (const file of offloaded) {
    await fs.writeFile(file.url, file.source)
    yield { url: file.url, type: 'offloaded' }
  }

  if (layout.listing) {
    const dir = path.posix.basename(offloadURL(bundleURL).pathname)

    yield* assets.writeListing(
      listingURL(bundleURL),
      offloaded.map((file) => dir + '/' + file.path)
    )
  }
}

// Writes the harness package of an entry that the host packs along with the rest
// of its modules, so with a shim that boots the entry in place of a bundle.
async function* stowUnpacked(setup, layout, client, bundleURL, opts) {
  const { profile, language, harness, languageOptions, targetOptions, hosts } = setup

  if (opts.transforms && opts.transforms.length > 0) {
    throw new Error(`Target '${profile.name}' leaves packing to the app, so it takes no transforms`)
  }

  const main = shim.unpacked(
    setup.entries[0],
    profile.isolation,
    setup.server,
    setup.serverOptions,
    new URL('./', layout.harness)
  )

  const files = [
    {
      url: layout.harness,
      type: 'harness',
      ...harness.generate({
        bundle: language.reference(layout.harness, main.url),
        client: client && language.reference(layout.harness, client.url),
        assets: null,
        options: targetOptions,
        languageOptions
      })
    }
  ]

  if (client) files.push(client)

  for (const [href, source] of main.modules) {
    files.push({ url: new URL(href), type: 'shim', source })
  }

  files.push({
    url: layout.manifest,
    type: 'manifest',
    source: language.manifest({
      name: layout.name,
      dependencies: Object.assign({}, ...files.map((file) => file.dependencies), main.dependencies),
      options: languageOptions,
      hosts,
      artifacts: [],
      addons: []
    })
  })

  yield* writeFiles(files, language)

  // A bundle that an earlier run wrote would otherwise ship with the package.
  await clear(bundleURL)
  await clearArtifacts(bundleURL, 'index')
}

async function* writeFiles(files, language) {
  for (const file of files) {
    await fs.writeFile(file.url, file.source)
    yield { url: file.url, type: file.type }

    if (file.types) {
      const typesURL = language.types(file.url)

      await fs.writeFile(typesURL, file.types)
      yield { url: typesURL, type: 'types' }
    }
  }
}

function clearArtifacts(bundleURL, name) {
  return Promise.all([
    clear(offloadURL(bundleURL)),
    clear(new URL(name + '/', bundleURL)),
    clear(new URL(name + '.assets', bundleURL))
  ])
}

// Languages that package the bundle where the runtime can't read it, such as
// in a jar, list the files beside it for the harness to extract along with the
// bundle.
function listingURL(bundleURL) {
  return new URL(path.basename(bundleURL.pathname) + '.files', bundleURL)
}

function resolveBase(base, bundle) {
  const modules = [...bundle.keys()].map((href) => new URL(href))

  if (base) {
    for (const url of modules) {
      if (url.protocol === base.protocol && !url.href.startsWith(base.href)) {
        throw new Error(`Module '${url.href}' is outside base '${base.href}'`)
      }
    }

    return base
  }

  let common = null

  for (const url of modules) {
    if (url.protocol !== 'file:') continue

    const dir = new URL('./', url)

    if (common === null) common = dir

    while (!dir.href.startsWith(common.href)) {
      const parent = new URL('../', common)

      if (parent.href === common.href) throw new Error('Modules share no common base')

      common = parent
    }
  }

  return common
}

// Bundle the graph as `stow()` does, without the shim that boots it, for a host
// that runs it in place of a stowed bundle.
exports.bundle = async function bundle(entry, target, opts = {}) {
  const { base, compress = true, name = 'index' } = opts

  const setup = await prepare([entry], target, opts)

  // Only the name of the bundle matters to where its files are placed.
  const bundleURL = new URL(name + '.' + setup.profile.format, setup.entries[0])

  const built = await build(setup, bundleURL, name, { base, compress, shimmed: false })

  const dir = path.posix.basename(offloadURL(bundleURL).pathname)

  const files = [
    ...built.offloaded.map((file) => ({ path: dir + '/' + file.path, source: file.source })),
    ...built.unpacked.map((asset) => ({ path: name + '/' + asset.path, source: asset.source }))
  ]

  return { bundle: built.bundle, base: built.base, files }
}

// Packs, lowers, and rebases the bundle at `bundleURL`, collecting the files
// that it loads from next to it. Assets left to the application are written by
// `link()` instead, so they aren't among them.
async function build(setup, bundleURL, name, { base, compress, shimmed, addons = false }) {
  const { profile, hosts } = setup

  const offloaded = []

  let writeFile

  if (isOffloadEnabled(profile.offload)) {
    writeFile = function (url, source) {
      offloaded.push({ url, source })

      return null
    }
  }

  // The base of the bundle depends on where its modules live, so the graph is
  // packed unbased and unmounted once that is known.
  let { bundle, readModule } = await setup.pack(setup.entries[0], writeFile, { shimmed })

  if (profile.syntax !== 'esnext' || profile.modules !== 'esm') {
    bundle = lowerBundle(bundle, { target: profile.syntax, format: profile.modules })
  }

  // Lowering pretty-prints the modules, so compressing comes last.
  if (compress) bundle = compressBundle(bundle, { target: profile.syntax })

  // Addons are linked from the bundle, as transforms may change what it loads.
  const packages =
    addons && profile.linked === 'package' ? await graph.addons(bundle, hosts, readModule) : []

  base = resolveBase(base && prepare.toURL(base, true), bundle)

  bundle = rerootOffloaded(bundle.unmount(base), base, bundleURL, offloaded)

  let unpacked = []

  if (profile.linked) {
    const shared = profile.linked === 'app' ? assets.app : null
    const result = await assets.unpack(bundle, base, shared ?? name, readModule)

    bundle = result.bundle

    if (shared === null) unpacked = assets.sort(result.assets)
  }

  bundle.id = id(bundle).toString('hex')

  // Offloaded files are collected in the order their reads complete, so they
  // are sorted to keep the output stable.
  return { bundle, base, offloaded: assets.sort(offloaded), unpacked, packages }
}

function isOffloadEnabled(offload) {
  return offload === true || Boolean(offload && (offload.addons || offload.assets))
}

// Offloaded files are written to a directory named after the bundle rather than
// next to the harness, as a mirrored `node_modules` beside the harness would
// shadow the packages it imports. Their resolutions are rewritten to point into
// that directory, along with the directories that hold them.
function offloadURL(bundleURL) {
  return new URL(path.basename(bundleURL.pathname) + '.d/', bundleURL)
}

function rerootOffloaded(bundle, base, bundleURL, offloaded) {
  if (offloaded.length === 0) return bundle

  const dir = offloadURL(bundleURL)
  const name = path.basename(dir.pathname)
  const rewrites = new Map()

  for (const file of offloaded) {
    const relative = offloadedPath(file.url, base)

    let key = '/' + path.posix.relative(base.pathname, file.url.pathname)
    let value = '/../' + name + '/' + relative

    rewrites.set(key, value)

    for (;;) {
      key = key.substring(0, key.lastIndexOf('/'))

      if (isTerminator(key)) break

      value = value.substring(0, value.lastIndexOf('/'))

      if (isTerminator(value)) break

      rewrites.set(key, value)
    }

    file.path = relative
    file.url = new URL(relative, dir)
  }

  const resolutions = {}

  for (const [href, imports] of Object.entries(bundle.resolutions)) {
    resolutions[href] = rewriteImports(imports, rewrites)
  }

  bundle.resolutions = resolutions
  bundle.addons = bundle.addons.map((href) => rewrites.get(href) || href)
  bundle.assets = bundle.assets.map((href) => rewrites.get(href) || href)

  return bundle
}

function offloadedPath(url, base) {
  const dependency = assets.dependencyPath(url)

  if (dependency !== null) return dependency

  if (url.pathname.startsWith(base.pathname)) return url.pathname.slice(base.pathname.length)

  return url.pathname.replace(/^\//, '')
}

function rewriteImports(imports, rewrites) {
  if (typeof imports === 'string') return rewrites.get(imports) || imports

  if (typeof imports !== 'object' || imports === null) return imports

  const rewritten = {}

  for (const [condition, value] of Object.entries(imports)) {
    rewritten[condition] = rewriteImports(value, rewrites)
  }

  return rewritten
}

function isTerminator(input) {
  return input === '' || input.endsWith('/') || input.endsWith(':')
}

// Formats other than `bundle` wrap the bundle as a UTF-8 string.
function encodeBundle(bundle, format) {
  const data = bundle.toBuffer()

  switch (format) {
    case 'bundle':
      return data
    case 'bundle.cjs':
      return `module.exports = ${JSON.stringify(data.toString('utf8'))}\n`
    case 'bundle.mjs':
      return `export default ${JSON.stringify(data.toString('utf8'))}\n`
    case 'bundle.json':
      return JSON.stringify(data.toString('utf8')) + '\n'
  }
}

exports.link = require('./lib/link')

exports.resources = assets.app
