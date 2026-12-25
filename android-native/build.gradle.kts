buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        // Override AGP 9.2.1's bundled KGP 2.2.10 so the compiler reads Kotlin 2.4.0 metadata
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.0")
    }
}

plugins {
    id("com.android.application") version "9.2.1" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.0" apply false
}
