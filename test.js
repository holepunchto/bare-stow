const os = require('os')
const path = require('path')
const fs = require('fs')
const { pathToFileURL, fileURLToPath } = require('url')
const test = require('brittle')
const Bundle = require('bare-bundle')
const stow = require('.')
const sidecar = require('bare-stow/target/bare-sidecar')
const javascript = require('bare-stow/language/javascript')

const fixtures = pathToFileURL(path.join(__dirname, 'test/fixtures') + '/')
const root = new URL('../../', fixtures)

require('./test/language')
require('./test/target')
require('./test/rpc')
require('./test/shim')
require('./test/kotlin')
require('./test/assets')
require('./test/link')
require('./test/python')
require('./test/swift')
require('./test/sidecar')
require('./test/worker')

test('stow writes the harness package and bundle', async (t) => {
  const dir = new URL('basic/', fixtures)

  t.alike(await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir)), [
    { url: new URL('out/javascript-sidecar/index.js', dir), type: 'harness' },
    { url: new URL('out/javascript-sidecar/index.d.ts', dir), type: 'types' },
    { url: new URL('out/javascript-sidecar/package.json', dir), type: 'manifest' },
    { url: new URL('out/javascript-sidecar/index.bundle', dir), type: 'bundle', base: dir },
    ...prebuilds(dir)
  ])
})

test('stow strips types from a TypeScript entry', async (t) => {
  const dir = new URL('typescript/', fixtures)

  t.alike(await artifacts(new URL('core.ts', dir), new URL('out/javascript-sidecar', dir)), [
    { url: new URL('out/javascript-sidecar/index.js', dir), type: 'harness' },
    { url: new URL('out/javascript-sidecar/index.d.ts', dir), type: 'types' },
    { url: new URL('out/javascript-sidecar/package.json', dir), type: 'manifest' },
    { url: new URL('out/javascript-sidecar/index.bundle', dir), type: 'bundle', base: root },
    ...prebuilds(dir)
  ])
})

test('stow generates an esm harness package by default', async (t) => {
  const dir = new URL('basic/', fixtures)

  await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir))

  t.ok(read(dir, 'out/javascript-sidecar/index.js').includes('export async function start'))
  t.ok(read(dir, 'out/javascript-sidecar/index.js').includes("import Sidecar from 'bare-sidecar'"))
  t.is(JSON.parse(read(dir, 'out/javascript-sidecar/package.json')).type, 'module')
})

test('stow generates a cjs harness package when asked to', async (t) => {
  const dir = new URL('basic/', fixtures)

  await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    languageOptions: { module: 'cjs' }
  })

  t.ok(read(dir, 'out/javascript-sidecar/index.js').includes('module.exports'))
  t.ok(
    read(dir, 'out/javascript-sidecar/index.js').includes("const Sidecar = require('bare-sidecar')")
  )
  t.is(JSON.parse(read(dir, 'out/javascript-sidecar/package.json')).type, 'commonjs')
})

test('stow lets a target pin options over those given', async (t) => {
  const dir = new URL('basic/', fixtures)

  const target = {
    ...sidecar,
    languages: {
      javascript: { ...sidecar.languages.javascript, languageOptions: { module: 'cjs' } }
    }
  }

  await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    target,
    languageOptions: { module: 'esm' }
  })

  t.ok(read(dir, 'out/javascript-sidecar/index.js').includes('module.exports'))
})

test('stow throws for unknown or invalid language options', async (t) => {
  const dir = new URL('basic/', fixtures)

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
      languageOptions: { flavor: 'vanilla' }
    }),
    /Unknown option 'flavor' for language 'javascript'/
  )

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
      languageOptions: { module: 'amd' }
    }),
    /Option 'module' must be one of esm, cjs, got 'amd'/
  )
})

test('stow throws for an output that is not a valid package name', async (t) => {
  const dir = new URL('basic/', fixtures)

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/Javascript-Sidecar', dir)),
    /'Javascript-Sidecar' is not a valid package name/
  )
})

test('stow declares the dependencies of the generated modules', async (t) => {
  const dir = new URL('basic/', fixtures)

  await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    client: 'bare-rpc',
    server: 'bare-rpc'
  })

  t.alike(JSON.parse(read(dir, 'out/javascript-sidecar/package.json')), {
    name: 'javascript-sidecar',
    private: true,
    type: 'module',
    exports: {
      '.': {
        types: './index.d.ts',
        default: './index.js'
      }
    },
    dependencies: {
      'bare-sidecar': '^1.0.0',
      'bare-stow-host': '^0.2.0',
      'bare-rpc': '^2.1.0'
    }
  })
})

