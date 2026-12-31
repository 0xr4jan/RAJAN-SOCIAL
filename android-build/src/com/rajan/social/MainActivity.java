package com.rajan.social;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.net.Uri;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;

public class MainActivity extends Activity {

    private static final int FILE_REQUEST = 1;

    private WebView webView;
    private AdSpaces ads;
    private ValueCallback<Uri[]> fileCallback;

    private String readIndex() throws Exception {
        InputStream in = getAssets().open("index.html");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int n;
        while ((n = in.read(buffer)) != -1) {
            out.write(buffer, 0, n);
        }
        in.close();
        return out.toString("UTF-8");
    }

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
        getWindow().setStatusBarColor(dark ? Color.BLACK : Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(
            dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        );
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
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        setDarkBars(true);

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
                    String asset = path.substring("/assets/".length());
                    InputStream stream = getAssets().open(asset);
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

        setContentView(webView);

        webView.loadUrl(
            "https://appassets.androidplatform.net/assets/index.html"
        );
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

    @Override
    protected void onDestroy() {
        ads.clear();
        super.onDestroy();
    }

    // The page's screens are not in the browser history, so the page is asked to go back first.
    // It answers false on its first screen.
    @Override
    public void onBackPressed() {
        webView.evaluateJavascript(
            "typeof rajanBack === 'function' && rajanBack()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String handled) {
                    if ("true".equals(handled)) return;
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        MainActivity.super.onBackPressed();
                    }
                }
            }
        );
    }
}
