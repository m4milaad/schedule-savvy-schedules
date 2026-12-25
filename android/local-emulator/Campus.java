package com.cukacadex.campus;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.UUID;
import java.util.concurrent.*;

public final class Campus extends Activity {
    private static final String ROOT = "http://127.0.0.1:8093/";
    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor();
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private String device;
    private SharedPreferences state;
    private NotificationManager notifications;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        state = getSharedPreferences("local", MODE_PRIVATE);
        device = state.getString("device", "local-" + UUID.randomUUID());
        state.edit().putString("device", device).apply();
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(
            "campus", "Acadex Local", NotificationManager.IMPORTANCE_DEFAULT));
        web = new WebView(this);
        setContentView(web);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setAllowFileAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !r.getUrl().toString().startsWith(ROOT);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return r.getUrl().toString().startsWith(ROOT) ? null :
                    new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                try { startActivityForResult(params.createIntent(), 2); }
                catch (ActivityNotFoundException ignored) { cb.onReceiveValue(null); chooser = null; }
                return true;
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void register() {
                runOnUiThread(() -> {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                            != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
                    } else registerDevice();
                });
            }
        }, "AndroidPush");
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void save(String data, String name, String type) {
                executor.execute(() -> {
                    try { download(Base64.decode(data, Base64.DEFAULT), name, type); }
                    catch (Exception ignored) { showError("Download failed"); }
                });
            }
        }, "AndroidDownloads");
        web.setDownloadListener((url, agent, disposition, mime, size) -> {
            if (!url.startsWith(ROOT+"api/v1/portal/file/")) return;
            executor.execute(() -> {
                try { download(read(url), URLUtil.guessFileName(url, disposition, mime), mime); }
                catch (Exception ignored) { showError("Download failed"); }
            });
        });
        web.loadUrl(ROOT);
        executor.scheduleWithFixedDelay(this::poll, 3, 5, TimeUnit.SECONDS);
    }

    private void showError(String text) {
        runOnUiThread(() -> android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_SHORT).show());
    }

    private void registerDevice() {
        web.evaluateJavascript("window.onAndroidPushToken?.(" + JSONObject.quote(device) + ")", null);
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request == 1 && grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) registerDevice();
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 2 && chooser != null) {
            chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            chooser = null;
        }
    }

    private void download(byte[] bytes, String name, String mime) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, new File(name).getName());
        values.put(MediaStore.Downloads.MIME_TYPE, mime);
        ContentResolver store = getContentResolver();
        Uri file = store.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (file == null) throw new IOException();
        try (OutputStream out = store.openOutputStream(file)) { out.write(bytes); }
    }

    private byte[] read(String url) throws IOException {
        HttpURLConnection conn = (HttpURLConnection)new URL(url).openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(5000);
            conn.setRequestProperty("Cookie", CookieManager.getInstance().getCookie(ROOT));
            conn.setRequestProperty("X-Acadex-Device", device);
            if (conn.getResponseCode() != 200) throw new IOException();
            try (InputStream input = conn.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int n;
                while ((n = input.read(buffer)) > 0) out.write(buffer, 0, n);
                return out.toByteArray();
            }
        } finally { conn.disconnect(); }
    }

    private void poll() {
        try {
            String cookies = CookieManager.getInstance().getCookie(ROOT);
            if (cookies == null || !cookies.contains("acadex_v1_session=")) return;
            JSONArray events = new JSONObject(new String(read(ROOT+"api/v1/portal/push/"), "UTF-8")).getJSONArray("messages");
            for (int i = events.length()-1; i >= 0; i--) {
                JSONObject event = events.getJSONObject(i);
                String id = event.getString("id");
                if (state.contains(id) || !notifications.areNotificationsEnabled()) continue;
                if (!cookies.equals(CookieManager.getInstance().getCookie(ROOT))) return;
                notifications.notify(id, 1, new Notification.Builder(this, "campus")
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(event.getString("title")).setContentText(event.getString("message"))
                    .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Campus.class)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)).build());
                state.edit().putBoolean(id, true).apply();
            }
        } catch (IOException | JSONException ignored) { /* retry after reconnect or sign-in */ }
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        executor.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