test('stow writes the rpc client next to the harness', async (t) => {
  const dir = new URL('basic/', fixtures)

  const written = await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    client: 'bare-rpc',
    server: 'bare-rpc'
  })

  t.alike(written.slice(0, 6), [
    { url: new URL('out/javascript-sidecar/index.js', dir), type: 'harness' },
    { url: new URL('out/javascript-sidecar/index.d.ts', dir), type: 'types' },
    { url: new URL('out/javascript-sidecar/client.js', dir), type: 'client' },
    { url: new URL('out/javascript-sidecar/client.d.ts', dir), type: 'types' },
    { url: new URL('out/javascript-sidecar/package.json', dir), type: 'manifest' },
    { url: new URL('out/javascript-sidecar/index.bundle', dir), type: 'bundle', base: dir }
  ])

  t.ok(
    read(dir, 'out/javascript-sidecar/index.js').includes('import * as client from "./client.js"')
  )
})

test('stow throws without target', async (t) => {
  await t.exception(async () => {
    for await (const _ of stow(
      new URL('basic/core.js', fixtures),
      undefined,
      new URL('basic/out/javascript-sidecar', fixtures)
    )) {
      //
    }
  }, /'target' is required/)
})

test('stow throws without out', async (t) => {
  await t.exception(async () => {
    for await (const _ of stow(new URL('basic/core.js', fixtures), 'bare-sidecar')) {
      //
    }
  }, /'out' is required/)
})

test('stow accepts a subset of target hosts', async (t) => {
  const dir = new URL('basic/', fixtures)

  const written = await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    hosts: ['darwin-arm64']
  })

  t.alike(written.slice(4), prebuilds(dir, ['darwin-arm64']))
})

test('stow reads and resolves modules through the given functions', async (t) => {
  const source = 'module.exports = function start() {}\n'

  t.is(await stowVirtual(source, { compress: false }), source)
})

test('stow aliases extensions as given', async (t) => {
  const dir = new URL('basic/', fixtures)
  const entry = new URL('virtual.mjs', dir)
  const source = 'module.exports = function start() {}\n'

  await artifacts(entry, new URL('out/javascript-sidecar', dir), {
    readModule: (url) => (url.href === entry.href ? source : readModule(url)),
    resolveModule: (url) => url,
    aliases: { '.mjs': '.js' },
    compress: false
  })

  const bundle = Bundle.from(
    fs.readFileSync(fileURLToPath(new URL('out/javascript-sidecar/index.bundle', dir)))
  )

  t.is(bundle.read('/virtual.js').toString(), source)
})

test('stow compresses the bundle', async (t) => {
  const source = '// A comment.\nmodule.exports = function start() {}\n'

  t.absent((await stowVirtual(source)).includes('A comment'))
})

test('stow lowers the syntax of the bundle to that of the target', async (t) => {
  const source = 'module.exports = (a, b) => a ?? b\n'

  t.ok((await stowVirtual(source)).includes('??'))
  t.absent((await stowVirtual(source, { target: { ...sidecar, syntax: 'es2019' } })).includes('??'))
})

test('stow converts the modules of the bundle to the format of the target', async (t) => {
  const source = "module.exports = () => import('bare-stow-runtime')\n"

  t.ok((await stowVirtual(source)).includes('import('))
  t.absent(
    (await stowVirtual(source, { target: { ...sidecar, modules: 'cjs' } })).includes('import(')
  )
})

test('stow applies transforms in order before lowering and compressing the bundle', async (t) => {
  const contexts = []

  const append = (name, source) => ({
    name,
    transform(bundle, context) {
      contexts.push(context)

      for (const key of bundle.keys()) {
        if (key.endsWith('/virtual.js')) bundle.write(key, bundle.read(key) + source)
      }

      return bundle
    }
  })

  const output = await stowVirtual('module.exports = function start() {}\n', {
    target: { ...sidecar, syntax: 'es2019' },
    transforms: [
      append('first', '// A comment.\nmodule.exports.first = (a, b) => a ?? b\n'),
      append('second', 'module.exports.second = module.exports.first\n')
    ]
  })

  t.ok(output.includes('.second=') && output.indexOf('.first=') < output.indexOf('.second='))
  t.absent(output.includes('??'))
  t.absent(output.includes('A comment'))
  t.alike(contexts[0], {
    target: 'bare-sidecar',
    language: 'javascript',
    languageOptions: { module: 'esm' },
    targetOptions: {},
    hosts: sidecar.hosts,
    options: {}
  })
})

