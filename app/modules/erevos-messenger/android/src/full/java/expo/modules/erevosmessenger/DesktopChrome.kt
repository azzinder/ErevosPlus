// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

package expo.modules.erevosmessenger

import android.webkit.WebView
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * The browser Messenger's engine goes by, for the web views that share its sign-in (Messenger's
 * case and its sign-in page): one sign-in, one browser, as Meta sees it.
 */
internal object DesktopChrome {
  /**
   * Besides its name, a web view tells pages it is an «Android WebView» on a phone (Sec-CH-UA,
   * navigator.userAgentData): tell them the same desktop Chrome as the engine's name, whose version
   * it carries.
   */
  fun wear(w: WebView, agent: String) {
    val full = Regex("Chrome/(\\d+(?:\\.\\d+){3})").find(agent)?.groupValues?.get(1) ?: return
    val major = full.substringBefore('.')
    if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
      fun brand(name: String, m: String, f: String) =
        UserAgentMetadata.BrandVersion.Builder().setBrand(name).setMajorVersion(m).setFullVersion(f).build()
      runCatching {
        WebSettingsCompat.setUserAgentMetadata(
          w.settings,
          UserAgentMetadata.Builder()
            .setBrandVersionList(listOf(brand("Not-A.Brand", "99", "99.0.0.0"), brand("Google Chrome", major, full), brand("Chromium", major, full)))
            .setFullVersion(full)
            .setPlatform("Linux")
            .setPlatformVersion("")
            .setArchitecture("x86")
            .setModel("")
            .setMobile(false)
            .setBitness(64)
            .build(),
        )
      }
    }
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      runCatching {
        WebViewCompat.addDocumentStartJavaScript(
          w,
          """(function(){var b=[{brand:'Not-A.Brand',version:'99'},{brand:'Google Chrome',version:'$major'},{brand:'Chromium',version:'$major'}];
          var f=[{brand:'Not-A.Brand',version:'99.0.0.0'},{brand:'Google Chrome',version:'$full'},{brand:'Chromium',version:'$full'}];
          var low={brands:b,mobile:false,platform:'Linux'};
          var high={brands:b,mobile:false,platform:'Linux',architecture:'x86',bitness:'64',model:'',platformVersion:'',uaFullVersion:'$full',fullVersionList:f,wow64:false,formFactors:['Desktop']};
          var d={brands:b,mobile:false,platform:'Linux',getHighEntropyValues:function(){return Promise.resolve(high);},toJSON:function(){return low;}};
          function put(k,v){try{Object.defineProperty(Navigator.prototype,k,{get:function(){return v;},configurable:true});}catch(e){}}
          put('userAgentData',d);put('platform','Linux x86_64');put('maxTouchPoints',0);})();""",
          setOf("https://*.facebook.com"),
        )
      }
    }
  }
}
