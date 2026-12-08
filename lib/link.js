const fs = require('bare-pack/fs')
const assets = require('./assets')
const clear = require('./clear')
const graph = require('./graph')
const prepare = require('./prepare')

module.exports = async function* link(entries, target, out, opts = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("'entries' must be a non-empty array")
  }

  if (!out) throw new Error("'out' is required")

  const setup = await prepare(entries, target, opts)
  const { profile, language, harness, languageOptions, targetOptions, hosts } = setup
  const layout = language.layout(prepare.toURL(out, true), languageOptions)

  if (!profile.linked) throw new Error(`Target '${profile.name}' does not link addons`)

  if (typeof harness.link !== 'function') {
    throw new Error(
      `Target '${profile.name}' does not support linking for language '${language.name}'`
    )
  }

  if (!layout.addons) throw new Error(`Language '${language.name}' does not support linked addons`)

  const packages = new Map()
  const linked = new Map()

  // Each graph is packed and transformed as `stow()` does, so that the addons
  // and assets are those that its bundle loads.
  for (const entry of setup.entries) {
    const { bundle, readModule } = await setup.pack(entry)

    for (const url of await graph.addons(bundle, hosts, readModule)) {
      packages.set(url.href, url)
    }

    await collectAssets(bundle, readModule, linked)
  }

  const addons = []

  await clear(layout.addons)

  for await (const artifact of graph.link(
    [...packages.values()],
    layout.addons,
    setup.traversal,
    setup.hooks
  )) {
    addons.push(artifact.url)
    yield artifact
  }

  if (layout.resources) {
    await clear(new URL(assets.app + '/', layout.resources))
    await clear(new URL(assets.app + '.assets', layout.resources))
  }

  if (linked.size > 0) {
    if (!layout.resources) {
      throw new Error(`Language '${language.name}' does not support linked assets`)
    }

    yield* assets.write(layout.resources, assets.app, linked.values())
  }

  const generated = harness.link({ options: targetOptions, languageOptions })

  const files = []

  if (generated.source) {
    files.push({ url: layout.harness, type: 'module', source: generated.source })
  }

  files.push({
    url: layout.manifest,
    type: 'manifest',
    source: language.manifest({
      name: layout.name,
      dependencies: generated.dependencies || {},
      options: languageOptions,
      hosts,
      artifacts: [],
      addons: addons.map((url) => language.reference(layout.manifest, url))
    })
  })

  for (const file of files) {
    await fs.writeFile(file.url, file.source)
    yield { url: file.url, type: file.type }
  }
}

async function collectAssets(bundle, readModule, collected) {
  for (const key of bundle.assets) {
    const url = new URL(key)
    const relative = await assets.path(url, readModule)
    const source = bundle.read(key)
    const existing = collected.get(relative)

    if (existing && !existing.source.equals(source)) {
      throw new Error(`Assets '${existing.url.href}' and '${url.href}' both link as '${relative}'`)
    }

    collected.set(relative, { path: relative, url, source })
  }
}
