#!/usr/bin/env node
const path = require('path')
const { command, flag, arg, rest, summary } = require('paparam')
const pkg = require('./package')
const stow = require('.')
const targets = require('./lib/target')
const languages = require('./lib/language')
const rpcs = require('./lib/rpc')

const flags = {
  target: () =>
    flag(
      '--target <name>',
      'The target runtime (bare-kit, bare-sidecar, bare-worker, or a bare-stow-target-<name> package)'
    ),
  targetOption: () => flag('--target-option <key=value>', 'An option for the target').multiple(),
  transformOption: () =>
    flag(
      '--transform-option <name.key=value>',
      'An option for the transform with the given name'
    ).multiple(),
  language: () =>
    flag(
      '--language <name>',
      'The language of the harness (javascript, kotlin, python, swift, or a bare-stow-language-<name> package; defaults to javascript)'
    ),
  languageOption: () =>
    flag(
      '--language-option <key=value>',
      'An option for the language, such as module=cjs for javascript'
    ).multiple(),
  server: () =>
    flag(
      '--server <name>',
      'The RPC server to include (bare-rpc, bare-rpc-schema, or a bare-stow-rpc-<name> package)'
    ),
  rpcOption: () =>
    flag(
      '--rpc-option <key=value>',
      'An option for the RPC library, such as schema=./schema.js for bare-rpc-schema'
    ).multiple(),
  builtins: () => flag('--builtins <path>', 'A list of builtin modules'),
  imports: () => flag('--imports <path>', 'A map of global import overrides'),
  defer: () => flag('--defer <specifier>', 'A module specifier to defer resolution of').multiple(),
  host: () =>
    flag('--host <name>', 'A host triple to include (must be a subset of the target)').multiple(),
  transform: () =>
    flag(
      '--transform <name>',
      'A transform to apply to the bundle (a bare-stow-transform-<name> package)'
    ).multiple()
}

const link = command(
  'link',
  summary('Link the addons and assets of the module graphs of an application'),
  rest('<entry...>', 'The entry points of the module graphs'),
  flags.target(),
  flags.targetOption(),
  flags.language(),
  flags.languageOption(),
  flags.server(),
  flags.rpcOption(),
  flag('--out|-o <path>', 'The directory to write the package of linked addons and assets to'),
  flags.transform(),
  flags.transformOption(),
  flags.builtins(),
  flags.imports(),
  flags.defer(),
  flags.host(),
  async (cmd) => {
    const entries = cmd.rest || []
    const { target, out } = cmd.flags

    if (!target) throw new Error('--target is required')
    if (!out) throw new Error('--out is required')
    if (entries.length === 0) throw new Error('<entry...> is required')

    for await (const _ of stow.link(entries, resolveTarget(target), out, common(cmd.flags))) {
      //
    }
  }
)

const pack = command(
  'pack',
  summary('Stow a module graph as a bundle and the harness that boots it'),
  arg('<entry>', 'The entry point of the module graph'),
  flags.target(),
  flags.targetOption(),
  flags.language(),
  flags.languageOption(),
  flag(
    '--client <name>',
    'The RPC client to include (bare-rpc, bare-rpc-schema, or a bare-stow-rpc-<name> package)'
  ),
  flags.server(),
  flags.rpcOption(),
  flag(
    '--base <path>',
    'The base path of the bundle (defaults to the closest directory containing every bundled module)'
  ),
  flag('--out|-o <path>', 'The directory to write the harness package to'),
  flag('--no-compress', 'Do not compress the bundle'),
  flags.transform(),
  flags.transformOption(),
  flags.builtins(),
  flags.imports(),
  flags.defer(),
  flags.host(),
  async (cmd) => {
    const { entry } = cmd.args
    const { target, client, base, out, compress } = cmd.flags

    if (!target) throw new Error('--target is required')
    if (!out) throw new Error('--out is required')

    for await (const _ of stow(entry, resolveTarget(target), out, {
      ...common(cmd.flags),
      client: client && resolveRPC(client),
      base,
      compress
    })) {
      //
    }
  }
)

// The options shared by pack and link.
function common(flags) {
  return {
    language: flags.language && resolveLanguage(flags.language),
    languageOptions: keyValues('--language-option', flags.languageOption),
    targetOptions: keyValues('--target-option', flags.targetOption),
    server: flags.server && resolveRPC(flags.server),
    rpcOptions: keyValues('--rpc-option', flags.rpcOption),
    hosts: flags.host,
    transforms: flags.transform?.map(resolveTransform),
    transformOptions: keyValues('--transform-option', flags.transformOption),
    builtins: load(flags.builtins),
    imports: load(flags.imports),
    defer: flags.defer
  }
}

// Dotted keys set nested options. The objects have no prototype, so that keys
// such as `__proto__` and `constructor` are plain options.
function keyValues(name, options = []) {
  const result = Object.create(null)

  for (const option of options) {
    const i = option.indexOf('=')

    if (i === -1) throw new Error(`${name} must be <key>=<value>, got '${option}'`)

    const path = option.slice(0, i).split('.')

    if (path.includes('')) throw new Error(`${name} has an empty key, got '${option}'`)

    const key = path.pop()

    let object = result

    for (const part of path) {
      object[part] ??= Object.create(null)
      object = object[part]

      if (typeof object !== 'object') throw new Error(`${name} sets '${part}' more than once`)
    }

    if (typeof object[key] === 'object') throw new Error(`${name} sets '${key}' more than once`)

    object[key] = option.slice(i + 1)
  }

  return result
}

function load(file) {
  if (!file) return undefined

  const value = require(path.resolve(file))

  return 'default' in value ? value.default : value
}

// Built-in names are passed on as is; any other name is loaded from its
// `bare-stow-<kind>-<name>` package, or as a full module specifier, resolved
// from the working directory. Transforms have no built-in names.

function resolveTarget(name) {
  return resolveProvider('bare-stow-target', targets.names, name)
}

function resolveRPC(name) {
  return resolveProvider('bare-stow-rpc', rpcs.names, name)
}

function resolveLanguage(name) {
  return resolveProvider('bare-stow-language', languages.names, name)
}

function resolveTransform(name) {
  return resolveProvider('bare-stow-transform', [], name)
}

function resolveProvider(prefix, builtins, name) {
  if (builtins.includes(name)) return name

  for (const specifier of [`${prefix}-${name}`, name]) {
    try {
      return require(require.resolve(specifier, { paths: [process.cwd()] }))
    } catch {
      continue
    }
  }

  throw new Error(`Cannot resolve '${name}'`)
}

const cmd = command(
  pkg.name,
  summary(pkg.description),
  flag('--version|-v', 'Print the current version'),
  pack,
  link,
  ({ flags }) => {
    if (flags.version) console.log(`v${pkg.version}`)
    else console.log(cmd.help())
  }
)

cmd.parse()