test('stow passes each transform the options given for it', async (t) => {
  const source = 'module.exports = function start() {}\n'

  const banner = {
    name: 'banner',
    options({ text = 'default', ...unknown }) {
      for (const option of Object.keys(unknown)) throw new Error(`Unknown option '${option}'`)

      return { text }
    },
    transform(bundle, { options }) {
      for (const key of bundle.keys()) {
        if (key.endsWith('/virtual.js')) {
          bundle.write(key, bundle.read(key) + `module.exports.text = '${options.text}'\n`)
        }
      }

      return bundle
    }
  }

  const empty = { name: 'empty', transform: (bundle) => bundle }

  t.ok(
    (
      await stowVirtual(source, {
        transforms: [banner, empty],
        transformOptions: { banner: { text: 'given' } }
      })
    ).includes('given')
  )

  t.ok((await stowVirtual(source, { transforms: [banner] })).includes('default'))

  await t.exception(
    stowVirtual(source, { transforms: [banner], transformOptions: { other: {} } }),
    /Options given for unknown transform 'other'/
  )

  await t.exception(
    stowVirtual(source, { transforms: [banner], transformOptions: { banner: { size: 1 } } }),
    /Unknown option 'size'/
  )

  await t.exception(
    stowVirtual(source, { transforms: [empty], transformOptions: { empty: { size: 1 } } }),
    /Unknown option 'size' for transform 'empty'/
  )
})

test('stow throws for transforms that are not transform objects', async (t) => {
  const source = 'module.exports = function start() {}\n'

  await t.exception(stowVirtual(source, { transforms: ['empty'] }), /Unknown transform 'empty'/)
  await t.exception(
    stowVirtual(source, { transforms: [{ name: 'broken' }] }),
    /Transform must provide a transform\(\) function/
  )
})

test('stow lists the assets of packages through the given function', async (t) => {
  const dir = new URL('reroot/app/', fixtures)

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
      async *listPrefix() {}
    }),
    /ASSET_NOT_FOUND/
  )
})

test('stow defaults base to the closest directory containing every module', async (t) => {
  const dir = new URL('reroot/app/', fixtures)

  t.alike(await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir)), [
    { url: new URL('out/javascript-sidecar/index.js', dir), type: 'harness' },
    { url: new URL('out/javascript-sidecar/index.d.ts', dir), type: 'types' },
    { url: new URL('out/javascript-sidecar/package.json', dir), type: 'manifest' },
    {
      url: new URL('out/javascript-sidecar/index.bundle', dir),
      type: 'bundle',
      base: new URL('../', dir)
    },
    ...prebuilds(dir),
    {
      url: new URL('out/javascript-sidecar/index.bundle.d/node_modules/dummy/asset.txt', dir),
      type: 'offloaded'
    }
  ])

  const bundle = Bundle.from(
    fs.readFileSync(fileURLToPath(new URL('out/javascript-sidecar/index.bundle', dir)))
  )

  const resolutions = Object.values(bundle.resolutions).flatMap((imports) => Object.values(imports))

  t.ok(
    resolutions.some((value) =>
      JSON.stringify(value).includes('/../index.bundle.d/node_modules/dummy/asset.txt')
    ),
    'the offloaded asset resolves into the directory of the bundle'
  )
})

test('stow keeps the modules it brings along in the base of an entry outside of its own directory', async (t) => {
  const dir = await fs.promises.realpath(
    await fs.promises.mkdtemp(path.join(os.tmpdir(), 'bare-stow-'))
  )

  t.teardown(() => fs.promises.rm(dir, { recursive: true, force: true }))

  await fs.promises.writeFile(path.join(dir, 'core.js'), 'module.exports = function start() {}\n')

  const written = await artifacts(path.join(dir, 'core.js'), path.join(dir, 'out'), {
    server: 'bare-rpc'
  })

  t.is(
    written.find((artifact) => artifact.type === 'bundle').base.href,
    pathToFileURL(dir + '/').href
  )
})

test('stow throws when base does not contain every module', async (t) => {
  const base = new URL('reroot/app/', fixtures)

  await t.exception(
    artifacts(new URL('core.js', base), new URL('out/javascript-sidecar', base), { base }),
    /is outside base/
  )
})

test('stow accepts a language provider object', async (t) => {
  const dir = new URL('basic/', fixtures)

  const written = await artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
    language: { ...javascript }
  })

  t.alike(written.slice(0, 2), [
    { url: new URL('out/javascript-sidecar/index.js', dir), type: 'harness' },
    { url: new URL('out/javascript-sidecar/index.d.ts', dir), type: 'types' }
  ])
})

