plugins {
    id("com.android.application") version "9.4.0"
}

// Google's own test ads: https://developers.google.com/admob/android/test-ads
val testAds = listOf(
    "ca-app-pub-3940256099942544~3347511713",
    "ca-app-pub-3940256099942544/9214589741",
    "ca-app-pub-3940256099942544/2247696110",
)
// The real ones, from gradle.properties. Until all three are there, a release shows no ads.
val realAds = listOf("admob.app", "admob.banner", "admob.native")
    .map { providers.gradleProperty(it).getOrElse("") }

val site = providers.gradleProperty("site").getOrElse("https://0xr4jan.github.io/RAJAN-SOCIAL/")

fun com.android.build.api.dsl.ApplicationBuildType.ads(ids: List<String>) {
    val on = ids.all { it.isNotBlank() }
    buildConfigField("boolean", "ADS", "$on")
    listOf("ADMOB_APP", "ADMOB_BANNER", "ADMOB_NATIVE").zip(ids).forEach { (name, id) ->
        buildConfigField("String", name, "\"$id\"")
    }
    manifestPlaceholders["admobApp"] = if (on) ids[0] else testAds[0]
}

android {
    namespace = "com.rajan.social"
    compileSdk = 36
    // The app is plain Java.
    enableKotlin = false

    defaultConfig {
        applicationId = "com.rajan.social"
        // The ads SDK needs Android 7.
        minSdk = 24
        // Unchanged from the hand-made build. Google Play needs 36, which also changes how
        // the status bar and the Back button work, so raise it together with those.
        targetSdk = 28
        versionCode = 21
        versionName = "60"
        manifestPlaceholders["appLabel"] = "Social"
        // New versions of the pages come from here. check-update.mjs uses a site of its own.
        buildConfigField("String", "SITE", "\"$site\"")
        manifestPlaceholders["cleartext"] = "${site.startsWith("http://127.0.0.1:")}"
    }

    buildTypes {
        // Installs next to the real app instead of replacing it.
        debug {
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
            manifestPlaceholders["appLabel"] = "Social Test"
            ads(testAds)
        }
        // Not signed here: the release key is never kept in the repository.
        release {
            isMinifyEnabled = false
            ads(realAds)
        }
    }

    sourceSets.named("main") {
        manifest.srcFile("AndroidManifest.xml")
        java.setSrcDirs(listOf("src"))
        res.setSrcDirs(listOf("res"))
        // The same files as the website, so there is no copy to keep up to date.
        assets.setSrcDirs(listOf("../public"))
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        // See targetSdk above.
        disable += "ExpiredTargetSdkVersion"
    }
}

dependencies {
    implementation("com.google.android.libraries.ads.mobile.sdk:ads-mobile-sdk:1.7.0")
    implementation("com.google.android.ump:user-messaging-platform:4.0.0")
}
