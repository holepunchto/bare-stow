const fs = require('fs')
const { fileURLToPath } = require('url')

// Remove what an earlier run wrote where this one writes, so that nothing this
// one leaves out is left behind.
module.exports = function clear(url) {
  return fs.promises.rm(fileURLToPath(url), { recursive: true, force: true })
}
