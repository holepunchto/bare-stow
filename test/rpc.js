const path = require('path')
const test = require('brittle')
const Schema = require('bare-rpc-schema')
const rpcs = require('../lib/rpc')
const prepare = require('../lib/prepare')

const fixtures = path.join(__dirname, 'fixtures')

test('rpc bare-rpc client', (t) => {
  snapshot(t, 'client', { module: 'cjs' })
})

test('rpc bare-rpc client as esm', (t) => {
  snapshot(t, 'client', { module: 'esm' })
})

test('rpc bare-rpc server', (t) => {
  snapshot(t, 'server', { module: 'esm' })
})

test('rpc bare-rpc client as python', (t) => {
  const { source, dependencies } = rpcs('bare-rpc').languages.python.generate({
    role: 'client',
    languageOptions: {}
  })

  t.snapshot(source, 'source')
  t.alike(Object.keys(dependencies), ['bare-rpc', 'bare-stow-host'])
})

test('rpc bare-rpc client as kotlin', (t) => {
  const { source, dependencies } = rpcs('bare-rpc').languages.kotlin.generate({
    role: 'client',
    languageOptions: { package: 'com.example.core' }
  })

  t.snapshot(source, 'source')
  t.alike(Object.keys(dependencies), [
    'com.github.holepunchto.bare-rpc-kotlin:bare-rpc-kotlin',
    'com.github.holepunchto.bare-stow-host-kotlin:bare-stow-host-kotlin'
  ])
})

test('rpc bare-rpc client as swift', (t) => {
  const { source, dependencies } = rpcs('bare-rpc').languages.swift.generate({
    role: 'client',
    languageOptions: {}
  })

  t.snapshot(source, 'source')
  t.alike(Object.keys(dependencies), ['bare-rpc-swift', 'bare-stow-host-swift'])
})

test('rpc bare-rpc-schema loads the schema from a module', (t) => {
  const { options } = rpcs('bare-rpc-schema')

  const { schema, client, server } = options({
    schema: path.join(fixtures, 'rpc-schema', 'schema.js')
  })

  t.is(schema, require('./fixtures/rpc-schema/schema'))
  t.alike([client, server], ['host', 'bundle'])
})

test('rpc bare-rpc-schema binds the roles given', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const resolved = options({
    schema: require('./fixtures/rpc-schema/schema'),
    client: 'bundle',
    server: 'host'
  })

  const { types } = languages.javascript.generate({
    role: 'client',
    languageOptions: { module: 'esm' },
    options: resolved
  })

  t.ok(/^export function attach\(.*\): Bundle$/m.test(types))
})

test('rpc bare-rpc-schema rejects invalid options', (t) => {
  const { options } = rpcs('bare-rpc-schema')
  const schema = require('./fixtures/rpc-schema/schema')

  t.exception(() => options({}), /Option 'schema' is required/)
  t.exception(() => options({ schema: {} }), /must be a schema/)
  t.exception(() => options({ schema, extra: true }), /Unknown option 'extra'/)
  t.exception(() => options({ schema, client: 'guest' }), /Unknown role 'guest'/)
  t.exception(() => options({ schema, client: 'bundle' }), /both the role 'bundle'/)
})

test('rpc bare-rpc-schema client as swift', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const { source, dependencies } = languages.swift.generate({
    role: 'client',
    languageOptions: {},
    options: options({ schema: require('./fixtures/rpc-schema/schema') })
  })

  t.ok(source.includes('public typealias Client = Host\n'))
  t.ok(source.includes('public typealias Handlers = HostHandlers\n'))
  t.alike(Object.keys(dependencies), [
    'bare-rpc-swift',
    'compact-encoding-swift',
    'bare-stow-host-swift'
  ])
})

