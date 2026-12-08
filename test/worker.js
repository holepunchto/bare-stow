const path = require('path')
const { pathToFileURL } = require('url')
const test = require('brittle')
const { isBare } = require('which-runtime')
const stow = require('..')

const fixtures = pathToFileURL(path.join(__dirname, 'fixtures') + '/')

// `bare-worker` runs the bundle on a Bare thread, so the harness can only be
// started under Bare.
const opts = { skip: !isBare }

test('worker harness echoes user data', opts, async (t) => {
  const harness = await bundle('echo')
  const { ipc } = await harness.start()

  const echo = new Promise((resolve) => ipc.once('data', resolve))

  ipc.write(Buffer.from('hello'))

  t.alike(await echo, Buffer.from('hello'))

  const code = await ipc.terminate()

  t.is(code, 0)
})

test('worker harness preserves write order', opts, async (t) => {
  const harness = await bundle('echo')
  const { ipc } = await harness.start()

  const received = []
  const done = new Promise((resolve) => {
    ipc.on('data', (chunk) => {
      received.push(chunk.toString())
      if (received.length === 3) resolve()
    })
  })

  ipc.write(Buffer.from('one'))
  ipc.write(Buffer.from('two'))
  ipc.write(Buffer.from('three'))

  await done

  t.alike(received, ['one', 'two', 'three'])

  await ipc.terminate()
})

test('worker harness rejects start when ready times out', opts, async (t) => {
  const harness = await bundle('hang')

  await t.exception(harness.start({ timeout: 100 }))
})

test('worker harness kills on terminate when stop never finishes', opts, async (t) => {
  const harness = await bundle('stall')
  const { ipc } = await harness.start({ grace: 100 })

  t.is(await ipc.terminate(), undefined)
})

test('worker harness kills on destroy when stop never finishes', opts, async (t) => {
  t.plan(1)

  const harness = await bundle('stall')
  const { ipc } = await harness.start({ grace: 100 })

  ipc.on('close', () => t.pass('closed'))
  ipc.destroy()
})

test('worker harness closes after the worker exits', opts, async (t) => {
  t.plan(2)

  const harness = await bundle('echo')
  const { ipc } = await harness.start()

  ipc.on('close', () => t.pass('closed'))

  t.is(await ipc.terminate(), 0)
})

test('worker harness round-trips rpc requests', opts, async (t) => {
  const harness = await bundle('rpc', { client: 'bare-rpc', server: 'bare-rpc' })
  const { ipc, rpc } = await harness.start()

  const req = rpc.request(1)

  req.send(Buffer.from('ping'))

  t.alike(await req.reply(), Buffer.from('ping'))

  await ipc.terminate()
})

test('worker harness round-trips typed rpc requests', opts, async (t) => {
  const harness = await bundle('rpc-schema', {
    client: 'bare-rpc-schema',
    server: 'bare-rpc-schema',
    rpcOptions: { schema: new URL('rpc-schema/schema.js', fixtures) }
  })

  const { ipc, rpc } = await harness.start({ handlers: { whoami: () => 'Ada' } })

  const greetings = []

  for await (const greeting of rpc.greet({ name: 'Ada', times: 2 })) greetings.push(greeting)

  t.alike(greetings, ['Hello, Ada', 'Hello, Ada'])
  t.is(await rpc.hello(), 'Hello, Ada')

  await ipc.terminate()
})

async function bundle(name, rpc) {
  const dir = new URL(name + '/', fixtures)
  const entry = new URL('core.js', dir)
  const out = new URL('out/javascript-worker/', dir)

  for await (const _ of stow(entry, 'bare-worker', out, rpc)) {
    //
  }

  return import(new URL('index.js', out).href)
}
