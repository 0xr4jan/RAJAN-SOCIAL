package com.rajan.social;

import android.app.Activity;
import android.content.Context;
import android.graphics.Rect;
import android.util.Log;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.AbsoluteLayout;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import com.google.android.libraries.ads.mobile.sdk.MobileAds;
import com.google.android.libraries.ads.mobile.sdk.banner.AdSize;
import com.google.android.libraries.ads.mobile.sdk.banner.AdView;
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAd;
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAdRequest;
import com.google.android.libraries.ads.mobile.sdk.common.AdLoadCallback;
import com.google.android.libraries.ads.mobile.sdk.common.LoadAdError;
import com.google.android.libraries.ads.mobile.sdk.common.RequestConfiguration;
import com.google.android.libraries.ads.mobile.sdk.initialization.InitializationConfig;
import com.google.android.libraries.ads.mobile.sdk.nativead.MediaView;
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAd;
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdLoader;
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdLoaderCallback;
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdRequest;
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdView;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Draws Google's ads over the empty spaces that public/js/ads.js keeps free in the page.
 * The ads are children of the WebView, so they scroll together with the page.
 */
class AdSpaces {
    private static final String TAG = "SocialAds";

    /** The part of the bridge that the page uses. Its calls arrive on a background thread. */
    class Bridge {
        /** The height an ad needs at this width, both in dp, or 0 when there are no ads. */
        @JavascriptInterface
        public int adHeight(String kind, int width) {
            if (!BuildConfig.ADS || off) return 0;
            activity.runOnUiThread(AdSpaces.this::askConsent);
            if ("banner".equals(kind)) return bannerSize(width).getHeight();
            float text = Math.max(1f, activity.getResources().getConfiguration().fontScale);
            return Math.round(56 + 132 * text + (width - 24) * 9f / 16f);
        }

        @JavascriptInterface
        public void placeAds(String json) {
            activity.runOnUiThread(() -> place(json));
        }

        /** Whether the member must be able to change their choice about ads (for example in the EU). */
        @JavascriptInterface
        public boolean adChoices() {
            return BuildConfig.ADS && consent().getPrivacyOptionsRequirementStatus()
                == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
        }

        @JavascriptInterface
        public void openAdChoices() {
            activity.runOnUiThread(() ->
                UserMessagingPlatform.showPrivacyOptionsForm(activity, error -> { }));
        }
    }

    private final Activity activity;
    private final WebView webView;
    private final Map<Integer, Space> spaces = new HashMap<>();

    private boolean asked;
    private boolean starting;
    private boolean ready;
    // Also read on the bridge's thread.
    private volatile boolean off;

    AdSpaces(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        webView.setOnScrollChangeListener((view, x, y, oldX, oldY) -> {
            for (Space space : spaces.values()) space.clip();
        });
    }

    private ConsentInformation consent() {
        return UserMessagingPlatform.getConsentInformation(activity);
    }

    private AdSize bannerSize(int width) {
        return AdSize.getLargeAnchoredAdaptiveBannerAdSize(activity, width);
    }

    // ---- Permission first, then Google's SDK ----

