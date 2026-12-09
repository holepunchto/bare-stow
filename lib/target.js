const { registry, validateLanguages } = require('./provider')

const providers = {
  'bare-kit': () => require('./target/bare-kit'),
  'bare-sidecar': () => require('./target/bare-sidecar'),
  'bare-worker': () => require('./target/bare-worker')
}

const defaults = {
  packing: 'package',
  linked: false,
  offload: false,
  format: 'bundle',
  syntax: 'esnext',
  modules: 'esm'
}

const formats = ['bundle', 'bundle.cjs', 'bundle.mjs', 'bundle.json']

module.exports = registry('target', providers, function validate(target) {
  validateLanguages('Target', target?.languages)

  return target
})

// A target may resolve its profile from the language of the harness and the
// options given to both, such as hosts that differ between languages.
module.exports.profile = function profile(target, context) {
  const { isolation, packing, linked, offload, format, syntax, modules, hosts } = {
    ...defaults,
    ...target,
    ...(typeof target.resolve === 'function' ? target.resolve(context) : null)
  }

  if (isolation !== 'process' && isolation !== 'thread') {
    throw new Error("Target must provide an isolation of 'process' or 'thread'")
  }

  if (packing !== 'package' && packing !== 'app') {
    throw new Error("Target must provide a packing of 'package' or 'app'")
  }

  if (linked !== false && linked !== 'package' && linked !== 'app') {
    throw new Error("Target must provide a linked of false, 'package', or 'app'")
  }

  if (!formats.includes(format)) {
    throw new Error(`Target must provide a format of ${formats.map((f) => `'${f}'`).join(', ')}`)
  }

  if (!Array.isArray(hosts)) throw new Error('Target must provide a hosts array')

  return { name: target.name, isolation, packing, linked, offload, format, syntax, modules, hosts }
}
