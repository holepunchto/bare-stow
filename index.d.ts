import URL from 'bare-url'
import Bundle from 'bare-bundle'
import { PackOptions } from 'bare-pack'
import { CompressTarget } from 'bare-bundle-compress'
import { LowerFormat } from 'bare-bundle-lower'

/** The source of a generated module, together with its type declaration. */
interface Generated {
  /** The module's source text. */
  source: string
  /**
   * The module's type declaration, written next to it under the name chosen by the language, or
   * unset when the module has none.
   */
  types?: string | null
  /**
   * The packages the module imports, mapped to what the language's manifest needs to declare them,
   * such as a version range for `javascript` and `python`, a version for `kotlin`, or `{ url, from, products }` for `swift`.
   */
  dependencies?: Record<string, unknown>
}

/** Where a language writes the harness package. */
interface Layout {
  /** The harness module. */
  harness: URL
  /** The RPC client module, generated next to the harness, or unset if unsupported. */
  client?: URL
  /** The name of the package, written into the manifest. */
  name: string
  /** The package manifest declaring the dependencies of the generated modules. */
  manifest: URL
  /** The directory the bundle is written to, or unset to write it next to the harness. */
  artifacts?: URL
  /** The directory the addons of a linked target are linked into, or unset if unsupported. */
  addons?: URL
  /** The directory the assets of linked bundles are linked into, or unset if unsupported. */
  resources?: URL
  /**
   * Whether the files written next to the bundle are listed in `<bundle>.files`, one `/<path>` per
   * line, for a harness that extracts them along with the bundle.
   */
  listing?: boolean
}

/** The context passed to a language's `manifest()`. */
interface ManifestContext<O extends object = LanguageOptions> {
  /** The package name, as given by the layout. */
  name: string
  /** The packages the generated modules import, as declared by their generators. */
  dependencies: Record<string, unknown>
  /** The options resolved by the language. */
  options: O
  /** The host triples the bundle is packed for. */
  hosts: string[]
  /** References from the manifest to the bundle and the files written next to it. */
  artifacts: string[]
  /** References from the manifest to the resources linked for the addons of a linked target. */
  addons: string[]
}

/**
 * Options resolved by a language from those given and passed to every provider generating code in
 * that language. A target may pin some of them through `TargetLanguage.options`.
 */
type LanguageOptions = Record<string, unknown>

/** The options of the built-in `javascript` language. */
interface JavaScriptOptions {
  /**
   * The module system of the generated code, written as the `type` of the harness package. Either
   * `'esm'`, the default, or `'cjs'`.
   */
  module: 'esm' | 'cjs'
}

/** The options of the built-in `kotlin` language. */
interface KotlinOptions {
  /** The package of the generated code, such as `'com.example.core'`, which is also its namespace. */
  package: string
  /** The platform of the module, either `'android'`, the default, or `'jvm'`. */
  platform: 'android' | 'jvm'
}

type LanguageName = 'javascript' | 'kotlin' | 'python' | 'swift'

/**
 * A host language, such as `javascript`, describing how generated modules in that language are laid
 * out, named, referenced, and declared.
 */
interface Language<O extends object = LanguageOptions> {
  /** The language's name, used to select its entry in a target's or RPC library's `languages`. */
  name: string
  /**
   * Resolve the options for generating code from those given.
   * @param given - The options given through `StowOptions.languageOptions`.
   * @throws An option is unknown or has an invalid value.
   */
  options(given?: LanguageOptions): O
  /**
   * Lay the generated files out in the package directory `out`.
   * @param out - The package directory, as a URL ending in a slash.
   * @param options - The options resolved by the language, with any pinned by the target applied.
   * @throws `out` is not valid as a package for the language.
   */
  layout(out: URL, options: O): Layout
  /**
   * Name the type declaration of the module at `url`. Required when the language's generators
   * return separate type declarations.
   * @param url - The module to name the type declaration of.
   */
  types?(url: URL): URL
  /**
   * Render a reference from the module at `from` to the file at `to`, such as a relative specifier.
   * @param from - The referencing module.
   * @param to - The referenced file.
   */
  reference(from: URL, to: URL): string
  /**
   * Render the manifest named by the layout.
   * @param context - The manifest context describing the package to declare.
   */
  manifest(context: ManifestContext<O>): string
}

type TargetName = 'bare-kit' | 'bare-sidecar' | 'bare-worker'

