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
        versionCode = 33
        versionName = "2.2.4"
        buildConfigField(
            "String",
            "EXPECTED_CERT_SHA256",
            "\"AECD0E215D6C3EE15DD08B9CAF117CA450F63F88E3CBD08CC0457507297D106D\""
        )
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }

    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.15"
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
    implementation(platform("androidx.compose:compose-bom:2024.06.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.1")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.browser:browser:1.8.0")
    testImplementation("junit:junit:4.13.2")
}
