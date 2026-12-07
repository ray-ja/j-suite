import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing lives OUTSIDE the repo: ~/.junk-android/release.jks + keystore.properties (both chmod 600).
val ksProps = Properties().apply {
    val f = File(System.getProperty("user.home"), ".junk-android/keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
// Square Point of Sale API app id: register the package name + the release SHA-1 in Square's Developer Dashboard,
// then build with -PjunkSquareClientId=sq0idp-... (empty = the Charge button just opens Square).
val squareClientId: String = (project.findProperty("junkSquareClientId") as String?) ?: ksProps.getProperty("squareClientId", "")
val baseUrl: String = (project.findProperty("junkBaseUrl") as String?) ?: "https://app.jsuite.dev"

android {
    namespace = "com.obxjunkco.crew"
    compileSdk = 34
    buildToolsVersion = "34.0.0"

    defaultConfig {
        applicationId = "com.obxjunkco.crew"
        minSdk = 26
        targetSdk = 34
        versionCode = 11
        versionName = "1.5.5"
        buildConfigField("String", "BASE_URL", "\"$baseUrl\"")
        buildConfigField("String", "SQUARE_CLIENT_ID", "\"$squareClientId\"")
    }
    buildFeatures { buildConfig = true }

    signingConfigs {
        create("release") {
            if (ksProps.getProperty("storeFile") != null) {
                storeFile = File(ksProps.getProperty("storeFile"))
                storePassword = ksProps.getProperty("storePassword")
                keyAlias = ksProps.getProperty("keyAlias")
                keyPassword = ksProps.getProperty("keyPassword")
            }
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
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}
