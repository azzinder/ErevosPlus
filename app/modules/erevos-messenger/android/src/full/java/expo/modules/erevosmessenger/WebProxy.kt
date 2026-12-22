// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

package expo.modules.erevosmessenger

import android.content.Context
import androidx.core.content.ContextCompat
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController

/**
 * The proxy of the app's web views, which Android keeps as one for all of them. Each screen that
 * goes through Tor has a door of its own (TorBridge) and set the proxy to it; as it closed it
 * cleared the proxy, so a screen through Tor still open under or over it went on straight, with
 * the phone's own address (12-21 AI-assisted security review). Kept here instead: the proxy is the
 * door of the screen opened last that is still open, and it is cleared only once none is.
 */
internal object WebProxy {
  private val open = ArrayList<TorBridge>()

  private fun config(bridge: TorBridge): ProxyConfig = ProxyConfig.Builder().addProxyRule("127.0.0.1:${bridge.localPort}").build()

  /** A screen starts going through its door; `then` runs once the web views do. */
  @Synchronized
  fun enter(context: Context, bridge: TorBridge, then: () -> Unit) {
    open.remove(bridge)
    open.add(bridge)
    ProxyController.getInstance().setProxyOverride(config(bridge), ContextCompat.getMainExecutor(context.applicationContext)) { then() }
  }

  /** A screen closes: the others still open go through the door of the last of them, and only then this one's closes. */
  @Synchronized
  fun leave(context: Context, bridge: TorBridge) {
    open.remove(bridge)
    val last = open.lastOrNull()
    val executor = ContextCompat.getMainExecutor(context.applicationContext)
    runCatching {
      if (last != null) ProxyController.getInstance().setProxyOverride(config(last), executor) { bridge.close() }
      else ProxyController.getInstance().clearProxyOverride(executor) { bridge.close() }
    }.onFailure { bridge.close() }
  }
}
