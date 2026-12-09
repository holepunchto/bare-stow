# bare-stow

Module bundling and harness generation for Bare. `bare-stow` packs a module graph into a bundle with <https://github.com/holepunchto/bare-pack> and generates a harness package that boots the bundle from a host application written in JavaScript, Kotlin, Python, or Swift.

```
npm i [-g] bare-stow
```

## Usage

The entry module exports a `start()` function that receives `{ ipc }`, with the IPC stream, and an optional `ready` callback. It may return a function to run before the bundle exits:

```js
module.exports = async function start({ ipc }, ready) {
  ipc.on('data', (data) => {
    // Handle messages from the host.
  })

  // Signal readiness early. Otherwise, it's signaled when `start()` resolves.
  ready()

  return async function stop() {
    // Clean up before the bundle exits.
  }
}
```

If a `server` is requested, `start()` also receives `rpc`, bound to the IPC stream. Its handlers are registered in `start()`, before the bundle signals ready:

```js
module.exports = function start({ rpc }) {
  rpc.respond(1, (req, data) => data)
}
```

Stow it for a target:

```js
const stow = require('bare-stow')

for await (const artifact of stow('./core.js', 'bare-sidecar', './core-harness')) {
  console.log(artifact.type, artifact.url.href)
}
```

Or from the command line:

```console
$ bare-stow pack --target bare-sidecar --out ./core-harness ./core.js
```

The entry and `out` are paths, `file:` URL strings, or URLs. This writes a package to `out` with the harness, the bundle, and a manifest declaring the dependencies of the harness. `stow()` yields each file once written, with its `type`, such as `'harness'` or `'bundle'`, and the bundle along with its `base`, the directory that its modules are named relative to. It's the `base` option if given, and otherwise the closest directory containing every module. Add the package as a dependency of the host and boot the bundle with `start()`, which resolves once the bundle is ready:

```js
import * as harness from 'core-harness'

const { ipc } = await harness.start()

ipc.write(Buffer.from('hello from the host'))

// Request a graceful shutdown, which resolves with the exit code.
const code = await ipc.terminate()
```

The bundle imports `bare-stow-runtime`, and the RPC library if a `server` is requested. `bare-stow` brings along `bare-stow-runtime`, `bare-rpc` and `compact-encoding`, so the package containing the entry needn't depend on them. Another RPC library must be a dependency of that package. Wherever `bare-stow` is installed, the modules it brings along appear in the bundle in `node_modules/.bare-stow` next to the entry, so that the bundle holds no paths from outside the app. `bare-rpc` gives handlers the `signal` that aborts when the peer cancels a request.

`start()` accepts `timeout`, how long to wait in milliseconds for the bundle to signal ready, and `grace`, how long a terminating bundle gets to run `stop()` and exit before it's killed. `timeout` defaults to waiting indefinitely and `grace` to 5 seconds. If the host goes away without terminating a sidecar, the sidecar exits as soon as its IPC closes, without waiting for `stop()`. Only the part of `stop()` that runs before its first `await` is sure to finish, so a sidecar can't be left running without a host. On Windows, a sidecar is killed along with its host, so `stop()` only runs when the host terminates it.

For `bare-sidecar` and `bare-worker`, the harness also exports `connect()`, which takes a sidecar or worker that the host started itself, such as one running a development entry with arguments, and resolves like `start()`. It accepts the same options, except those of the sidecar or worker. As the entry doesn't go through `stow()`, it attaches to the IPC itself, as described in <https://github.com/holepunchto/bare-stow-runtime>:

```js
const runtime = require('bare-stow-runtime/process')

const ipc = runtime.attach(Bare.IPC)

ipc.run(() => require('./core.js'), { ipc })
```

```js
const sidecar = new Sidecar('./dev.js', ['--verbose'])

const { ipc } = await harness.connect(sidecar)
```

The modules of the bundle are compressed with <https://github.com/holepunchto/bare-bundle-compress>. Pass `compress: false`, or `--no-compress` on the command line, to leave them as written. For targets whose JavaScript engine doesn't support the newest syntax or ES modules, such as `bare-kit` with an engine other than V8, they're also lowered with <https://github.com/holepunchto/bare-bundle-lower>, which converts ES modules to CommonJS for engines without them. A converted `import()` in a CommonJS module loads the same module as before, so stowing fails if the module also loads the same specifier with `require()` and the two resolve to different modules, such as the ES module and CommonJS builds of a package. Load the package one way in that module to fix it.

