plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// A release run (`.github/workflows/fdroid-repo.yml`, `release.yml`) passes
// `-PauralisVersionCode=<n> -PauralisVersionName=<version>`, derived from the pushed tag by
// `scripts/fdroid-versioncode.mjs` (versionCode is the tag's position in semver order, so it
// always increases). Every other build passes neither and gets these fallbacks.
val releaseVersionCode = (project.findProperty("auralisVersionCode") as String?)?.toIntOrNull() ?: 1
val releaseVersionName = (project.findProperty("auralisVersionName") as String?) ?: "0.1.0"

// The Auralis server the app signs in to: `-PauralisServer=<url>`, which the release workflows
// pass from the `AURALIS_SERVER` secret, since the repo is public and names no host. A release
// build without it fails; any other build falls back to the local server a debug build reaches
// over `adb reverse`. An instrumented test names its own with the `auralisServer`
// instrumentation argument (ServerConfig.from).
val namedServer = (project.findProperty("auralisServer") as String?)?.takeIf { it.isNotBlank() }
val defaultServer = namedServer ?: "http://127.0.0.1:8787"
val releaseTasks = setOf("${project.path}:packageRelease", "${project.path}:bundleRelease")
gradle.taskGraph.whenReady {
    if (namedServer == null && allTasks.any { it.path in releaseTasks }) {
        throw GradleException(
            "A release build needs the server it signs in to: pass -PauralisServer=<url>."
        )
    }
}

android {
    namespace = "net.develivarr.auralis"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.develivarr.auralis"
        minSdk = 26
        targetSdk = 35
        versionCode = releaseVersionCode
        versionName = releaseVersionName
        buildConfigField("String", "AURALIS_SERVER", "\"$defaultServer\"")
    }

    signingConfigs {
        // The app signing key, not the F-Droid repo index key (`FDROID_REPO_*`); see
        // docs/FDROID_REPO.md. The release workflows decode a base64 secret to a file and export
        // these four env vars before invoking Gradle.
        //
        // Android ties app identity to applicationId + signing certificate, so this key is a
        // one-way door: a changed certificate makes the next install fail with
        // INSTALL_FAILED_UPDATE_INCOMPATIBLE. CI must never generate one.
        create("release") {
            val keystoreFile = System.getenv("ANDROID_KEYSTORE_FILE")
            if (keystoreFile != null && keystoreFile.isNotBlank() && file(keystoreFile).exists()) {
                storeFile = file(keystoreFile)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            } else {
                // Every local build and every branch CI run takes this path. Loud on purpose:
                // a silent fallback is how an un-updatable APK would ship unnoticed.
                logger.warn(
                    "ANDROID_KEYSTORE_FILE is not set or not readable — the release build " +
                        "type will be DEBUG-SIGNED, not distributable. See docs/FDROID_REPO.md."
                )
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            // Debug signing when no release key was configured above: an APK AGP refuses to sign
            // is worse than one that is merely not distributable.
            signingConfig = if (signingConfigs.getByName("release").storeFile != null) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(project(":sonora"))
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.material3)
    // BasicText, for a generated page's plain text children.
    implementation(libs.androidx.foundation)
    // The generated nav graph's typed routes (generated/nav/AuralisNavGraph.kt).
    implementation(libs.androidx.navigation.compose)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    // The server's API, the bearer added per call (api/ApiClient.kt).
    implementation(libs.okhttp)
    // The player (play/Playback.kt): ExoPlayer, its HLS source for a transcode, and its OkHttp
    // data source, and no Media3 module that brings video (ui, effect, the decoder extensions),
    // per 09-arch.md.
    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.datasource.okhttp)
}
