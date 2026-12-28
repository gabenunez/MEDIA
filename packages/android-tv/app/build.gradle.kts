plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val uploadStoreFile = providers.gradleProperty("MEDIA_UPLOAD_STORE_FILE")
    .orElse(providers.environmentVariable("MEDIA_UPLOAD_STORE_FILE"))
    .orNull
val uploadStorePassword = providers.gradleProperty("MEDIA_UPLOAD_STORE_PASSWORD")
    .orElse(providers.environmentVariable("MEDIA_UPLOAD_STORE_PASSWORD"))
    .orNull
val uploadKeyAlias = providers.gradleProperty("MEDIA_UPLOAD_KEY_ALIAS")
    .orElse(providers.environmentVariable("MEDIA_UPLOAD_KEY_ALIAS"))
    .orNull
val uploadKeyPassword = providers.gradleProperty("MEDIA_UPLOAD_KEY_PASSWORD")
    .orElse(providers.environmentVariable("MEDIA_UPLOAD_KEY_PASSWORD"))
    .orNull
val uploadSigningValues = listOf(
    uploadStoreFile,
    uploadStorePassword,
    uploadKeyAlias,
    uploadKeyPassword,
)
val hasUploadSigning = uploadSigningValues.all { !it.isNullOrBlank() }
if (uploadSigningValues.any { !it.isNullOrBlank() } && !hasUploadSigning) {
    throw GradleException(
        "Incomplete Play upload signing configuration. Set MEDIA_UPLOAD_STORE_FILE, " +
            "MEDIA_UPLOAD_STORE_PASSWORD, MEDIA_UPLOAD_KEY_ALIAS, and MEDIA_UPLOAD_KEY_PASSWORD.",
    )
}

android {
    namespace = "com.media.app"
    compileSdk = 35

    signingConfigs {
        if (hasUploadSigning) {
            create("release") {
                storeFile = rootProject.file(uploadStoreFile!!)
                storePassword = uploadStorePassword
                keyAlias = uploadKeyAlias
                keyPassword = uploadKeyPassword
            }
        }
    }

    defaultConfig {
        applicationId = "com.media.app"
        minSdk = 21
        targetSdk = 34
        versionCode = 74
        versionName = "1.5.58"
        resValue("bool", "publish_launcher_watch_next", "true")
        resValue("bool", "allow_cleartext_server", "true")
        ndk {
            abiFilters += listOf("armeabi-v7a", "arm64-v8a", "x86", "x86_64")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Play Next requires cross-device and series updates we don't yet publish.
            resValue("bool", "publish_launcher_watch_next", "false")
            resValue("bool", "allow_cleartext_server", "false")
            if (hasUploadSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
        create("sideload") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            resValue("bool", "publish_launcher_watch_next", "true")
            resValue("bool", "allow_cleartext_server", "true")
            matchingFallbacks += "release"
        }
    }

    sourceSets {
        getByName("debug").java.srcDir("src/sideload/java")
    }

    bundle {
        language {
            enableSplit = false
        }
        density {
            enableSplit = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

androidComponents {
    // Play automatic protection requires API 24; sideload keeps API 21.
    beforeVariants(selector().withBuildType("release")) { variant ->
        variant.minSdk = 24
    }
    // This Play ID is separate from the existing sideload and debug installs.
    onVariants(selector().withBuildType("release")) { variant ->
        variant.applicationId.set("app.projectmedia.tv")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.leanback:leanback:1.0.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    implementation("com.google.zxing:core:3.5.3")

    // 1.6 fixes duplicate HEVC samples at the end of MPEG-TS HLS segments.
    val media3Version = "1.6.1"
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:$media3Version")
    implementation("androidx.media3:media3-ui:$media3Version")
    implementation("androidx.media3:media3-datasource:$media3Version")
    implementation("androidx.media3:media3-session:$media3Version")
    implementation("androidx.media3:media3-effect:$media3Version")
    implementation("androidx.profileinstaller:profileinstaller:1.4.1")
    debugImplementation("androidx.tvprovider:tvprovider:1.0.0")
    add("sideloadImplementation", "androidx.tvprovider:tvprovider:1.0.0")

    testImplementation("junit:junit:4.13.2")
}
