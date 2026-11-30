const { registry, options } = require('./provider')

const transformer = registry('transform', {}, function validate(transform) {
  if (!transform || typeof transform.transform !== 'function') {
    throw new Error('Transform must provide a transform() function')
  }

  return transform
})

// Options are given by the name of the transform, so that each of several
// transforms gets its own.
module.exports = function resolve(transforms = [], given = {}) {
  transforms = transforms.map((transform) => transformer(transform))

  const names = new Set(transforms.map((transform) => transform.name))

  for (const name of Object.keys(given)) {
    if (!names.has(name)) throw new Error(`Options given for unknown transform '${name}'`)
  }

  return transforms.map((transform) => ({
    transform,
    options: options(
      'transform',
      transform,
      Object.hasOwn(given, transform.name) ? given[transform.name] : undefined
    )
  }))
}

// Transforms run before lowering, so that what they write is lowered too.
module.exports.apply = async function apply(transforms, bundle, context) {
  for (const { transform, options } of transforms) {
    bundle = await transform.transform(bundle, { ...context, options })
  }

  return bundle
}
