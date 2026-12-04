const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const shim = require('../lib/shim')
const vendor = require('../lib/vendor')
const rpcs = require('../lib/rpc')

const entry = pathToFileURL(path.join(__dirname, 'fixtures', 'app', 'entry.js'))
const server = new URL('__server__.cjs', entry)

test('shim', async (t) => {
  await vendor.load()

  const { url, modules } = shim(entry, 'process')

  t.is(url.href, new URL('__main__.cjs', entry).href)
  t.is(modules.size, 1)

  const [runtime, main] = imports(modules.get(url.href), url)

  await own(t, runtime, 'bare-stow-runtime/process')
  t.is(main, entry.href)
})

test('shim in a thread', async (t) => {
  await vendor.load()

  const { url, modules } = shim(entry, 'thread')

  await own(t, imports(modules.get(url.href), url)[0], 'bare-stow-runtime')
})

test('shim with server', async (t) => {
  await vendor.load()

  const { url, modules } = shim(entry, 'process', rpcs('bare-rpc'))

  const [runtime, ...rest] = imports(modules.get(url.href), url)

  await own(t, runtime, 'bare-stow-runtime/process')
  t.alike(rest, [server.href, entry.href])

  await own(t, imports(modules.get(server.href), server)[0], 'bare-rpc')
})

// The shims import the copies that `bare-stow` brings along, from a directory
// next to the entry wherever `bare-stow` is installed.
async function own(t, href, specifier) {
  const { readModule } = vendor.hooks({ readModule: () => null })

  t.ok(
    href.startsWith(new URL('node_modules/.bare-stow/', entry).href),
    `${specifier} is next to the entry`
  )
  t.alike(
    await readModule(new URL(href)),
    fs.readFileSync(require.resolve(specifier)),
    `${specifier} is our own`
  )
}

function imports(source, url) {
  return [...source.matchAll(/require\(("[^"]*")\)/g)].map(
    ([, specifier]) => new URL(JSON.parse(specifier), url).href
  )
}