To transform the bundle in other ways, pass `transforms`, or `--transform` on the command line. A transform is an object with a `name` and a `transform(bundle, context)` function, which returns the transformed bundle or a promise of it. The transforms run in order, after the module graph is packed and before its modules are lowered and compressed, so whatever they write is lowered and compressed too. The modules are still named by their absolute URLs. `context` holds the names of the `target` and `language`, the resolved `languageOptions` and `targetOptions`, the `hosts` of the bundle, and the `options` of the transform. Options for transforms are given as `transformOptions`, keyed by the name of each transform, such as `{ banner: { text: 'hello' } }`. A transform resolves them with its `options(given)` function, and without one it accepts no options. Linked addons and assets are those that the transformed bundle loads, so pass `link()` the same transforms as `stow()`.

```js
const transform = {
  name: 'banner',
  transform(bundle, context) {
    for (const key of bundle.keys()) {
      bundle.write(key, `// Stowed for ${context.target}\n` + bundle.read(key))
    }

    return bundle
  }
}

for await (const artifact of stow(entry, 'bare-sidecar', out, { transforms: [transform] })) {
  // ...
}
```

`stow()` and `link()` read the module graph from disk by default. To read it from elsewhere, such as modules that aren't written to disk, pass `readModule`, `listPrefix`, and `resolveModule`. Generated files are still written to disk. A `readModule` that changes the type of a module also passes `aliases`, as for <https://github.com/holepunchto/bare-pack>, such as `{ '.mjs': '.js' }` to have ES modules converted to CommonJS loaded as such. They're merged over the aliases that `bare-stow` uses for TypeScript. Of the other options of `bare-pack`, `stow()` and `link()` take `builtins`, `imports`, and `defer`.

## Bundling

`stow.bundle()` bundles the module graph as `stow()` would for a target, packed, transformed, lowered, and compressed alike, but without the shim that boots it and without writing anything. It's meant for hosts that run the bundle in place of a stowed one, such as a development build that refreshes it as its modules change. It resolves with the `bundle`, whose `main` is the entry itself, its `base`, and the `files` that it loads from next to it, such as the addons of a target that offloads them, each with a `path` relative to the directory of the bundle:

```js
const { bundle, files } = await stow.bundle('./core.js', 'bare-sidecar', { compress: false })
```

It takes the options of `stow()`, except `client`, and `name`, the name of the bundle without its extension, which names the directories of its files and defaults to `'index'`.

## Targets

The bundle runs in one of these targets, selected with `target` and configured with `targetOptions`.

#### `bare-sidecar`

Runs the bundle in a separate process using <https://github.com/holepunchto/bare-sidecar>, with the `javascript`, `python`, and `swift` languages on desktop. In JavaScript and Python, `start()` also accepts the options of `bare-sidecar`.

#### `bare-worker`

Runs the bundle in a thread of a Bare host using <https://github.com/holepunchto/bare-worker>, with the `javascript` language.

A host that packs its own modules, such as an app built with <https://github.com/holepunchto/bark>, can pack the entry along with them instead. With the target option `packing` set to `'app'`, `stow()` writes no bundle. The harness package holds a shim in its place, `main.cjs`, which boots the entry in the worker, and the RPC server in `server.cjs` if one is requested, both of which load the entry and the modules they need from where they are. The host then packs the entry with the rest of its modules and links its addons for whatever hosts it's built for, including iOS and Android. The shims import `bare-stow-runtime` and the RPC library as dependencies of the package rather than copies that `bare-stow` brings along, and transforms aren't accepted, as there is no bundle to pass through them:

```console
$ bare-stow pack --target bare-worker --target-option packing=app --out ./my-core ./core.js
```

#### `bare-kit`

Runs the bundle in a worklet using <https://github.com/holepunchto/bare-kit>, with the `swift` language on macOS and iOS and the `kotlin` language on Android and the JVM. `start()` also accepts the options of the worklet and returns it alongside `ipc`, and on Android takes the `Context` first.

Native addons are linked with <https://github.com/holepunchto/bare-link> and declared in the manifest, and assets are written next to the bundle. With the target option `linking` set to `'app'`, both are left to `link()` instead. Both `stow()` and `link()` first remove what an earlier run wrote into the folders they write addons, assets and offloaded files to, so that an addon or asset that a bundle no longer loads isn't left behind. On the JVM, addons and assets are written next to the bundle as files, which `start()` extracts along with the bundle to a temporary directory, so `linking` must be `'package'`.

The target option `engine` selects the JavaScript engine of the worklet, either `'v8'`, the default, or a smaller one: `'javascriptcore'` in Swift and `'quickjs'` in Kotlin. Stow every bundle of an application, and link its addons, with the same engine, as an application can only include one. For the smaller engines, the syntax of the bundle is lowered to ES2021 for JavaScriptCore and ES2024 for QuickJS, and its ES modules are converted to CommonJS.

## Linking

A target may leave addons and assets to the application, so that bundles sharing them don't each bring a copy. For `bare-kit`, stow each bundle with the target option `linking` set to `'app'`:

```console
$ bare-stow pack --target bare-kit --target-option linking=app --language swift --out ./ios/Core ./core.js
```

`link()` then links the addons and assets of all bundles once, into a package the application depends on:

```js
const entries = ['./core.js', './push.js']

