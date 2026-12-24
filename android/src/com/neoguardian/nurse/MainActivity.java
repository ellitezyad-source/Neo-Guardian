package com.neoguardian.nurse;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;

/** Shows the nurse dashboard. The pages are inside the app; only live data comes from the Pico. */
public class MainActivity extends Activity {
    static final String HOST = "192.168.4.1";
    static final String HOME = "http://" + HOST + "/";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return HOST.equals(r.getUrl().getHost()) && "GET".equals(r.getMethod()) ? bundled(r.getUrl().getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* no app for this link */ }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(HOME + page(getIntent()));

        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        else askToStayAwake();
    }

    @Override
    protected void onStart() {
        super.onStart();
        startForegroundService(new Intent(this, AlertService.class));      // also brings alerts back after "Stop alerts"
    }

    /** Null means the file is not in the app, so the request goes to the Pico (live data, recorded sound). */
    private WebResourceResponse bundled(String path) {
        String file = path == null || path.equals("/") ? "index.html" : path.substring(1);
        String type = file.endsWith(".html") ? "text/html" : file.endsWith(".css") ? "text/css" : file.endsWith(".js") ? "application/javascript"
                : file.endsWith(".svg") ? "image/svg+xml" : file.endsWith(".webp") ? "image/webp" : file.endsWith(".png") ? "image/png"
                : file.endsWith(".woff2") ? "font/woff2" : null;
        if (type == null) return null;
        try {
            return new WebResourceResponse(type, type.startsWith("text") || type.endsWith("javascript") ? "utf-8" : null, getAssets().open(file));
        } catch (IOException e) {
            return null;
        }
    }

    private static String page(Intent i) {
        return i != null && i.getBooleanExtra("bed", false) ? "#bed1" : "#dashboard";
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getBooleanExtra("bed", false)) web.evaluateJavascript("location.hash='#bed1'", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        // Started again so the permanent notification appears once it is allowed
        startForegroundService(new Intent(this, AlertService.class));
        askToStayAwake();
    }

    /** Without this, Android may stop the checks while the phone lies still with its screen off. */
    private void askToStayAwake() {
        PowerManager pm = getSystemService(PowerManager.class);
        if (pm.isIgnoringBatteryOptimizations(getPackageName()) || getPreferences(MODE_PRIVATE).getBoolean("asked", false)) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) { /* not offered on this phone */ }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