test('stow throws for a language the target does not support', async (t) => {
  const dir = new URL('basic/', fixtures)

  const language = { ...javascript, name: 'other' }

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), { language }),
    /Target 'bare-sidecar' does not support language 'other'/
  )
})

test('stow throws for a language the rpc client does not support', async (t) => {
  const dir = new URL('basic/', fixtures)

  const language = { ...javascript, name: 'other' }

  const target = { ...sidecar, languages: { other: sidecar.languages.javascript } }

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
      target,
      language,
      client: 'bare-rpc'
    }),
    /RPC library 'bare-rpc' does not support language 'other'/
  )
})

test('stow throws for a linked target in a language without addons', async (t) => {
  const dir = new URL('basic/', fixtures)

  const target = { ...sidecar, linked: 'package' }

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), { target }),
    /Language 'javascript' does not support linked addons/
  )
})

test('stow throws for host not supported by target', async (t) => {
  const dir = new URL('basic/', fixtures)

  await t.exception(
    artifacts(new URL('core.js', dir), new URL('out/javascript-sidecar', dir), {
      hosts: ['ios-arm64']
    }),
    /Host 'ios-arm64' is not supported by target 'bare-sidecar'/
  )
})

test('stow accepts paths for the entry, base, and output', async (t) => {
  const dir = path.join(__dirname, 'test/fixtures/basic')

  const written = await artifacts(
    path.join(dir, 'core.js'),
    path.join(dir, 'out/javascript-sidecar-paths'),
    { base: __dirname }
  )

  const { url, type, base } = written[3]

  t.is(url.href, pathToFileURL(path.join(dir, 'out/javascript-sidecar-paths/index.bundle')).href)
  t.is(type, 'bundle')
  t.is(base.href, root.href)
})

test('bundle leaves out the shim, so that main is the entry', async (t) => {
  const { bundle, base, files } = await stow.bundle(
    new URL('basic/core.js', fixtures),
    'bare-sidecar'
  )

  t.is(base.href, new URL('basic/', fixtures).href)
  t.is(bundle.main, '/core.js')
  t.absent([...bundle.keys()].some((key) => key.endsWith('__main__.cjs')))
  t.alike(files, [])
})

test('bundle lowers the bundle as stow does', async (t) => {
  const { bundle } = await stow.bundle(new URL('esm/core.js', fixtures), 'bare-kit', {
    language: 'swift',
    targetOptions: { engine: 'javascriptcore' },
    compress: false
  })

  const source = bundle.read(bundle.main).toString()

  t.absent(source.includes('export default'))
  t.ok(source.includes('Object.defineProperty(exports'))
})

test('bundle returns the addons it offloads, next to the bundle', async (t) => {
  const { bundle, files } = await stow.bundle(new URL('linked/core.js', fixtures), 'bare-sidecar', {
    hosts: ['darwin-arm64'],
    name: 'core'
  })

  const addon = 'core.bundle.d/node_modules/bare-hrtime/prebuilds/darwin-arm64/bare-hrtime.bare'

  t.alike(
    files.map((file) => file.path),
    [addon]
  )
  t.ok(JSON.stringify(bundle.resolutions).includes('/../' + addon))
})

async function artifacts(entry, out, opts = {}) {
  const { target = 'bare-sidecar', ...rest } = opts

  const written = []

  for await (const artifact of stow(entry, target, out, rest)) {
    written.push(artifact)
  }

  return written
}

async function stowVirtual(source, opts = {}) {
  const dir = new URL('basic/', fixtures)
  const entry = new URL('virtual.js', dir)

  await artifacts(entry, new URL('out/javascript-sidecar', dir), {
    readModule: (url) => (url.href === entry.href ? source : readModule(url)),
    resolveModule: (url) => url,
    ...opts
  })

  const bundle = Bundle.from(
    fs.readFileSync(fileURLToPath(new URL('out/javascript-sidecar/index.bundle', dir)))
  )

  const key = [...bundle.keys()].find((key) => key.endsWith('/virtual.js'))

  return bundle.read(key).toString()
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

// The `bare-signals` addon of the shim runtime is offloaded alongside every
// bundle.
function prebuilds(dir, hosts = sidecar.hosts) {
  return hosts.map((host) => ({
    url: new URL(
      `out/javascript-sidecar/index.bundle.d/node_modules/.bare-stow/node_modules/bare-signals/prebuilds/${host}/bare-signals.bare`,
      dir
    ),
    type: 'offloaded'
  }))
}