/** The context passed to a target language's `generate()`. */
interface TargetContext<T extends object = TargetOptions, L extends object = LanguageOptions> {
  /** A reference from the harness to the bundle. */
  bundle: string
  /**
   * A reference from the harness to the generated RPC client module, or `null` when no client was
   * requested. The module exposes `attach(ipc, handlers)`, which binds the client to the IPC handle
   * once it has registered the handlers of the client, and the `Handlers` type. The harness passes
   * `handlers` as given to it, so `undefined` if none were.
   */
  client: string | null
  /**
   * The name that the assets of the bundle are filed under in the application, which then starts
   * the bundle as `<assets>.bundle`, or `null` if the assets are next to the bundle.
   */
  assets: string | null
  /** The options resolved by the target. */
  options: T
  /** The options resolved by the language, with any pinned by the target applied. */
  languageOptions: L
}

/** The context passed to a target language's `link()`. */
interface TargetLinkContext<T extends object = TargetOptions, L extends object = LanguageOptions> {
  /** The options resolved by the target. */
  options: T
  /** The options resolved by the language, with any pinned by the target applied. */
  languageOptions: L
}

/** The module and dependencies of a package of linked addons. */
interface Linked {
  /** The module's source text, written in place of the harness, or unset for none. */
  source?: string | null
  /** The packages that load the addons, declared as for `Generated.dependencies`. */
  dependencies?: Record<string, unknown>
}

/** A target's support for one host language. */
interface TargetLanguage<T extends object = TargetOptions, L extends object = LanguageOptions> {
  /** Language options pinned over those the language would otherwise resolve. */
  languageOptions?: Partial<L>
  /**
   * Generate the harness for `context`.
   * @param context - The target context describing the bundle and RPC client to reference.
   */
  generate(context: TargetContext<T, L>): Generated
  /**
   * Generate the module of a package of addons for `stow.link()`, which requires it.
   * @param context - The context describing the options to generate for.
   */
  link?(context: TargetLinkContext<T, L>): Linked
}

/** Options resolved by a target from those given. */
type TargetOptions = Record<string, unknown>

/** The context passed to a target's `resolve()`. */
interface TargetResolveContext<
  T extends object = TargetOptions,
  L extends object = LanguageOptions
> {
  /** The name of the language of the harness. */
  language: string
  /** The options resolved by the target. */
  options: T
  /** The options resolved by the language, with any pinned by the target applied. */
  languageOptions: L
}

/** How a target packages and runs a bundle. */
interface TargetProfile {
  /**
   * Whether the bundle owns its `'process'` or shares one by running in a `'thread'`. Only a bundle
   * that owns its process handles signals.
   */
  isolation: 'process' | 'thread'
  /**
   * Whether the bundle is packed into the harness `'package'`, the default, or left to the `'app'`,
   * which packs the entry along with the rest of its modules. A target that leaves packing to the
   * app is stowed without a bundle, and the harness boots the entry from a shim instead.
   */
  packing?: 'package' | 'app'
  /**
   * Whether the bundle links against its addons rather than inlining them, and if so, whether they
   * are linked into the harness `'package'` or left to the `'app'`, which links them with
   * `stow.link()`. A linked bundle also leaves its assets out, as files that the runtime loads.
   * Defaults to `false`.
   */
  linked?: false | 'package' | 'app'
  /**
   * Whether native addons and/or assets are written out as files next to the bundle instead of being
   * inlined into it. Defaults to `false`.
   */
  offload?: boolean | { addons?: boolean; assets?: boolean }
  /**
   * The format of the bundle, which is also its extension. Formats other than `'bundle'`, the
   * default, wrap the bundle as a UTF-8 string in a CommonJS module, an ES module, or JSON.
   */
  format?: 'bundle' | 'bundle.cjs' | 'bundle.mjs' | 'bundle.json'
  /**
   * The newest ECMAScript syntax that the engine running the bundle supports, from `'es2015'` to
   * `'esnext'`, the default. The syntax of the bundle is lowered to it.
   */
  syntax?: CompressTarget
  /**
   * The module format that the engine running the bundle supports, either `'esm'`, the default, or
   * `'cjs'` for engines without ES modules. With `'cjs'`, ES modules are converted to CommonJS and
   * `import()` to `require()`.
   */
  modules?: LowerFormat
  /** The host triples the target supports. */
  hosts: string[]
}

/**
 * A bundling target, such as `bare-sidecar` or `bare-worker`, describing how to package a bundle and
 * boot it from a host in each of the languages it supports.
 */
