const unpack = require('bare-unpack')
const fs = require('bare-pack/fs')

// The assets of bundles linked by the application share one directory, named
// after the bundle that Bare Kit starts them as.
exports.app = 'bare-stow'

// Assets are laid out the way Bare Kit expects: the assets of `<name>.bundle`
// live in `<name>/`, listed in `<name>.assets` for platforms that extract them.
exports.unpack = async function (bundle, base, name, readModule) {
  const assets = []

  bundle = await unpack(bundle, { files: false, assets: true }, async (key) => {
    const relative = await exports.path(new URL('.' + key, base), readModule)

    assets.push({ path: relative, source: bundle.read(key) })

    return '/../' + name + '/' + relative
  })

  return { bundle, assets }
}

// Assets of dependencies keep their path from `node_modules`, and others their
// path within their package, so that every bundle places an asset alike.
exports.path = async function (url, readModule) {
  const dependency = exports.dependencyPath(url)

  if (dependency !== null) return dependency

  for (let dir = new URL('./', url); ; dir = new URL('../', dir)) {
    if ((await readModule(new URL('package.json', dir))) !== null) {
      return url.pathname.slice(dir.pathname.length)
    }

    if (dir.pathname === '/') throw new Error(`Asset '${url.href}' is not part of a package`)
  }
}

exports.dependencyPath = function dependencyPath(url) {
  const nm = url.pathname.indexOf('/node_modules/')

  return nm >= 0 ? url.pathname.slice(nm + 1) : null
}

exports.write = async function* (dir, name, assets) {
  assets = exports.sort(assets)

  for (const asset of assets) {
    const url = new URL(name + '/' + asset.path, dir)

    await fs.writeFile(url, asset.source)
    yield { url, type: 'asset' }
  }

  yield* exports.writeListing(
    new URL(name + '.assets', dir),
    assets.map((asset) => asset.path)
  )
}

// A listing names one file per line as `/<path>`, relative to the directory of
// the listing, for platforms that extract the files.
exports.writeListing = async function* (url, paths) {
  await fs.writeFile(url, paths.map((path) => '/' + decodeURIComponent(path) + '\n').join(''))
  yield { url, type: 'listing' }
}

exports.sort = function sort(files) {
  return [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}