for await (const artifact of stow.link(entries, 'bare-kit', './ios/BareKitAddons', {
  language: 'swift'
})) {
  console.log(artifact.type, artifact.url.href)
}
```

The language lays out the package and the target adds what loads the addons. For `bare-kit`, that's `bare-kit-swift` or `bare-kit-kotlin`. The assets go in a folder named by `stow.resources`, listed in a file of the same name with the `.assets` extension, which a Swift application copies into its bundle. `link()` takes the same options as `stow()`, except `client`, `base`, and `compress`.

## Languages

The harness is generated in one of these languages, selected with `language` and configured with `languageOptions`. For example, with an RPC client and server:

```console
$ bare-stow pack --target bare-sidecar --language python --client bare-rpc --server bare-rpc --out ./my-core ./core.js
```

```python
import asyncio

import my_core


async def main():
    ipc, rpc = await my_core.start(
        handlers=lambda router: router.on_request(2, lambda req: b"hello")
    )

    await rpc.request(1, b"ping")
    await ipc.terminate()


asyncio.run(main())
```

With an RPC client, `start()` takes the handlers for the requests and events of the bundle, so that they are registered before the bundle can send any.

#### `javascript`

Writes an npm package. The `module` option is either `'esm'`, the default, or `'cjs'`.

#### `kotlin`

Writes a Gradle module. The `package` option names the package of the generated code and is required. The `platform` option is either `'android'`, the default, for an Android library module, or `'jvm'` for a Kotlin/JVM library module on Linux, macOS, and Windows.

The dependencies are published to JitPack (<https://jitpack.io>), so add it to the repositories of the application.

#### `python`

Writes a Python package. The `distribution` option names the distribution that installs it, such as `my-app-core`, and defaults to the name of the package.

#### `swift`

Writes a Swift package.

## RPC libraries

The harness and the bundle talk over RPC when a `client` and a `server` are requested, using one of these RPC libraries, configured with `rpcOptions`.

#### `bare-rpc`

Binds a `bare-rpc` instance, whose requests and events are numbered and carry bytes. It takes no options.

#### `bare-rpc-schema`

Binds the classes that <https://github.com/holepunchto/bare-rpc-schema> generates from a schema, so that the commands are typed methods and handlers. The `schema` option is the schema, or the path of a module exporting one:

```js
const Schema = require('bare-rpc-schema')

const schema = new Schema({ roles: ['host', 'bundle'] })

schema.request('greet', { server: 'bundle', request: 'string', response: 'string' })
schema.request('whoami', { server: 'host', response: 'string' })

module.exports = schema
```

```console
$ bare-stow pack --target bare-worker --client bare-rpc-schema --server bare-rpc-schema --rpc-option schema=./schema.js --out ./my-core ./core.js
```

In the bundle, `rpc` is the class of the role of the bundle, and its handlers are given to `rpc.handle()` in `start()`:

```js
module.exports = function start({ rpc }) {
  rpc.handle({
    async greet(name) {
      return `Hello, ${name}`
    }
  })
}
```

In the harness, `rpc` is the class of the role of the harness, and `start()` takes its handlers:

```js
const { ipc, rpc } = await harness.start({
  handlers: {
    whoami() {
      return 'Ada'
    }
  }
})

console.log(await rpc.greet('Ada')) // Hello, Ada
```

In a `swift` harness, generated with <https://github.com/holepunchto/bare-rpc-schema-swift>, `rpc` is of the type `Client`, the class of the role of the harness, and `start()` takes its handlers too:

```swift
let started = try await start(handlers: HostHandlers(whoami: { _ in "Ada" }))

print(try await started.rpc.greet("Ada")) // Hello, Ada
```

The Swift source shares its module with the harness, so a schema may not declare `Client`, `Handlers`, `Started`, `Bundle`, `BundleFinder`, `ProcessInfo` or `URL` in Swift. Only the class of the role of the harness is declared, so a role named `bundle` is fine.

In a `kotlin` harness, generated with <https://github.com/holepunchto/bare-rpc-schema-kotlin>, `rpc` is of the type `Client` and `start()` takes handlers of the type `Handlers`, both aliases of the types of the role of the harness:

```kotlin
val started =
  start(
    context,
    handlers =
      object : Handlers {
        override suspend fun whoami(request: IncomingRequest): String = "Ada"
      },
  )