interface Target<T extends object = TargetOptions> extends Partial<TargetProfile> {
  /** The target's name. */
  name: string
  /**
   * The host languages the target supports, keyed by language name. Each may resolve options of its
   * own shape.
   */
  languages: Record<string, TargetLanguage<T, any>>
  /**
   * Resolve the options of the target from those given. Without it, the target accepts no options.
   * @param given - The options given through `StowOptions.targetOptions`.
   * @throws An option is unknown or has an invalid value.
   */
  options?(given: TargetOptions): T
  /**
   * Resolve the parts of the profile that depend on the language of the harness or on the options,
   * such as hosts that differ between languages. They take precedence over those of the target. The
   * profile must end up with an `isolation` and `hosts`.
   * @param context - The context describing the language and options to resolve for.
   * @throws The options can't be used together.
   */
  resolve?(context: TargetResolveContext<T>): Partial<TargetProfile>
}

type RPCName = 'bare-rpc' | 'bare-rpc-schema'

/** Options resolved by an RPC library from those given. */
type RPCOptions = Record<string, unknown>

/** The options of the built-in `bare-rpc-schema` RPC library. */
interface BareRPCSchemaOptions {
  /**
   * The `bare-rpc-schema` schema. It may be given as the path or URL of a module exporting one, such
   * as `'./schema.js'`, with a path resolved from the working directory.
   */
  schema: InstanceType<typeof import('bare-rpc-schema')>
  /** The role of the harness. Defaults to the first role of the schema. */
  client: string
  /** The role of the bundle. Defaults to the second role of the schema. */
  server: string
}

/** The context passed to a transform's `transform()`. */
interface TransformContext<T extends object = TransformOptions> {
  /** The name of the target. */
  target: string
  /** The name of the language of the harness. */
  language: string
  /** The options resolved by the language, with any pinned by the target applied. */
  languageOptions: LanguageOptions
  /** The options resolved by the target. */
  targetOptions: TargetOptions
  /** The host triples the bundle is stowed for. */
  hosts: string[]
  /** The options resolved by the transform. */
  options: T
}

/** Options resolved by a transform from those given. */
type TransformOptions = Record<string, unknown>

/** A transform of the bundle, applied before its modules are lowered and compressed. */
interface Transform<T extends object = TransformOptions> {
  /** The transform's name. */
  name: string
  /**
   * Transform the bundle, whose modules are still named by their absolute URLs.
   * @param bundle - The bundle to transform.
   * @param context - The context describing what the bundle is stowed for.
   * @returns The transformed bundle, which may be `bundle` itself.
   */
  transform(bundle: Bundle, context: TransformContext<T>): Bundle | Promise<Bundle>
  /**
   * Resolve the options of the transform from those given. Without it, the transform accepts no
   * options.
   * @param given - The options given for the transform through `StowOptions.transformOptions`.
   * @throws An option is unknown or has an invalid value.
   */
  options?(given: TransformOptions): T
}

/** The context passed to an RPC language's `generate()`. */
interface RPCContext<O extends object = LanguageOptions, R extends object = RPCOptions> {
  /**
   * Whether the module binds the `'client'` in the harness or the `'server'` in the bundle. The
   * server is always generated as JavaScript with `{ module: 'cjs' }`.
   */
  role: 'client' | 'server'
  /**
   * The URL the server module is written to, so that it can import its dependencies by path. Not
   * given for the client.
   */
  url?: URL
  /** The options resolved by the language. */
  languageOptions: O
  /** The options resolved by the RPC library. */
  options: R
}

/** An RPC library's support for one language. */
interface RPCLanguage<O extends object = LanguageOptions, R extends object = RPCOptions> {
  /**
   * Generate a module exposing `attach(ipc, handlers)`, which registers `handlers` as the handlers
   * of an RPC instance, binds it to the IPC handle, and returns it, and the `Handlers` type. The
   * handlers are registered first so that none of the requests and events of the bundle arrive
   * before them. In JavaScript, `handlers` is `undefined` if the caller gave none.
   * @param context - The RPC context describing the role and language options to generate for.
   */
  generate(context: RPCContext<O, R>): Generated
}

/** An RPC library, describing how to bind it to the IPC handle in each language it supports. */
interface RPC<R extends object = RPCOptions> {
  /** The RPC library's name. */
  name: string
  /**
   * The languages the RPC library supports, keyed by language name. Each may resolve options of its
   * own shape.
   */
  languages: Record<string, RPCLanguage<any, R>>
  /**
   * Resolve the options of the RPC library from those given. Without it, the RPC library accepts no
   * options.
   * @param given - The options given through `GraphOptions.rpcOptions`.
   * @throws An option is unknown or has an invalid value.
   */
  options?(given: RPCOptions): R
}

