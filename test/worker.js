const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const test = require('brittle')
const { isBare } = require('which-runtime')
const stow = require('..')

const fixtures = pathToFileURL(path.join(__dirname, 'fixtures') + '/')

// `bare-worker` runs the bundle on a Bare thread, so the harness can only be
// started under Bare.
const opts = { skip: !isBare }

for (const packing of ['package', 'app']) {
  test(`worker harness echoes user data, packing ${packing}`, opts, async (t) => {
    const harness = await bundle('echo', { packing })
    const { ipc } = await harness.start()

    const echo = new Promise((resolve) => ipc.once('data', resolve))

    ipc.write(Buffer.from('hello'))

    t.alike(await echo, Buffer.from('hello'))

    const code = await ipc.terminate()

    t.is(code, 0)
  })

  test(`worker harness preserves write order, packing ${packing}`, opts, async (t) => {
    const harness = await bundle('echo', { packing })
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

  test(`worker harness rejects start when ready times out, packing ${packing}`, opts, async (t) => {
    const harness = await bundle('hang', { packing })

    await t.exception(harness.start({ timeout: 100 }))
  })

  test(
    `worker harness kills on terminate when stop never finishes, packing ${packing}`,
    opts,
    async (t) => {
      const harness = await bundle('stall', { packing })
      const { ipc } = await harness.start({ grace: 100 })

      t.is(await ipc.terminate(), undefined)
    }
  )

  test(
    `worker harness kills on destroy when stop never finishes, packing ${packing}`,
    opts,
    async (t) => {
      t.plan(1)

      const harness = await bundle('stall', { packing })
      const { ipc } = await harness.start({ grace: 100 })

      ipc.on('close', () => t.pass('closed'))
      ipc.destroy()
    }
  )

  test(`worker harness closes after the worker exits, packing ${packing}`, opts, async (t) => {
    t.plan(2)

    const harness = await bundle('echo', { packing })
    const { ipc } = await harness.start()

    ipc.on('close', () => t.pass('closed'))

    t.is(await ipc.terminate(), 0)
  })

  test(`worker harness round-trips rpc requests, packing ${packing}`, opts, async (t) => {
    const harness = await bundle('rpc', { packing, client: 'bare-rpc', server: 'bare-rpc' })
    const { ipc, rpc } = await harness.start()

    const req = rpc.request(1)

    req.send(Buffer.from('ping'))

    t.alike(await req.reply(), Buffer.from('ping'))

    await ipc.terminate()
  })

  test(`worker harness round-trips typed rpc requests, packing ${packing}`, opts, async (t) => {
    const harness = await bundle('rpc-schema', {
      packing,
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
}

test('worker harness packed by the app boots the entry from a shim', async (t) => {
  const dir = new URL('rpc/', fixtures)
  const out = new URL('out/javascript-worker-unpacked/', dir)
  const rpc = { client: 'bare-rpc', server: 'bare-rpc' }

  await written(stow(new URL('core.js', dir), 'bare-worker', out, rpc))

  t.ok(fs.existsSync(new URL('index.bundle', out)), 'packed by the package first')

  const artifacts = await written(
    stow(new URL('core.js', dir), 'bare-worker', out, { ...rpc, targetOptions: { packing: 'app' } })
  )

  t.alike(
    artifacts.map(({ url, type }) => [url.href.slice(out.href.length), type]),
    [
      ['index.js', 'harness'],
      ['index.d.ts', 'types'],
      ['client.js', 'client'],
      ['client.d.ts', 'types'],
      ['server.cjs', 'shim'],
      ['main.cjs', 'shim'],
      ['package.json', 'manifest']
    ]
  )

  t.absent(fs.existsSync(new URL('index.bundle', out)), 'the earlier bundle is removed')
  t.alike(Object.keys(JSON.parse(fs.readFileSync(new URL('package.json', out))).dependencies), [
    'bare-worker',
    'bare-stow-host',
    'bare-rpc',
    'bare-stow-runtime'
  ])
})

test('worker harness packed by the app takes no transforms', async (t) => {
  const dir = new URL('echo/', fixtures)

  await t.exception(
    written(
      stow(new URL('core.js', dir), 'bare-worker', new URL('out/javascript-worker-app/', dir), {
        targetOptions: { packing: 'app' },
        transforms: [{ name: 'noop', transform: (bundle) => bundle }]
      })
    ),
    /takes no transforms/
  )
})

async function written(artifacts) {
  const result = []

  for await (const artifact of artifacts) result.push(artifact)

  return result
}

async function bundle(name, { packing, ...rpc }) {
  const dir = new URL(name + '/', fixtures)
  const entry = new URL('core.js', dir)
  const out = new URL(`out/javascript-worker-${packing}/`, dir)

  for await (const _ of stow(entry, 'bare-worker', out, {
    ...rpc,
    targetOptions: { packing }
  })) {
    //
  }

  return import(new URL('index.js', out).href)
}
