const { fileURLToPath } = require('url')
const generate = require('bare-rpc-schema/javascript')
const generateKotlin = require('bare-rpc-schema-kotlin')
const generatePython = require('bare-rpc-schema-python')
const generateSwift = require('bare-rpc-schema-swift')
const vendor = require('../vendor')
const { toURL } = require('../prepare')

exports.name = 'bare-rpc-schema'

exports.options = function options(given = {}) {
  let { schema, client, server, ...unknown } = given

  for (const option of Object.keys(unknown)) {
    throw new Error(`Unknown option '${option}' for RPC library 'bare-rpc-schema'`)
  }

  if (schema === undefined) {
    throw new Error("Option 'schema' is required for RPC library 'bare-rpc-schema'")
  }

  if (typeof schema === 'string' || schema instanceof URL) {
    schema = require(fileURLToPath(toURL(schema)))
  }

  if (typeof schema?.toJSON !== 'function') {
    throw new Error("Option 'schema' must be a schema or the path of a module exporting one")
  }

  const { roles } = schema.toJSON()

  client ??= roles[0]
  server ??= roles[1]

  for (const role of [client, server]) {
    if (!roles.includes(role)) throw new Error(`Unknown role '${role}' of the schema`)
  }

  if (client === server) {
    throw new Error(`Options 'client' and 'server' are both the role '${client}'`)
  }

  return { schema, client, server }
}

exports.languages = {
  javascript: { generate: javascript },
  kotlin: { generate: kotlin },
  python: { generate: python },
  swift: { generate: swift }
}

function javascript({ role, url, languageOptions, options }) {
  const esm = languageOptions.module === 'esm'

  // The server imports the copies that `bare-stow` brings along.
  const imports = url
    ? {
        'bare-rpc': vendor.reference(url, 'bare-rpc'),
        'compact-encoding': vendor.reference(url, 'compact-encoding')
      }
    : {}

  const generated = generate(options.schema, { module: esm ? 'esm' : 'cjs', imports })
  const name = generate.className(options[role])

  const attach = `\
function attach(ipc, handlers = null) {
  return new ${name}(ipc, handlers)
}
`

  const types = `
export type Handlers = ${name}Handlers

export function attach(ipc: import('bare-stow-host').IPC, handlers?: Handlers | null): ${name}
`

  return {
    source:
      generated.source + '\n' + (esm ? `export ${attach}` : `module.exports.attach = ${attach}`),
    types: generated.types + types,
    dependencies: generated.dependencies
  }
}

// The harness imports these from the module of the generated source.
const reservedPython = new Set(['Client', 'Handlers'])

// Only the class of the client role is declared, as the server is always the
// JavaScript of the bundle.
function python({ role, options }) {
  const name = generatePython.className(options[role])

  rejectReserved(options.schema, name, generatePython.className, reservedPython, 'Python')

  const generated = generatePython(options.schema, { roles: [options[role]] })

  const source = `\
${generated.source}
import bare_stow_host as _bare_stow_host
${name === 'Client' ? '' : `\nClient = ${name}\n`}
Handlers = ${name}Handlers


def attach(ipc: _bare_stow_host.IPC, handlers: Handlers | None) -> Client:
    return Client(ipc, handlers)
`

  return {
    source,
    dependencies: { ...generated.dependencies, 'bare-stow-host': '~=0.2.1' }
  }
}

// The harness declares these in the same package as the generated source.
const reservedKotlin = new Set(['Client', 'Handlers', 'Started'])

// Only the class of the client role is declared, as the server is always the
// JavaScript of the bundle. The source ends with declarations, so the names it
// adds are qualified rather than imported.
function kotlin({ role, languageOptions, options }) {
  const name = generateKotlin.className(options[role])

  rejectReserved(options.schema, name, generateKotlin.className, reservedKotlin, 'Kotlin')

  const generated = generateKotlin(options.schema, {
    package: languageOptions.package,
    roles: [options[role]]
  })

  const source = `\
${generated.source}${name === 'Client' ? '' : `\ntypealias Client = ${name}\n`}
typealias Handlers = ${name}Handlers

internal fun attach(ipc: to.holepunch.bare.stow.host.Ipc, handlers: Handlers?): Client =
  Client(
    to.holepunch.bare.rpc.Transport(ipc.data, ipc::write, ipc::close),
    kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default),
    handlers,
  )
`

  return {
    source,
    dependencies: {
      ...generated.dependencies,
      'com.github.holepunchto.bare-stow-host-kotlin:bare-stow-host-kotlin': 'v0.2.+'
    }
  }
}

// The harness declares the first three of these in the same module as the
// generated source, and SwiftPM the rest in its accessor of the resources of
// the module.
const reservedSwift = new Set([
  'Client',
  'Handlers',
  'Started',
  'Bundle',
  'BundleFinder',
  'ProcessInfo',
  'URL'
])

// Only the class of the client role is declared, as the server is always the
// JavaScript of the bundle.
function swift({ role, options }) {
  const name = generateSwift.className(options[role])

  rejectReserved(options.schema, name, generateSwift.className, reservedSwift, 'Swift')

  const generated = generateSwift(options.schema, { roles: [options[role]] })

  const source = `\
import BareStowHost

${generated.source}
extension BareStowHost.IPC: @retroactive BareRPC.Transport {}
${name === 'Client' ? '' : `\npublic typealias Client = ${name}\n`}
public typealias Handlers = ${name}Handlers

func attach(_ ipc: BareStowHost.IPC, _ handlers: Handlers?) -> Client {
  Client(ipc, handlers: handlers)
}
`

  return {
    source,
    dependencies: {
      ...generated.dependencies,
      'bare-stow-host-swift': {
        url: 'https://github.com/holepunchto/bare-stow-host-swift',
        from: '0.2.1',
        products: ['BareStowHost']
      }
    }
  }
}

function rejectReserved(schema, name, className, reserved, language) {
  const { types } = schema.toJSON()

  const names = [...types.map((type) => className(type.name)), name, name + 'Handlers']

  for (const declared of names.filter((name) => reserved.has(name))) {
    // A client role named `client` is the type that the harness names `Client`.
    if (declared === 'Client' && name === 'Client') continue

    throw new Error(`The schema declares '${declared}' in ${language}, which the harness reserves`)
  }
}