/** Options shared by `stow()` and `stow.link()`, which shape the module graphs. */
interface GraphOptions extends Pick<PackOptions, 'builtins' | 'imports' | 'defer' | 'aliases'> {
  /** The language of the harness (or its name). Defaults to `javascript`. */
  language?: Language<any> | LanguageName
  /** The options given to the language, such as `{ module: 'cjs' }` for `javascript`. */
  languageOptions?: LanguageOptions
  /** The options given to the target. */
  targetOptions?: TargetOptions
  /** The RPC library (or its name) to bind in the bundle's entry shim. */
  server?: RPC<any> | RPCName
  /**
   * The options given to the RPC libraries of the client and the server, such as `{ schema }` for
   * `bare-rpc-schema`.
   */
  rpcOptions?: RPCOptions
  /** The hosts to stow for, which must be supported by the target. Defaults to all of them. */
  hosts?: string[]
  /**
   * The transforms to apply to the bundle, in order, before its modules are lowered and compressed.
   */
  transforms?: Transform<any>[]
  /** The options given to the transforms, keyed by the name of each transform. */
  transformOptions?: Record<string, TransformOptions>
  /**
   * Read the source of the module at `url`, or `null` if there is none, such as to stow modules
   * that aren't written to disk. Defaults to reading the file.
   */
  readModule?: (url: URL) => Promise<Uint8Array | string | null>
  /** List the files under the prefix `url`. Defaults to listing the directory. */
  listPrefix?: (url: URL) => AsyncIterable<URL>
  /** Resolve the module at `url`. Defaults to its real path, following symbolic links. */
  resolveModule?: (url: URL) => Promise<URL>
}

/** Options for `stow()`. */
interface StowOptions extends GraphOptions {
  /** The RPC library (or its name) to bind in the harness. */
  client?: RPC<any> | RPCName
  /**
   * The directory that the modules of the bundle are named relative to, as a URL or a path. Defaults
   * to the closest directory containing every module.
   */
  base?: URL | string
  /** Whether to compress the modules of the bundle. Defaults to `true`. */
  compress?: boolean
}

/** Options for `stow.link()`. */
type LinkOptions = GraphOptions

/** Options for `stow.bundle()`. */
interface BundleOptions extends GraphOptions {
  /** As for `stow()`. */
  base?: URL | string
  /** Whether to compress the modules of the bundle. Defaults to `true`. */
  compress?: boolean
  /**
   * The name of the bundle, without its extension, which names the directories of the files placed
   * next to it. Defaults to `'index'`.
   */
  name?: string
}

/** A file to place next to a bundle from `stow.bundle()`. */
interface BundleFile {
  /** The path of the file, relative to the directory of the bundle. */
  path: string
  /** The contents of the file. */
  source: Uint8Array
}

/** A bundle from `stow.bundle()`. */
interface BundleResult {
  /** The bundle, whose `main` is the entry module. */
  bundle: Bundle
  /** The directory that the modules of the bundle are named relative to. */
  base: URL
  /**
   * The files that the bundle loads from next to it, such as the offloaded addons of a target that
   * offloads them and the assets of a target that links them into the package.
   */
  files: BundleFile[]
}

/** What a written artifact is. */
type ArtifactType =
  | 'harness'
  | 'client'
  | 'types'
  | 'manifest'
  | 'bundle'
  | 'addon'
  | 'asset'
  | 'offloaded'
  | 'listing'
  | 'module'
  | 'shim'

/** An artifact written by `stow()` or `stow.link()`, yielded once its file has been written. */
interface StowArtifact {
  /** The file URL the artifact was written to. */
  url: URL
  /**
   * What the artifact is: the `'harness'`, the RPC `'client'`, the `'types'` of either, the
   * package `'manifest'`, the `'bundle'`, a linked `'addon'`, an `'asset'` of a linked bundle, an
   * `'offloaded'` addon or asset, a `'listing'` of assets or offloaded files, the `'module'` of a
   * package of linked addons, or a `'shim'` that boots an entry that the app packs itself.
   */
  type: ArtifactType
  /**
   * For the bundle, the directory that its modules are named relative to: the `base` option, or
   * the closest directory containing every bundled module.
   */
  base?: URL
}

