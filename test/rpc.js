const test = require('brittle')
const rpcs = require('../lib/rpc')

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
