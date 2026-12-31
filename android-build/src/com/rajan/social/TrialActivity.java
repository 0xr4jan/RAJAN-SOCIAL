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
            boolean off = getIntent().getBooleanExtra("novalidator", false);
            InitializationConfig.Builder c = new InitializationConfig.Builder(BuildConfig.ADMOB_APP);
            if (off) c.setNativeValidatorDisabled();
            MobileAds.initialize(this, c.build());
            String name = "target " + getApplicationInfo().targetSdkVersion + " validator " + !off;
            one(name, b(image).build());
            one(name + " admanager", b("/21775744923/example/native").build());
            one(name + " video", b(video).build());
            Log.i(T, "END");
        }).start();
    }
}
