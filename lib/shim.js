const javascript = require('./language/javascript')
const vendor = require('./vendor')
const { select } = require('./provider')
const pkg = require('../package.json')

// The bundle runs in Bare, so its side of every provider is JavaScript. The
// shims are CommonJS, which loads in any graph, such as one whose ES modules are
// converted to CommonJS, and load the entry with `require()` rather than
// `import()` for engines without ES module support.
module.exports = exports = function shim(entry, isolation, server = null, options = {}) {
  const dir = new URL('./', entry)

  return generate(entry, isolation, server, options, {
    url: new URL('__main__.cjs', dir),
    serverURL: new URL('__server__.cjs', dir),
    vendored: true
  })
}

// The shim of an entry that the host packs along with the rest of its modules,
// written into the harness package in `dir`. As `bare-stow` packs nothing, it
// imports the modules it needs as dependencies of the package.
exports.unpacked = function unpacked(entry, isolation, server, options, dir) {
  return generate(entry, isolation, server, options, {
    url: new URL('main.cjs', dir),
    serverURL: new URL('server.cjs', dir),
    vendored: false
  })
}

function generate(entry, isolation, server, options, { url, serverURL, vendored }) {
  if (server) server = select('RPC library', server, javascript.name)

  const specifier = isolation === 'process' ? 'bare-stow-runtime/process' : 'bare-stow-runtime'
  const runtime = vendored ? vendor.reference(url, specifier) : specifier

  const modules = new Map()
  const dependencies = { 'bare-stow-runtime': pkg.dependencies['bare-stow-runtime'] }

  if (server) {
    const generated = server.generate({
      role: 'server',
      url: vendored ? serverURL : null,
      languageOptions: { module: 'cjs' },
      options
    })

    modules.set(serverURL.href, generated.source)

    Object.assign(dependencies, generated.dependencies)
  }

  modules.set(
    url.href,
    `\
const runtime = require(${JSON.stringify(runtime)})
${server ? `const server = require(${JSON.stringify(javascript.reference(url, serverURL))})\n` : ''}
const ipc = runtime.attach(Bare.IPC)
${server ? '\nconst rpc = server.attach(ipc)\n' : ''}
ipc.run(() => require(${JSON.stringify(javascript.reference(url, entry))}), ${server ? '{ ipc, rpc }' : '{ ipc }'})
`
  )

  return { url, modules, dependencies }
}