/**
 * Bundle the module graph rooted at `entry` for `target`, writing a harness package plus bundle to
 * `out`.
 * @param entry - The entry module to bundle, as a URL, a `file:` URL string, or a path.
 * @param target - The bundling target: a `Target` object, or the name of a built-in target.
 * @param out - The directory to write the harness package to, as a URL, a `file:` URL string, or a
 * path.
 * @param opts - Options; see [`StowOptions`](#stowoptions).
 * @returns An async generator that yields each written artifact as it is produced: any addons
 * linked into the package, the harness and its type declaration, the RPC client and its type
 * declaration, the package manifest, the bundle along with its `base`, and then any assets of a
 * linked bundle, any offloaded addon or asset files, and the listing of those files.
 * @throws The `target` argument is missing.
 * @throws The `out` argument is missing.
 * @throws A language option is unknown or invalid, or `out` is not valid as a package.
 * @throws The target or an RPC library does not support the language.
 * @throws A transform provides no `transform()` function.
 * @throws Options are given for a transform that isn't applied, or are unknown or invalid.
 * @throws A host in `opts.hosts` is not supported by the resolved target in the language.
 */
declare function stow(
  entry: URL | string,
  target: Target<any> | TargetName,
  out: URL | string,
  opts?: StowOptions
): AsyncGenerator<StowArtifact>

declare namespace stow {
  /**
   * Link the addons and assets of the graphs rooted at `entries` into a package at `out`, once for
   * an application. The language lays out the package and the target adds what loads the addons.
   * @param entries - The entry modules of the graphs, each as a URL, a `file:` URL string, or a path.
   * @param target - The target the graphs are stowed for, or the name of a built-in target.
   * @param out - The directory to write the package to, as a URL, a `file:` URL string, or a path.
   * @param opts - Options; see [`LinkOptions`](#linkoptions). Pass the same as to `stow()` for each
   * graph.
   * @returns An async generator that yields each linked addon and asset, and then the module and
   * manifest of the package.
   * @throws `entries` is not a non-empty array, or the `target` or `out` argument is missing.
   * @throws The target does not link addons, or does not support linking for the language.
   * @throws The language does not support linked addons or assets.
   * @throws Two different assets would link to the same path.
   * @throws A transform provides no `transform()` function.
   * @throws Options are given for a transform that isn't applied, or are unknown or invalid.
   */
  export function link(
    entries: (URL | string)[],
    target: Target<any> | TargetName,
    out: URL | string,
    opts?: LinkOptions
  ): AsyncGenerator<StowArtifact>

  /**
   * Bundle the module graph rooted at `entry` as `stow()` would for `target`, packed, transformed,
   * lowered and compressed alike, but without the shim that boots it, so that `main` is `entry`
   * itself. Nothing is written: the files the bundle loads from next to it are returned instead,
   * for a host that runs the bundle in place of a stowed one, such as one that refreshes it.
   * @param entry - The entry module to bundle, as a URL, a `file:` URL string, or a path.
   * @param target - The bundling target: a `Target` object, or the name of a built-in target.
   * @param opts - Options; see [`BundleOptions`](#bundleoptions).
   * @throws The `target` argument is missing.
   * @throws A host in `opts.hosts` is not supported by the resolved target in the language.
   */
  export function bundle(
    entry: URL | string,
    target: Target<any> | TargetName,
    opts?: BundleOptions
  ): Promise<BundleResult>

  /**
   * The name of the folder that `stow.link()` writes the assets of the application to, which a Swift
   * application copies into its bundle.
   */
  export const resources: string

  export {
    type Generated,
    type Language,
    type LanguageName,
    type Layout,
    type ManifestContext,
    type LanguageOptions,
    type JavaScriptOptions,
    type KotlinOptions,
    type Target,
    type TargetName,
    type TargetContext,
    type TargetLanguage,
    type TargetResolveContext,
    type TargetLinkContext,
    type TargetOptions,
    type TargetProfile,
    type Linked,
    type GraphOptions,
    type LinkOptions,
    type BundleOptions,
    type BundleFile,
    type BundleResult,
    type RPC,
    type RPCName,
    type RPCOptions,
    type BareRPCSchemaOptions,
    type RPCContext,
    type RPCLanguage,
    type StowOptions,
    type Transform,
    type TransformContext,
    type TransformOptions,
    type StowArtifact,
    type ArtifactType
  }
}

export = stow
