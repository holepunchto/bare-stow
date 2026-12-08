const path = require('path')
const fs = require('fs')
const { pathToFileURL, fileURLToPath } = require('url')
const test = require('brittle')
const Bundle = require('bare-bundle')
const stow = require('..')
const { version: hrtime } = require('bare-hrtime/package')

const fixtures = pathToFileURL(path.join(__dirname, 'fixtures') + '/')
const root = new URL('../../', fixtures)

test('link writes a swift package of the addons of several graphs', async (t) => {
  const dir = new URL('linked/', fixtures)

  const written = await link(dir, 'bare-kit', 'out/link-swift/BareKitAddons', {
    language: 'swift'
  })

  t.is(written.filter(({ url }) => url.pathname.endsWith('.xcframework')).length, 1)

  t.alike(written.slice(-2), [
    {
      url: new URL('out/link-swift/BareKitAddons/Sources/BareKitAddons/Harness.swift', dir),
      type: 'module'
    },
    { url: new URL('out/link-swift/BareKitAddons/Package.swift', dir), type: 'manifest' }
  ])

  t.is(
    read(dir, 'out/link-swift/BareKitAddons/Sources/BareKitAddons/Harness.swift'),
    '@_exported import BareKit\n'
  )

  const manifest = read(dir, 'out/link-swift/BareKitAddons/Package.swift')

  t.ok(manifest.includes('.library(name: "BareKitAddons", targets: ["BareKitAddons"])'))
  t.ok(manifest.includes('.package(url: "https://github.com/holepunchto/bare-kit-swift"'))
  t.ok(
    manifest.includes(
      `.binaryTarget(name: "bare-hrtime.${hrtime}", path: "Frameworks/bare-hrtime.${hrtime}.xcframework")`
    )
  )
})

test('link removes what an earlier link wrote that it no longer writes', async (t) => {
  const dir = new URL('linked/', fixtures)
  const out = 'out/link-swift-stale/BareKitAddons'

  fs.mkdirSync(fileURLToPath(new URL(`${out}/Frameworks/stale.xcframework`, dir)), {
    recursive: true
  })

  await link(dir, 'bare-kit', out, { language: 'swift' })

  t.absent(fs.existsSync(fileURLToPath(new URL(`${out}/Frameworks/stale.xcframework`, dir))))
  t.ok(
    fs.existsSync(
      fileURLToPath(new URL(`${out}/Frameworks/bare-hrtime.${hrtime}.xcframework`, dir))
    )
  )
})

test('link writes a swift package of the addons for the engine', async (t) => {
  const dir = new URL('linked/', fixtures)

  await link(dir, 'bare-kit', 'out/link-swift-javascriptcore/BareKitAddons', {
    language: 'swift',
    targetOptions: { engine: 'javascriptcore' }
  })

  t.ok(
    read(dir, 'out/link-swift-javascriptcore/BareKitAddons/Package.swift').includes(
      'traits: ["JavaScriptCore"]'
    )
  )
})

test('link writes a kotlin module of the addons of several graphs', async (t) => {
  const dir = new URL('linked/', fixtures)

  const written = await link(dir, 'bare-kit', 'out/link-kotlin', {
    language: 'kotlin',
    languageOptions: { package: 'to.holepunch.addons' }
  })

  for (const abi of ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']) {
    t.is(
      written.filter(
        ({ url }) =>
          url.href ===
          new URL(`out/link-kotlin/src/main/addons/${abi}/libbare-hrtime.${hrtime}.so`, dir).href
      ).length,
      1
    )
  }

  t.alike(written.at(-1), { url: new URL('out/link-kotlin/build.gradle', dir), type: 'manifest' })

  const manifest = read(dir, 'out/link-kotlin/build.gradle')

  t.ok(manifest.includes('namespace = "to.holepunch.addons"'))
  t.ok(manifest.includes('api "com.github.holepunchto.bare-kit-kotlin:bare-kit-kotlin:v'))
  t.ok(manifest.includes('jniLibs.directories.add("src/main/addons")'))
})

test('link reads and resolves modules through the given functions', async (t) => {
  const dir = new URL('linked/', fixtures)
  const entry = new URL('virtual.js', dir)

  const written = await drain(
    stow.link([entry], 'bare-kit', new URL('out/link-virtual', dir), {
      language: 'kotlin',
      languageOptions: { package: 'to.holepunch.addons' },
      hosts: ['android-arm64'],
      readModule: (url) => (url.href === entry.href ? "require('bare-hrtime')\n" : readModule(url)),
      resolveModule: (url) => url
    })
  )

  t.alike(
    written.map(({ url }) => url.href),
    [
      new URL(`out/link-virtual/src/main/addons/arm64-v8a/libbare-hrtime.${hrtime}.so`, dir).href,
      new URL('out/link-virtual/build.gradle', dir).href
    ]
  )
})

test('link and stow link the addons that the transformed bundles load', async (t) => {
  const dir = new URL('linked/', fixtures)

  const opts = {
    language: 'kotlin',
    languageOptions: { package: 'to.holepunch.addons' },
    hosts: ['android-arm64'],
    transforms: [
      {
        name: 'drop-addons',
        transform(bundle) {
          bundle.addons = []
          return bundle
        }
      }
    ]
  }

  t.alike(
    (await link(dir, 'bare-kit', 'out/link-transformed', opts)).map(({ url }) => url.href),
    [new URL('out/link-transformed/build.gradle', dir).href]
  )

  const written = await drain(
    stow(new URL('core.js', dir), 'bare-kit', new URL('out/stow-transformed', dir), opts)
  )

  t.absent(written.some(({ url }) => url.pathname.endsWith('.so')))
})

