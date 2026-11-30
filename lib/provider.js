exports.registry = function registry(kind, providers, validate) {
  function provider(name) {
    if (typeof name !== 'string') return validate(name)

    if (!Object.hasOwn(providers, name)) throw new Error(`Unknown ${kind} '${name}'`)

    return providers[name]()
  }

  provider.names = Object.keys(providers)

  return provider
}

exports.validateLanguages = function validateLanguages(kind, languages) {
  if (typeof languages !== 'object' || languages === null) {
    throw new Error(`${kind} must provide a languages object`)
  }

  for (const [name, entry] of Object.entries(languages)) {
    if (!entry || typeof entry.generate !== 'function') {
      throw new Error(`${kind} must provide a generate() function for language '${name}'`)
    }
  }
}

exports.select = function select(kind, provider, language) {
  if (!Object.hasOwn(provider.languages, language)) {
    throw new Error(`${kind} '${provider.name}' does not support language '${language}'`)
  }

  return provider.languages[language]
}

exports.options = function options(kind, provider, given = {}) {
  if (typeof given !== 'object' || given === null) {
    throw new Error(`Options for ${kind} '${provider.name}' must be an object`)
  }

  if (typeof provider.options === 'function') return provider.options(given)

  for (const option of Object.keys(given)) {
    throw new Error(`Unknown option '${option}' for ${kind} '${provider.name}'`)
  }

  return {}
}
