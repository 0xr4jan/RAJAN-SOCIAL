package com.rajan.social;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.net.Uri;
import java.io.InputStream;
import android.graphics.Insets;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {

    private static final int FILE_REQUEST = 1;
    private static final int CAMERA_REQUEST = 2;
    private static final long LOOK_EVERY = 10 * 60 * 1000;
    private static final long LOOK_AGAIN = 60 * 1000;

    private FrameLayout screen;
    private WebView webView;
    private AdSpaces ads;
    private SitePages pages;
    private final Runnable look = this::lookForUpdate;
    private long nextLook;
    private boolean looking;
    private boolean inFront;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;

    private String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    // The page asks for dark bars; light ones stay possible for a light design.
    private void setDarkBars(boolean dark) {
        // From Android 15 the bars are see-through and show the screen's own colour.
        screen.setBackgroundColor(dark ? Color.BLACK : Color.WHITE);
        getWindow().setStatusBarColor(dark ? Color.BLACK : Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(
            dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        );
    }

    // Since Android 15 an app fills the whole screen, also behind the bars, the camera and the keyboard.
    private void keepClearOfBars() {
        if (Build.VERSION.SDK_INT < 35) return;
        getWindow().setNavigationBarContrastEnforced(false);
        screen.setOnApplyWindowInsetsListener((view, all) -> {
            Insets taken = all.getInsets(WindowInsets.Type.systemBars()
                | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(taken.left, taken.top, taken.right, taken.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    private class PageBridge extends AdSpaces.Bridge {
        PageBridge(AdSpaces ads) {
            ads.super();
        }

        @JavascriptInterface
        public void setDarkBars(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.setDarkBars(dark);
                }
            });
        }

        // For live videos. Without this method the page knows that this app cannot use the camera (live.js).
        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        screen = new FrameLayout(this);
        setDarkBars(true);
        keepClearOfBars();
        // Newer Android versions no longer call onBackPressed.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        try {
            pages = new SitePages(getAssets()::open, new File(getNoBackupFilesDir(), "pages"), BuildConfig.SITE);
        } catch (IOException error) {
            throw new IllegalStateException("The app's own pages are missing", error);
        }

        // Lets check-ads.mjs open the screens of the test app.
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        webView = new WebView(this);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // The next short starts by itself, also with sound.
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(
            WebSettings.MIXED_CONTENT_NEVER_ALLOW
        );

        ads = new AdSpaces(this, webView);
        webView.addJavascriptInterface(new PageBridge(ads), "SocialAndroid");

        webView.setWebViewClient(new WebViewClient() {
            // Email addresses and other websites open in their own app. A WebView cannot open mailto: itself.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if ("appassets.androidplatform.net".equals(uri.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException e) {
                    // No app can open it, so the page stays as it is.
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) {
                ads.clear();
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request
            ) {
                Uri uri = request.getUrl();

                if (!"appassets.androidplatform.net".equals(uri.getHost())) {
                    return null;
                }

                String path = uri.getPath();

                if (path == null || !path.startsWith("/assets/")) {
                    return null;
                }

                try {
                    String name = path.substring("/assets/".length());
                    // Opened, or loaded again by the page after an update.
                    if (request.isForMainFrame() && name.equals("index.html")) pages.openNewest();
                    InputStream stream = pages.file(name);
                    return new WebResourceResponse(
                        mimeType(path), "UTF-8", stream
                    );
                } catch (Exception e) {
                    return new WebResourceResponse(
                        "text/plain", "UTF-8", 404, "Not Found",
                        null, null
                    );
                }
            }
        });

        // Without a WebChromeClient, alerts, confirmations and file inputs do nothing.
        webView.setWebChromeClient(new WebChromeClient() {
            // The page wants the camera and microphone for a live video.
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (!"appassets.androidplatform.net".equals(request.getOrigin().getHost())) {
                    request.deny();
                    return;
                }
                List<String> missing = new ArrayList<>();
                for (String permission : permissions(request)) {
                    if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) missing.add(permission);
                }
                if (missing.isEmpty()) {
                    allow(request);
                    return;
                }
                if (cameraRequest != null) cameraRequest.deny();
                cameraRequest = request;
                requestPermissions(missing.toArray(new String[0]), CAMERA_REQUEST);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (cameraRequest == request) cameraRequest = null;
            }

            @Override
            public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params
            ) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent pick = params.createIntent();
                    // The intent may ask for the first accepted type only, for example photos but no videos.
                    String[] types = params.getAcceptTypes();
                    if (types != null && types.length > 1) {
                        pick.setType("*/*");
                        pick.putExtra(Intent.EXTRA_MIME_TYPES, types);
                    }
                    startActivityForResult(pick, FILE_REQUEST);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        screen.addView(webView);
        setContentView(screen);

        webView.loadUrl(
            "https://appassets.androidplatform.net/assets/index.html"
        );
    }

    @Override
    protected void onResume() {
        super.onResume();
        inFront = true;
        lookLater();
    }

    @Override
    protected void onPause() {
        inFront = false;
        webView.removeCallbacks(look);
        super.onPause();
    }

    private void lookLater() {
        webView.removeCallbacks(look);
        webView.postDelayed(look, Math.max(0, nextLook - SystemClock.elapsedRealtime()));
    }

    // Brings a new version of the pages to the phone, while the app is open. The page chooses a good
    // moment to load it (public/js/update.js); otherwise it opens with the next start.
    private void lookForUpdate() {
        if (looking) return;
        looking = true;
        new Thread(() -> {
            int version = 0;
            long wait = LOOK_EVERY;
            try {
                version = pages.download();
            } catch (IOException error) {
                // No connection, or the site is being updated.
                Log.w("SocialPages", "Update: " + error);
                wait = LOOK_AGAIN;
            }
            int ready = version;
            long next = SystemClock.elapsedRealtime() + wait;
            runOnUiThread(() -> {
                looking = false;
                nextLook = next;
                if (isDestroyed()) return;
                if (inFront) lookLater();
                if (ready == 0) return;
                Log.i("SocialPages", "Version " + ready + " is ready");
                webView.evaluateJavascript("window.rajanAndroidUpdate?.('v" + ready + "')", null);
            });
        }).start();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != FILE_REQUEST || fileCallback == null) return;
        fileCallback.onReceiveValue(
            WebChromeClient.FileChooserParams.parseResult(result, data)
        );
        fileCallback = null;
    }

    private static List<String> permissions(PermissionRequest request) {
        List<String> names = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) names.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) names.add(Manifest.permission.RECORD_AUDIO);
        }
        return names;
    }

    // Gives the page what the member has allowed, and nothing else that it may ask for.
    private void allow(PermissionRequest request) {
        List<String> allowed = new ArrayList<>();
        for (String resource : request.getResources()) {
            String permission = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) ? Manifest.permission.CAMERA
                : PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) ? Manifest.permission.RECORD_AUDIO : null;
            if (permission != null && checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) allowed.add(resource);
        }
        if (allowed.isEmpty()) request.deny();
        else request.grant(allowed.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code != CAMERA_REQUEST || cameraRequest == null) return;
        PermissionRequest request = cameraRequest;
        cameraRequest = null;
        allow(request);
    }

    @Override
    protected void onDestroy() {
        ads.clear();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        goBack();
    }

    // The page's screens are not in the browser history, so the page is asked to go back first.
    // It answers false on its first screen.
    private void goBack() {
        webView.evaluateJavascript("typeof rajanBack === 'function' && rajanBack()", handled -> {
            if ("true".equals(handled)) return;
            if (webView.canGoBack()) webView.goBack();
            else MainActivity.super.onBackPressed();
        });
    }
}