    private void askConsent() {
        if (asked) return;
        asked = true;
        consent().requestConsentInfoUpdate(activity, new ConsentRequestParameters.Builder().build(),
            () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, error -> consentKnown()),
            error -> {
                Log.w(TAG, "Consent: " + error.getErrorCode() + " " + error.getMessage());
                consentKnown();
            });
        // The choice from an earlier visit is enough to start.
        if (consent().canRequestAds()) start();
    }

    private void consentKnown() {
        if (consent().canRequestAds()) start();
        else turnOff();
    }

    private void turnOff() {
        off = true;
        for (Integer id : new HashSet<>(spaces.keySet())) failed(id);
    }

    private void start() {
        if (starting) return;
        starting = true;
        Context app = activity.getApplicationContext();
        new Thread(() -> {
            // Social does not ask for ages, so only ads fit for general audiences.
            RequestConfiguration rules = new RequestConfiguration.Builder()
                .setMaxAdContentRating(RequestConfiguration.MaxAdContentRating.MAX_AD_CONTENT_RATING_G)
                .build();
            MobileAds.initialize(app, new InitializationConfig.Builder(BuildConfig.ADMOB_APP)
                .setRequestConfiguration(rules).build());
            activity.runOnUiThread(() -> {
                ready = true;
                for (Space space : spaces.values()) space.load();
            });
        }).start();
    }

    // ---- The spaces ----

    private void place(String json) {
        if (activity.isDestroyed() || off) return;
        try {
            JSONArray list = new JSONArray(json);
            Set<Integer> wanted = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                int id = item.getInt("id");
                wanted.add(id);
                Space space = spaces.get(id);
                if (space == null) {
                    space = new Space(id, item.getString("kind"));
                    spaces.put(id, space);
                    webView.addView(space);
                    space.place(item);
                    if (ready) space.load();
                } else {
                    space.place(item);
                }
            }
            for (Integer id : new HashSet<>(spaces.keySet())) if (!wanted.contains(id)) remove(id);
        } catch (JSONException error) {
            clear();
        }
    }

    private void remove(int id) {
        Space space = spaces.remove(id);
        if (space == null) return;
        webView.removeView(space);
        space.destroy();
    }

    private void failed(int id) {
        if (!spaces.containsKey(id)) return;
        remove(id);
        webView.evaluateJavascript("rajanAdFailed(" + id + ")", null);
    }

    /** Another page opens, or the app closes. */
    void clear() {
        for (Integer id : new HashSet<>(spaces.keySet())) remove(id);
    }

    @SuppressWarnings("deprecation") // A WebView still lays out its children this way.
    private static AbsoluteLayout.LayoutParams at(int x, int y, int width, int height) {
        return new AbsoluteLayout.LayoutParams(width, height, x, y);
    }

    private class Space extends FrameLayout {
        private final int id;
        private final String kind;
        private final int slop = ViewConfiguration.get(activity).getScaledTouchSlop();
        private int top;
        private int bottom;
        private boolean covered;
        private boolean loading;
        private AdView banner;
        private NativeAd nativeAd;
        private NativeAdView nativeView;
        private float downX;
        private float downY;

        Space(int id, String kind) {
            super(activity);
            this.id = id;
            this.kind = kind;
        }

        void place(JSONObject item) throws JSONException {
            top = item.getInt("y");
            bottom = item.getInt("bottom");
            covered = item.getBoolean("covered");
            setLayoutParams(at(item.getInt("x"), top, item.getInt("width"), item.getInt("height")));
            clip();
        }

        /** Nothing of the ad may show, or be tapped, over the page's bottom bar. */
        void clip() {
            int height = Math.min(getLayoutParams().height, webView.getScrollY() + bottom - top);
            boolean shown = !covered && height > 0;
            if (shown) setClipBounds(new Rect(0, 0, getLayoutParams().width, height));
            setVisibility(shown ? VISIBLE : INVISIBLE);
        }

        void load() {
            if (loading) return;
            loading = true;
            if ("banner".equals(kind)) loadBanner();
            else loadNative();
        }

        private void loadBanner() {
            float density = getResources().getDisplayMetrics().density;
            int width = Math.round(getLayoutParams().width / density);
            banner = new AdView(activity);
            addView(banner, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT,
                android.view.Gravity.CENTER));
            banner.loadAd(new BannerAdRequest.Builder(BuildConfig.ADMOB_BANNER, bannerSize(width)).build(),
                new AdLoadCallback<BannerAd>() {
                    @Override
                    public void onAdLoaded(BannerAd ad) { }

                    @Override
                    public void onAdFailedToLoad(LoadAdError error) {
                        Log.w(TAG, kind + ": " + error);
                        activity.runOnUiThread(() -> failed(id));
                    }
                });
        }

        private void loadNative() {
            NativeAdLoader.load(new NativeAdRequest.Builder(BuildConfig.ADMOB_NATIVE,
                Collections.singletonList(NativeAd.NativeAdType.NATIVE)).build(),
                new NativeAdLoaderCallback() {
                    @Override
                    public void onNativeAdLoaded(NativeAd ad) {
                        activity.runOnUiThread(() -> {
                            // The member may have left the screen in the meantime.
                            if (spaces.get(id) == Space.this) show(ad);
                            else ad.destroy();
                        });
                    }

                    @Override
                    public void onAdFailedToLoad(LoadAdError error) {
                        Log.w(TAG, kind + ": " + error);
                        activity.runOnUiThread(() -> failed(id));
                    }
                });
        }

        private void show(NativeAd ad) {
            nativeAd = ad;
            nativeView = (NativeAdView) LayoutInflater.from(activity).inflate(R.layout.native_ad, this, false);

            TextView headline = nativeView.findViewById(R.id.ad_headline);
            headline.setText(ad.getHeadline());
            nativeView.setHeadlineView(headline);

            TextView advertiser = nativeView.findViewById(R.id.ad_advertiser);
            fill(advertiser, ad.getAdvertiser());
            nativeView.setAdvertiserView(advertiser);

            TextView body = nativeView.findViewById(R.id.ad_body);
            fill(body, ad.getBody());
            nativeView.setBodyView(body);

            Button action = nativeView.findViewById(R.id.ad_action);
            fill(action, ad.getCallToAction());
            nativeView.setCallToActionView(action);

            ImageView icon = nativeView.findViewById(R.id.ad_icon);
            if (ad.getIcon() == null) icon.setVisibility(GONE);
            else icon.setImageDrawable(ad.getIcon().getDrawable());
            nativeView.setIconView(icon);

            MediaView media = nativeView.findViewById(R.id.ad_media);
            nativeView.registerNativeAd(ad, media);
            addView(nativeView);
        }

        private void fill(TextView view, String text) {
            view.setText(text);
            view.setVisibility(text == null || text.isEmpty() ? GONE : VISIBLE);
        }

        void destroy() {
            if (banner != null) banner.destroy();
            if (nativeView != null) nativeView.destroy();
            if (nativeAd != null) nativeAd.destroy();
            removeAllViews();
        }

        // ---- A swipe that starts on an ad scrolls the page, a tap belongs to the ad ----

        @Override
        public boolean dispatchTouchEvent(MotionEvent event) {
            // Android still sends taps to the part that is cut off, which is the bottom bar.
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                Rect seen = getClipBounds();
                if (seen != null && !seen.contains((int) event.getX(), (int) event.getY())) return false;
            }
            return super.dispatchTouchEvent(event);
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent event) {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                downX = event.getX();
                downY = event.getY();
            } else if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                float moved = Math.abs(event.getY() - downY);
                if (moved > slop && moved > Math.abs(event.getX() - downX)) {
                    MotionEvent down = MotionEvent.obtain(event.getDownTime(), event.getEventTime(),
                        MotionEvent.ACTION_DOWN, event.getX(), event.getY(), 0);
                    toPage(down);
                    down.recycle();
                    return true;
                }
            }
            return false;
        }

        // An ad must not keep the swipe for itself.
        @Override
        public void requestDisallowInterceptTouchEvent(boolean disallow) { }

        @Override
        public boolean onTouchEvent(MotionEvent event) {
            toPage(event);
            return true;
        }

        private void toPage(MotionEvent event) {
            MotionEvent copy = MotionEvent.obtain(event);
            copy.offsetLocation(getLeft() - webView.getScrollX(), getTop() - webView.getScrollY());
            webView.onTouchEvent(copy);
            copy.recycle();
        }
    }
}
