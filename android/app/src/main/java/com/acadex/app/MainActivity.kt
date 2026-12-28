package com.acadex.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import java.io.File

/** Shows the Acadex website (BuildConfig.SITE_URL) in a WebView. */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var pendingFiles: ValueCallback<Array<Uri>>? = null

    /** Android 13+ asks before showing notifications; the token is fetched either way (the user can allow it later). */
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { sendPushToken() }

    /** `<input type="file">`: the WebView asks, the system picker answers. */
    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        pendingFiles?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
        pendingFiles = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        PushService.createChannel(this)

        val debuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        WebView.setWebContentsDebuggingEnabled(debuggable)

        webView = WebView(this)
        // The page opens on black, so nothing white may show before it is drawn.
        webView.setBackgroundColor(getColor(R.color.colorPrimary))
        // Newer Android draws the page under the clock, whose white icons vanish on a light page: keep a black strip there.
        val frame = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.colorPrimary)); addView(webView) }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val top = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
            view.setPadding(0, top, 0, 0)
            insets.inset(0, top, 0, 0)
        }
        setContentView(frame)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccess = false
            loadWithOverviewMode = true
            useWideViewPort = true
        }

        webView.addJavascriptInterface(Downloads(), "AndroidDownloads")
        // Builds without google-services.json have no Firebase, so the web app simply skips push.
        if (FirebaseApp.getApps(this).isNotEmpty()) webView.addJavascriptInterface(Push(), "AndroidPush")

        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) view.loadDataWithBaseURL(null, OFFLINE_PAGE, "text/html", "utf-8", null)
            }

            // Our own pages stay here; any other link (credits, files, email apps) opens outside the app.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (isOurs(url)) return false
                openExternally(url)
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                pendingFiles?.onReceiveValue(null)
                pendingFiles = callback
                return try {
                    pickFiles.launch(params.createIntent())
                    true
                } catch (e: Exception) {
                    pendingFiles = null
                    false
                }
            }
        }

        webView.setDownloadListener { url, _, disposition, mimeType, _ ->
            val uri = Uri.parse(url)
            if (isOurs(uri)) download(uri, URLUtil.guessFileName(url, disposition, mimeType)) else openExternally(uri)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack()
                else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        if (savedInstanceState == null) {
            webView.loadUrl("${BuildConfig.SITE_URL}/")
            Updater.check(this)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onStart() {
        super.onStart()
        visible = true
    }

    override fun onStop() {
        visible = false
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private fun isOurs(uri: Uri) = Uri.parse(BuildConfig.SITE_URL).let { uri.scheme == it.scheme && uri.authority == it.authority }

    /** Files need the user's sign-in, which only this WebView has, so its cookies go with the download. */
    private fun download(uri: Uri, name: String) {
        val request = DownloadManager.Request(uri)
            .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(uri.toString()).orEmpty())
            .setTitle(name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        // Before Android 10 the public Downloads folder needs a storage permission; the app's own one does not.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
        else request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name)
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, "Downloading $name…", Toast.LENGTH_SHORT).show()
    }

    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: Exception) {
            Log.w(TAG, "No app can open $uri", e)
        }
    }

    /** Called by src/lib/download.ts: writes the file to Downloads and opens it. */
    private inner class Downloads {
        @JavascriptInterface
        fun save(base64: String, filename: String, mimeType: String) {
            val name = filename.replace(Regex("[\\\\/:*?\"<>|]"), "_")
            try {
                val uri = write(Base64.decode(base64, Base64.DEFAULT), name, mimeType)
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Saved $name to Downloads", Toast.LENGTH_SHORT).show()
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mimeType).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    } catch (_: Exception) {
                        // No viewer installed for this type; the file is still saved.
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Saving $name failed", e)
                runOnUiThread { Toast.makeText(this@MainActivity, "Could not save $name", Toast.LENGTH_LONG).show() }
            }
        }

        private fun write(bytes: ByteArray, name: String, mimeType: String): Uri {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("MediaStore refused $name")
                contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
                return uri
            }
            // Before Android 10 the public Downloads folder needs a storage permission; the app's own one does not.
            val file = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name).apply { writeBytes(bytes) }
            return FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", file)
        }
    }

    /** Called by src/lib/push.ts after sign-in; answers through window.onAndroidPushToken. */
    private inner class Push {
        @JavascriptInterface
        fun register() = runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            else sendPushToken()
        }
    }

    // shortcut: getToken() is deprecated in firebase-messaging 26 in favour of register() + PushService.onRegistered;
    // move over when a release removes it.
    @Suppress("DEPRECATION")
    private fun sendPushToken() {
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token ->
                // FCM tokens are [A-Za-z0-9:_-], so quoting needs no escaping.
                webView.evaluateJavascript("window.onAndroidPushToken && window.onAndroidPushToken('$token')", null)
            }
            .addOnFailureListener { Log.w(TAG, "No FCM token", it) }
    }

    companion object {
        /** True while the app is on screen, so PushService leaves notifications to the web UI. */
        @Volatile var visible = false
        private val OFFLINE_PAGE = """<!doctype html><meta name="viewport" content="width=device-width">
            <body style="background:#fff;font-family:sans-serif;padding:20vh 24px;text-align:center">
            <h1 style="font-size:20px">Acadex cannot be reached</h1><p>Check your internet connection.</p>
            <a href="${BuildConfig.SITE_URL}/">Try again</a>"""
        private const val TAG = "Acadex"
    }
}
