package com.rajan.social;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import com.google.android.libraries.ads.mobile.sdk.MobileAds;
import com.google.android.libraries.ads.mobile.sdk.common.*;
import com.google.android.libraries.ads.mobile.sdk.initialization.InitializationConfig;
import com.google.android.libraries.ads.mobile.sdk.nativead.*;
import java.util.*;
import java.util.concurrent.*;

public class TrialActivity extends Activity {
    static final String T = "SocialTrial";
    void one(String name, NativeAdRequest request) {
        CountDownLatch done = new CountDownLatch(1);
        runOnUiThread(() -> NativeAdLoader.load(request, new NativeAdLoaderCallback() {
            @Override public void onNativeAdLoaded(NativeAd ad) { Log.i(T, name + " LOADED " + ad.getHeadline()); done.countDown(); }
            @Override public void onAdFailedToLoad(LoadAdError e) { Log.i(T, name + " FAILED " + e.getCode()); done.countDown(); }
        }));
        try { if (!done.await(20, TimeUnit.SECONDS)) Log.i(T, name + " TIMEOUT"); } catch (InterruptedException e) { }
    }
    NativeAdRequest.Builder b(String unit) { return new NativeAdRequest.Builder(unit, Collections.singletonList(NativeAd.NativeAdType.NATIVE)); }
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String image = "ca-app-pub-3940256099942544/2247696110", video = "ca-app-pub-3940256099942544/1044960115";
        new Thread(() -> {
            MobileAds.initialize(this, new InitializationConfig.Builder(BuildConfig.ADMOB_APP).build());
            one("plain", b(image).build());
            one("plain2", b(image).build());
            one("video", b(video).build());
            one("noimages", b(image).disableImageDownloading().build());
            one("muted", b(image).setVideoOptions(new VideoOptions.Builder().setStartMuted(true).build()).build());
            MobileAds.setRequestConfiguration(new RequestConfiguration.Builder().setMaxAdContentRating(RequestConfiguration.MaxAdContentRating.MAX_AD_CONTENT_RATING_G).build());
            one("ratingG", b(image).build());
            MobileAds.setRequestConfiguration(new RequestConfiguration.Builder().setMaxAdContentRating(RequestConfiguration.MaxAdContentRating.MAX_AD_CONTENT_RATING_T).build());
            one("ratingT", b(image).build());
            Log.i(T, "END");
        }).start();
    }
}
