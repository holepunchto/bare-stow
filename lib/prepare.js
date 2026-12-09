const path = require('path')
const { pathToFileURL } = require('url')
const pack = require('bare-pack')
const fs = require('bare-pack/fs')
const { resolve } = require('bare-module-traverse')
const targets = require('./target')
const languages = require('./language')
const rpcs = require('./rpc')
const transformer = require('./transform')
const graph = require('./graph')
const shim = require('./shim')
const vendor = require('./vendor')
const { select, options } = require('./provider')

// Resolves what `stow()`, `link()` and `bundle()` share: the providers and
// their options, and how each graph is packed and transformed.
module.exports = async function prepare(entries, target, opts) {
  if (!target) throw new Error("'target' is required")

  let {
    language = 'javascript',
    languageOptions,
    targetOptions,
    server,
    rpcOptions,
    hosts,
    transforms,
    transformOptions,
    builtins,
    imports,
    defer,
    aliases,
    readModule = fs.readModule,
    listPrefix = fs.listPrefix,
    resolveModule = fs.resolveModule
  } = opts

  ;({ readModule, listPrefix, resolveModule } = vendor.hooks({
    readModule,
    listPrefix,
    resolveModule
  }))

  entries = await Promise.all(entries.map((entry) => resolveModule(toURL(entry))))

  target = targets(target)
  language = languages(language)

  const harness = select('Target', target, language.name)

  // A target may pin language options that it can't do without, overriding
  // those given.
  languageOptions = { ...language.options(languageOptions), ...harness.languageOptions }
  targetOptions = options('target', target, targetOptions)

  const profile = targets.profile(target, {
    language: language.name,
    languageOptions,
    options: targetOptions
  })

  hosts = resolveHosts(hosts, profile)

  let serverOptions = null

  if (server) {
    server = rpcs(server)
    serverOptions = options('RPC library', server, rpcOptions)
  }

  transforms = transformer(transforms, transformOptions)

  // The graph is traversed the same way when packing it as when linking its
  // addons.
  const traversal = {
    builtins,
    imports,
    defer,
    resolve: resolve.bare,
    aliases: { '.ts': '.js', '.mts': '.mjs', '.cts': '.cjs', ...aliases },
    hosts
  }

  const hooks = { readModule, listPrefix, resolveModule }

  const context = {
    target: profile.name,
    language: language.name,
    languageOptions,
    targetOptions,
    hosts
  }

  async function packEntry(entry, writeFile, { shimmed = true } = {}) {
    if (shimmed) await vendor.load()

    const main = shimmed
      ? shim(entry, profile.isolation, server, serverOptions)
      : { url: entry, modules: new Map() }
    const read = graph.readModule(main.modules, readModule)

    let bundle = await pack(
      main.url,
      {
        ...traversal,
        linked: profile.linked !== false,
        offload: writeFile ? profile.offload : false
      },
      read,
      listPrefix,
      resolveModule,
      writeFile
    )

    bundle = await transformer.apply(transforms, bundle, context)

    return { bundle, readModule: read }
  }

  return {
    entries,
    profile,
    language,
    harness,
    languageOptions,
    targetOptions,
    hosts,
    traversal,
    hooks,
    server,
    serverOptions,
    pack: packEntry
  }
}

// Strings are paths unless they are `file:` URLs.
function toURL(value, isDir = false) {
  const url =
    typeof value === 'string' && !value.startsWith('file:')
      ? pathToFileURL(path.resolve(value))
      : new URL(value)

  if (isDir && !url.pathname.endsWith('/')) url.pathname += '/'

  return url
}

module.exports.toURL = toURL

function resolveHosts(hosts, profile) {
  if (!hosts) return profile.hosts

  for (const host of hosts) {
    if (!profile.hosts.includes(host)) {
      throw new Error(`Host '${host}' is not supported by target '${profile.name}'`)
    }
  }

  return hosts
}
