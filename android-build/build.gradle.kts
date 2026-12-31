plugins {
    id("com.android.application") version "9.4.0"
}

android {
    namespace = "com.rajan.social"
    compileSdk = 36
    // The app is plain Java.
    enableKotlin = false

    defaultConfig {
        applicationId = "com.rajan.social"
        minSdk = 23
        // Unchanged from the hand-made build. Google Play needs 36, which also changes how
        // the status bar and the Back button work, so raise it together with those.
        targetSdk = 28
        versionCode = 14
        versionName = "34"
        manifestPlaceholders["appLabel"] = "Social"
    }

    buildTypes {
        // Installs next to the real app instead of replacing it.
        debug {
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
            manifestPlaceholders["appLabel"] = "Social Test"
        }
        // Not signed here: the release key is never kept in the repository.
        release {
            isMinifyEnabled = false
        }
    }

    sourceSets.named("main") {
        manifest.srcFile("AndroidManifest.xml")
        java.setSrcDirs(listOf("src"))
        res.setSrcDirs(listOf("res"))
        // The same files as the website, so there is no copy to keep up to date.
        assets.setSrcDirs(listOf("../public"))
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
