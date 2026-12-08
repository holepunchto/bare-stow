const vendor = require('../vendor')

exports.name = 'bare-rpc'

exports.languages = {
  javascript: { generate: javascript },
  kotlin: { generate: kotlin },
  python: { generate: python },
  swift: { generate: swift }
}

function kotlin({ languageOptions }) {
  const source = `\
package ${languageOptions.package}

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import to.holepunch.bare.rpc.CommandRouter
import to.holepunch.bare.rpc.Rpc
import to.holepunch.bare.rpc.Transport
import to.holepunch.bare.stow.host.Ipc

typealias Client = Rpc

typealias Handlers = CommandRouter.() -> Unit

internal fun attach(ipc: Ipc, handlers: Handlers?): Client {
  val router = CommandRouter()

  handlers?.invoke(router)

  return Rpc(
    Transport(ipc.data, ipc::write, ipc::close),
    CoroutineScope(Dispatchers.Default),
    router,
  )
}
`

  return {
    source,
    dependencies: {
      'com.github.holepunchto.bare-rpc-kotlin:bare-rpc-kotlin': 'v0.6.+',
      'com.github.holepunchto.bare-stow-host-kotlin:bare-stow-host-kotlin': 'v0.2.+'
    }
  }
}

function swift() {
  const source = `\
import BareRPC
import BareStowHost
import Foundation

public typealias Client = RPC

public typealias Handlers = (CommandRouter) -> Void

extension BareStowHost.IPC: @retroactive BareRPC.Transport {}

func attach(_ ipc: IPC, _ handlers: Handlers?) -> Client {
  let router = CommandRouter()

  handlers?(router)

  return RPC(ipc, handler: router)
}
`

  return {
    source,
    dependencies: {
      'bare-rpc-swift': {
        url: 'https://github.com/holepunchto/bare-rpc-swift',
        from: '3.0.0',
        products: ['BareRPC']
      },
      'bare-stow-host-swift': {
        url: 'https://github.com/holepunchto/bare-stow-host-swift',
        from: '0.2.1',
        products: ['BareStowHost']
      }
    }
  }
}

function python() {
  const source = `\
from collections.abc import Callable

from bare_rpc import RPC, CommandRouter
from bare_stow_host import IPC

Client = RPC

Handlers = Callable[[CommandRouter], None]


def attach(ipc: IPC, handlers: Handlers | None) -> Client:
    router = CommandRouter()

    if handlers is not None:
        handlers(router)

    return RPC(ipc, handler=router)
`

  return {
    source,
    dependencies: {
      'bare-rpc': '~=0.3.0',
      'bare-stow-host': '~=0.2.1'
    }
  }
}

function javascript({ role, url, languageOptions }) {
  const esm = languageOptions.module === 'esm'

  // The bundle registers its handlers in `start()`, before it signals ready.
  const server = role === 'server'

  // The server imports the copy that `bare-stow` brings along.
  const specifier = url ? JSON.stringify(vendor.reference(url, 'bare-rpc')) : "'bare-rpc'"

  const params = server ? 'ipc' : 'ipc, handlers = () => {}'

  const body = server
    ? `\
  const router = new RPC.CommandRouter()
  const rpc = new RPC(ipc, router)

  rpc.respond = router.respond.bind(router)

  return rpc
}
`
    : `\
  const router = new RPC.CommandRouter()

  handlers(router)

  return new RPC(ipc, router)
}
`

  const source = esm
    ? `\
import RPC from ${specifier}

export function attach(${params}) {
${body}`
    : `\
const RPC = require(${specifier})

exports.attach = function attach(${params}) {
${body}`

  const types = server
    ? `\
export function attach(ipc: import('bare-stow-host').IPC): import('bare-rpc')
`
    : `\
export type Handlers = (router: import('bare-rpc').CommandRouter) => void

export function attach(ipc: import('bare-stow-host').IPC, handlers?: Handlers): import('bare-rpc')
`

  return {
    source,
    types,
    dependencies: { 'bare-rpc': '^2.1.0' }
  }
}