test('link throws for an addon of a transformed bundle without a package', async (t) => {
  const dir = new URL('linked/', fixtures)

  await t.exception(
    link(dir, 'bare-kit', 'out/link-missing', {
      language: 'kotlin',
      languageOptions: { package: 'to.holepunch.addons' },
      hosts: ['android-arm64'],
      transforms: [
        {
          name: 'add-addon',
          transform(bundle) {
            bundle.addons = [...bundle.addons, 'linked:libmissing.1.0.0.so']
            return bundle
          }
        }
      ]
    }),
    /Cannot find the package of addon 'linked:libmissing.1.0.0.so'/
  )
})

test('link declares the java classes of addons for kotlin', async (t) => {
  const dir = new URL('java/', fixtures)

  const written = await drain(
    stow.link([new URL('core.js', dir)], 'bare-kit', new URL('out/link-kotlin', dir), {
      language: 'kotlin',
      languageOptions: { package: 'to.holepunch.java' }
    })
  )

  const jar = new URL('out/link-kotlin/src/main/addons/bare-bluetooth-android.classes.jar', dir)

  t.is(written.filter(({ url }) => url.href === jar.href).length, 1)

  t.ok(
    read(dir, 'out/link-kotlin/build.gradle').includes(
      'api files("src/main/addons/bare-bluetooth-android.classes.jar")'
    )
  )
})

test('link for a target that does not link addons', async (t) => {
  const dir = new URL('linked/', fixtures)

  await t.exception(
    link(dir, 'bare-sidecar', 'out/link-sidecar'),
    /Target 'bare-sidecar' does not link addons/
  )
})

test('link for a target without linking for the language', async (t) => {
  const dir = new URL('linked/', fixtures)

  await t.exception(
    link(dir, appTarget({ link: false }), 'out/link-unsupported'),
    /Target 'app' does not support linking for language 'javascript'/
  )
})

test('link for a language without linked addons', async (t) => {
  const dir = new URL('linked/', fixtures)

  await t.exception(
    link(dir, appTarget(), 'out/link-javascript'),
    /Language 'javascript' does not support linked addons/
  )
})

test('stow leaves linking to the application for a target that asks for it', async (t) => {
  const dir = new URL('linked/', fixtures)

  const written = []

  for await (const artifact of stow(
    new URL('core.js', dir),
    appTarget(),
    new URL('out/app', dir)
  )) {
    written.push(artifact)
  }

  t.alike(written, [
    { url: new URL('out/app/index.js', dir), type: 'harness' },
    { url: new URL('out/app/package.json', dir), type: 'manifest' },
    { url: new URL('out/app/index.bundle', dir), type: 'bundle', base: root }
  ])

  const bundle = Bundle.from(fs.readFileSync(fileURLToPath(new URL('out/app/index.bundle', dir))))

  t.is(bundle.addons.length, 2)
  t.alike(
    [...bundle.keys()].filter((key) => !/\.(js|mjs|cjs|json)$/.test(key)),
    [],
    'the bundle holds only sources'
  )
})

test('stow passes target options to the resolve() of the target', async (t) => {
  const dir = new URL('linked/', fixtures)

  const target = appTarget({
    options({ format = 'bundle', ...unknown }) {
      for (const option of Object.keys(unknown)) throw new Error(`Unknown option '${option}'`)

      return { format }
    },
    resolve: ({ options }) => ({ format: options.format })
  })

  const written = []

  for await (const artifact of stow(new URL('core.js', dir), target, new URL('out/app-mjs', dir), {
    targetOptions: { format: 'bundle.mjs' }
  })) {
    written.push(artifact)
  }

  t.alike(written.at(-1), {
    url: new URL('out/app-mjs/index.bundle.mjs', dir),
    type: 'bundle',
    base: root
  })

  t.ok(read(dir, 'out/app-mjs/index.bundle.mjs').startsWith('export default '))
})

test('stow rejects target options for a target without options', async (t) => {
  const dir = new URL('basic/', fixtures)

  await t.exception(
    drain(
      stow(new URL('core.js', dir), 'bare-sidecar', new URL('out/options', dir), {
        targetOptions: { format: 'bundle' }
      })
    ),
    /Unknown option 'format' for target 'bare-sidecar'/
  )
})

function appTarget(overrides = {}) {
  const { link = () => ({ source: null }), ...rest } = overrides

  return {
    name: 'app',
    isolation: 'thread',
    linked: 'app',
    hosts: ['ios-arm64', 'android-arm64'],
    languages: {
      javascript: {
        generate: () => ({ source: 'export {}\n' }),
        ...(link ? { link } : {})
      }
    },
    ...rest
  }
}

function link(dir, target, out, opts = {}) {
  return drain(
    stow.link([new URL('core.js', dir), new URL('push.js', dir)], target, new URL(out, dir), opts)
  )
}

async function drain(iterator) {
  const written = []

  for await (const artifact of iterator) written.push(artifact)

  return written
}

async function readModule(url) {
  try {
    return await fs.promises.readFile(fileURLToPath(url))
  } catch {
    return null
  }
}

function read(dir, file) {
  return fs.readFileSync(fileURLToPath(new URL(file, dir)), 'utf8')
}