println(started.rpc.greet("Ada")) // Hello, Ada
```

The Kotlin source shares its package with the harness, so a schema may not declare `Client`, `Handlers` or `Started` in Kotlin.

In a `python` harness, generated with <https://github.com/holepunchto/bare-rpc-schema-python>, `rpc` is of the type `Client` and `start()` takes handlers of the type `Handlers`, both aliases of the classes of the role of the harness:

```python
from my_core import start
from my_core.client import Handlers


class Host(Handlers):
    async def whoami(self, request):
        return "Ada"


started = await start(handlers=Host())

print(await started.rpc.greet("Ada"))  # Hello, Ada
```

The harness imports `Client` and `Handlers` from the module of the Python source, so a schema may not declare them in Python.

The `client` and `server` options name the roles of the harness and the bundle, and default to the first and the second role of the schema. Harnesses in `javascript`, `kotlin`, `python` and `swift` are supported.

## Protocol

The harness and the bundle multiplex a control channel and the user data over a single duplex stream. The `ipc` returned from `start()` is a duplex stream of the user data, so RPC libraries such as `bare-rpc` bind to it like any other stream. Embedders bringing their own transport can use the protocol directly:

- <https://github.com/holepunchto/bare-stow-protocol> implements the framing.
- <https://github.com/holepunchto/bare-stow-host> implements the host side and documents `ipc`, with <https://github.com/holepunchto/bare-stow-host-kotlin>, <https://github.com/holepunchto/bare-stow-host-python>, and <https://github.com/holepunchto/bare-stow-host-swift> for the other languages.
- <https://github.com/holepunchto/bare-stow-runtime> implements the bundle side.

## Providers

Languages, targets, RPC libraries, and transforms are providers that may live outside `bare-stow`. `stow()` and `link()` take the name of a built-in provider or a provider object, such as one loaded from <https://github.com/holepunchto/bare-stow-target-react-native>, a target for React Native. There are no built-in transforms. Targets and RPC libraries generate code for each language they list under `languages`, and providers without an entry for the language of the harness are rejected. Targets may also take options, given as `targetOptions`, and resolve the parts of their profile that depend on the language or the options with `resolve()`. Each provider receives its own options as `options` and those of the language as `languageOptions`. The server side of an RPC library is always generated as JavaScript, as the bundle runs in Bare. See `index.d.ts` for the interfaces.

The built-in providers are exported as `bare-stow/<kind>/<name>`, such as `bare-stow/rpc/bare-rpc` or `bare-stow/target/bare-kit`, so a provider may build on one:

```js
const rpc = require('bare-stow/rpc/bare-rpc')

const python = {
  generate(context) {
    const generated = rpc.languages.python.generate(context)

    return { ...generated, dependencies: { ...generated.dependencies, 'my-lib': '^1.0.0' } }
  }
}

stow(entry, 'bare-sidecar', out, {
  language: 'python',
  client: { ...rpc, languages: { ...rpc.languages, python } }
})
```

## CLI

#### `bare-stow pack [flags] <entry>`

Stow the module graph rooted at `<entry>` into the directory given by `--out`.

```console
--target <name>
--target-option <key=value>
--language <name>
--language-option <key=value>
--client <name>
--server <name>
--rpc-option <key=value>
--base <path>
--out|-o <path>
--no-compress
--transform <name>
--transform-option <name.key=value>
--builtins <path>
--imports <path>
--defer <specifier>
--host <name>
--help|-h
```

#### `bare-stow link [flags] <entry...>`

Link the addons and assets of the module graphs rooted at each `<entry>` into the package given by `--out`.

```console
--target <name>
--target-option <key=value>
--language <name>
--language-option <key=value>
--server <name>
--rpc-option <key=value>
--out|-o <path>
--transform <name>
--transform-option <name.key=value>
--builtins <path>
--imports <path>
--defer <specifier>
--host <name>
--help|-h
```

`--target`, `--language`, `--client`, `--server`, and `--transform` take a built-in name, the name of a `bare-stow-target-<name>`, `bare-stow-language-<name>`, `bare-stow-rpc-<name>`, or `bare-stow-transform-<name>` package, or a module specifier, resolved from the working directory. `--target-option`, `--language-option`, `--transform`, `--transform-option`, `--defer`, and `--host` may be passed multiple times. `--transform-option` takes the name of the transform first, such as `banner.text=hello`. A dotted key of `--target-option` or `--language-option`, such as `ios.engine=javascriptcore`, sets a nested option. `--host` must name hosts the target supports, and defaults to all of them.

`--builtins` and `--imports` are paths to JavaScript or JSON files exporting a list of builtin modules and a map of import overrides, which are forwarded to `bare-pack`.

## License

Apache-2.0
