const test = require('brittle')
const targets = require('../lib/target')

test('harness bare-sidecar', (t) => {
  snapshot(t, targets('bare-sidecar'), { module: 'cjs' })
})

test('harness bare-sidecar with client', (t) => {
  snapshot(t, targets('bare-sidecar'), { module: 'cjs' }, './core.client.js')
})

test('harness bare-sidecar as esm', (t) => {
  snapshot(t, targets('bare-sidecar'), { module: 'esm' })
})

test('harness bare-sidecar as esm with client', (t) => {
  snapshot(t, targets('bare-sidecar'), { module: 'esm' }, './core.client.mjs')
})

test('harness bare-worker', (t) => {
  snapshot(t, targets('bare-worker'), { module: 'cjs' })
})

test('harness bare-worker with client', (t) => {
  snapshot(t, targets('bare-worker'), { module: 'cjs' }, './core.client.js')
})

test('harness bare-worker as esm', (t) => {
  snapshot(t, targets('bare-worker'), { module: 'esm' })
})

test('harness bare-worker as esm with client', (t) => {
  snapshot(t, targets('bare-worker'), { module: 'esm' }, './core.client.mjs')
})

test('harness bare-sidecar as python', (t) => {
  const { source, dependencies } = targets('bare-sidecar').languages.python.generate({
    bundle: 'index.bundle',
    client: null,
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
  t.alike(Object.keys(dependencies), ['bare-sidecar', 'bare-stow-host'])
})

test('harness bare-sidecar as python with client', (t) => {
  const { source } = targets('bare-sidecar').languages.python.generate({
    bundle: 'index.bundle',
    client: '.client',
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
})

test('harness bare-sidecar as swift', (t) => {
  const { source, dependencies } = targets('bare-sidecar').languages.swift.generate({
    bundle: 'index.bundle',
    client: null,
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
  t.alike(Object.keys(dependencies), ['bare-sidecar-swift', 'bare-stow-host-swift'])
})

test('harness bare-sidecar as swift with client', (t) => {
  const { source } = targets('bare-sidecar').languages.swift.generate({
    bundle: 'index.bundle',
    client: 'Client.swift',
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
})

test('harness bare-kit as swift', (t) => {
  const { source, dependencies } = targets('bare-kit').languages.swift.generate({
    bundle: 'index.bundle',
    client: null,
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
  t.alike(Object.keys(dependencies), ['bare-kit-swift', 'bare-stow-host-swift'])
})

test('harness bare-kit as swift with client', (t) => {
  const { source } = targets('bare-kit').languages.swift.generate({
    bundle: 'index.bundle',
    client: 'Client.swift',
    languageOptions: {}
  })

  t.snapshot(source, 'harness')
})

test('harness bare-kit as kotlin', (t) => {
  const { source, dependencies } = targets('bare-kit').languages.kotlin.generate({
    bundle: 'com/example/core/index.bundle',
    client: null,
    languageOptions: { package: 'com.example.core' }
  })

  t.snapshot(source, 'harness')
  t.alike(Object.keys(dependencies), [
    'com.github.holepunchto.bare-kit-kotlin:bare-kit-kotlin',
    'com.github.holepunchto.bare-stow-host-kotlin:bare-stow-host-kotlin'
  ])
})

test('harness bare-kit as kotlin on the jvm', (t) => {
  const { source } = targets('bare-kit').languages.kotlin.generate({
    bundle: 'com/example/core/index.bundle',
    client: null,
    languageOptions: { package: 'com.example.core', platform: 'jvm' }
  })

  t.snapshot(source, 'harness')
})

test('harness accepts a target provider object', (t) => {
  const provided = targets('bare-sidecar')

  t.is(targets(provided), provided)
})

test('harness throws for unknown target', (t) => {
  t.exception(() => targets('something-else'), /Unknown target/)
})

test('harness throws for a target provider without languages', (t) => {
  t.exception(() => targets({ hosts: [] }), /languages object/)
})

test('harness throws for a target language without generate()', (t) => {
  t.exception(
    () => targets({ hosts: [], languages: { javascript: {} } }),
    /generate\(\) function for language 'javascript'/
  )
})

test('harness throws for a target provider without isolation', (t) => {
  t.exception(() => targets.profile({ hosts: [] }, context), /isolation/)
  t.exception(() => targets.profile({ isolation: 'fiber', hosts: [] }, context), /isolation/)
})

test('harness throws for a target provider without hosts', (t) => {
  t.exception(() => targets.profile({ isolation: 'process' }, context), /hosts array/)
})

test('harness throws for a target provider with an invalid linked or format', (t) => {
  const target = { isolation: 'process', hosts: [] }

  t.exception(() => targets.profile({ ...target, linked: true }, context), /linked/)
  t.exception(() => targets.profile({ ...target, format: 'bundle.js' }, context), /format/)
})

test('harness resolves the profile of a target from the language and options', (t) => {
  const target = {
    name: 'resolved',
    isolation: 'thread',
    hosts: ['darwin-arm64'],
    languages: {},
    resolve: ({ language, languageOptions, options }) => ({
      isolation: language === 'javascript' ? 'process' : 'thread',
      hosts: [languageOptions.host],
      format: options.format
    })
  }

  t.alike(
    targets.profile(target, {
      language: 'javascript',
      languageOptions: { host: 'linux-x64' },
      options: { format: 'bundle.mjs' }
    }),
    {
      name: 'resolved',
      isolation: 'process',
      packing: 'package',
      linked: false,
      offload: false,
      format: 'bundle.mjs',
      syntax: 'esnext',
      modules: 'esm',
      hosts: ['linux-x64']
    }
  )
})

test('harness bare-kit supports hosts by language', (t) => {
  const target = targets('bare-kit')

  const options = target.options()

  t.alike(targets.profile(target, { language: 'kotlin', languageOptions: {}, options }).hosts, [
    'android-arm64',
    'android-arm',
    'android-x64',
    'android-ia32'
  ])
  t.alike(targets.profile(target, { language: 'swift', languageOptions: {}, options }).hosts, [
    'darwin-arm64',
    'darwin-x64',
    'ios-arm64',
    'ios-arm64-simulator',
    'ios-x64-simulator'
  ])
})

test('harness bare-kit offloads addons and assets on the jvm', (t) => {
  const target = targets('bare-kit')

  const profile = targets.profile(target, {
    language: 'kotlin',
    languageOptions: { platform: 'jvm' },
    options: target.options()
  })

  t.is(profile.linked, false)
  t.is(profile.offload, true)
  t.alike(profile.hosts, [
    'darwin-arm64',
    'darwin-x64',
    'linux-arm64',
    'linux-x64',
    'win32-arm64',
    'win32-x64'
  ])
})

test('harness bare-kit leaves no linking to the app on the jvm', (t) => {
  const target = targets('bare-kit')

  t.exception(
    () =>
      targets.profile(target, {
        language: 'kotlin',
        languageOptions: { platform: 'jvm' },
        options: target.options({ linking: 'app' })
      }),
    /Option 'linking' must be 'package' for the JVM/
  )
})

const context = { language: 'javascript', languageOptions: {}, options: {} }

function snapshot(t, target, languageOptions, client = null) {
  const { source, types } = target.languages.javascript.generate({
    bundle: './index.bundle',
    client,
    languageOptions
  })

  t.snapshot(source, 'harness')
  t.snapshot(types, 'types')
}
