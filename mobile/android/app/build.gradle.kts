plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "in.finaios.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "in.finaios.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 35
        versionName = "2.2.5"
        buildConfigField(
            "String",
            "EXPECTED_CERT_SHA256",
            "\"AECD0E215D6C3EE15DD08B9CAF117CA450F63F88E3CBD08CC0457507297D106D\""
        )
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    signingConfigs {
        create("release") {
            val envPath = System.getenv("FINAIOS_KEYSTORE_PATH")
            storeFile = if (!envPath.isNullOrBlank()) file(envPath) else file("finaios-release.jks")
            storePassword = System.getenv("FINAIOS_KEYSTORE_PASSWORD") ?: "FinAIOS#Release2026!"
            keyAlias = System.getenv("FINAIOS_KEY_ALIAS") ?: "finaios-release"
            keyPassword = System.getenv("FINAIOS_KEY_PASSWORD") ?: "FinAIOS#Release2026!"
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    testImplementation("junit:junit:4.13.2")
}
