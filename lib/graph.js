const { fileURLToPath, pathToFileURL } = require('url')
const bareLink = require('bare-link')
const strip = require('bare-type-stripper')
const { linked } = require('bare-addon-resolve')

exports.readModule = function readModule(modules, read) {
  return async function (url) {
    if (modules.has(url.href)) return modules.get(url.href)

    const source = await read(url)

    if (source === null) return null

    if (/\.(c|m)?ts$/.test(url.pathname)) return strip(source)

    return source
  }
}

// A linked addon is named after its package, so the packages of the modules of
// the bundle are matched against the names that they link as on the hosts.
exports.addons = async function addons(bundle, hosts, readModule) {
  const remaining = new Set(bundle.addons.filter((href) => href.startsWith('linked:')))
  const packages = new Set()

  for (const imports of Object.values(bundle.resolutions)) {
    if (typeof imports['#package'] === 'string') packages.add(imports['#package'])
  }

  const dirs = []

  // The resolutions are ordered as the traversal finished them, which varies
  // between runs, so the addons are ordered by package instead.
  for (const href of [...packages].sort()) {
    const url = new URL(href)
    const pkg = parse(await readModule(url))

    if (pkg?.addon !== true) continue

    const name = pkg.name.replace(/\//g, '__').replace(/^@/, '')

    let found = false

    for (const candidate of names(name, pkg.version ?? null, hosts)) {
      if (remaining.delete(candidate)) found = true
    }

    if (found) dirs.push(new URL('./', url))
  }

  const [missing] = remaining

  if (missing) throw new Error(`Cannot find the package of addon '${missing}'`)

  return dirs
}

function names(name, version, hosts) {
  const result = []
  const generator = linked(name, version, { hosts })

  for (let next = generator.next(); next.done !== true; next = generator.next(false)) {
    if (next.value.resolution) result.push(next.value.resolution.href)
  }

  return result
}

function parse(source) {
  if (source === null) return null

  try {
    return JSON.parse(source.toString())
  } catch {
    return null
  }
}

// The layout must not depend on the hosts, as Swift packages only accept
// XCFrameworks.
exports.link = async function* link(packages, dir, traversal, hooks) {
  for await (const resource of bareLink.packages(
    packages.map((url) => fileURLToPath(url)),
    {
      ...traversal,
      out: fileURLToPath(dir),
      xcframework: true,
      ...hooks
    }
  )) {
    yield { url: pathToFileURL(resource.path), type: 'addon' }
  }
}
