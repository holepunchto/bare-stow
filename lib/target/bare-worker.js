const harness = require('./javascript')

exports.name = 'bare-worker'
exports.isolation = 'thread'
exports.offload = true
exports.hosts = [
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'win32-arm64',
  'win32-x64'
]

// A host that packs itself, such as an app built with Bark, packs the entry
// along with the rest of its modules and links its addons for whatever hosts it
// is built for, mobile ones included.
exports.resolve = function resolve({ options }) {
  if (options.packing === 'package') return null

  return { packing: 'app', hosts: [...exports.hosts, ...mobile] }
}

exports.options = function options(given = {}) {
  const { packing = 'package', ...unknown } = given

  for (const option of Object.keys(unknown)) {
    throw new Error(`Unknown option '${option}' for target 'bare-worker'`)
  }

  if (packing !== 'package' && packing !== 'app') {
    throw new Error(`Option 'packing' must be 'package' or 'app', got '${packing}'`)
  }

  return { packing }
}

const mobile = [
  'android-arm',
  'android-arm64',
  'android-ia32',
  'android-x64',
  'ios-arm64',
  'ios-arm64-simulator',
  'ios-x64-simulator'
]

exports.languages = {
  javascript: {
    generate(context) {
      return harness(context, {
        name: 'bare-worker',
        version: '^4.5.3',
        binding: 'Worker',
        handle: 'worker',
        spawn: 'new Worker(bundle, opts)',
        connect: `\
const ipc = stow.wrap(worker.IPC, { kill: () => worker.terminate(), timeout, grace })

worker.IPC.on('end', () => worker.IPC.destroy())

worker.on('exit', (code) => ipc.exited(code))`,
        types: "import('bare-worker').WorkerOptions"
      })
    }
  }
}