test('rpc bare-rpc-schema client as kotlin', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const { source, dependencies } = languages.kotlin.generate({
    role: 'client',
    languageOptions: { package: 'com.example.core' },
    options: options({ schema: require('./fixtures/rpc-schema/schema') })
  })

  t.ok(source.includes('\npackage com.example.core\n'))
  t.ok(source.includes('\ntypealias Client = Host\n'))
  t.ok(source.includes('\ntypealias Handlers = HostHandlers\n'))
  t.alike(Object.keys(dependencies), [
    'com.github.holepunchto.bare-rpc-kotlin:bare-rpc-kotlin',
    'com.github.holepunchto.compact-encoding-kotlin:compact-encoding-kotlin',
    'com.github.holepunchto.bare-stow-host-kotlin:bare-stow-host-kotlin'
  ])
})

test('rpc bare-rpc-schema client as python', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const generate = (roles) =>
    languages.python.generate({
      role: 'client',
      languageOptions: {},
      options: options({ schema: new Schema({ roles }) })
    })

  const { source, dependencies } = languages.python.generate({
    role: 'client',
    languageOptions: {},
    options: options({ schema: require('./fixtures/rpc-schema/schema') })
  })

  t.ok(source.includes('\nClient = Host\n'))
  t.ok(source.includes('\nHandlers = HostHandlers\n'))
  t.alike(Object.keys(dependencies), ['bare-rpc', 'compact-encoding', 'bare-stow-host'])
  t.exception(() => generate(['handlers', 'bundle']), /declares 'Handlers'/)
  t.absent(generate(['client', 'server']).source.includes('\nClient = '))
})

test('rpc bare-rpc-schema as kotlin rejects names the harness declares', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const generate = (roles, define = () => {}) => {
    const schema = new Schema({ roles })
    define(schema)

    return languages.kotlin.generate({
      role: 'client',
      languageOptions: { package: 'com.example.core' },
      options: options({ schema })
    })
  }

  t.exception(
    () => generate(['host', 'bundle'], (schema) => schema.enum('handlers', ['yes'])),
    /declares 'Handlers'/
  )
  t.ok(generate(['bundle', 'host']).source.includes('\ntypealias Client = Bundle\n'))
  t.ok(!generate(['client', 'server']).source.includes('typealias Client'))
})

test('rpc bare-rpc-schema as swift rejects names the harness declares', (t) => {
  const { options, languages } = rpcs('bare-rpc-schema')

  const generate = (roles, define = () => {}) => {
    const schema = new Schema({ roles })
    define(schema)

    return languages.swift.generate({
      role: 'client',
      languageOptions: {},
      options: options({ schema })
    })
  }

  t.exception(
    () => generate(['host', 'bundle'], (schema) => schema.enum('started', ['yes'])),
    /declares 'Started'/
  )
  t.exception(() => generate(['bundle', 'host']), /declares 'Bundle'/)
  t.ok(generate(['client', 'server']).source.includes('-> Client {'))
})

test('rpc options reach the server', async (t) => {
  await t.exception(
    prepare([path.join(fixtures, 'rpc', 'core.js')], 'bare-worker', {
      server: 'bare-rpc',
      rpcOptions: { schema: 'schema.js' }
    }),
    /Unknown option 'schema' for RPC library 'bare-rpc'/
  )
})

test('rpc accepts an rpc provider object', (t) => {
  const provided = rpcs('bare-rpc')

  t.is(rpcs(provided), provided)
})

test('rpc throws for unknown library', (t) => {
  t.exception(() => rpcs('something-else'), /Unknown RPC library/)
})

test('rpc throws for an rpc provider without languages', (t) => {
  t.exception(() => rpcs({}), /languages object/)
})

test('rpc throws for an rpc language without generate()', (t) => {
  t.exception(
    () => rpcs({ languages: { javascript: {} } }),
    /generate\(\) function for language 'javascript'/
  )
})

function snapshot(t, role, languageOptions) {
  const { source, types } = rpcs('bare-rpc').languages.javascript.generate({
    role,
    languageOptions
  })

  t.snapshot(source, 'source')
  t.snapshot(types, 'types')
}
