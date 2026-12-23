plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.shike.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.shike.app"
        // 26 是能同时拿到「通知渠道 + 前台服务类型」和「自适应图标」的最低实用版本，
        // 再往下要为老机型补一堆兼容分支，对这个项目没有收益。
        minSdk = 26
        targetSdk = 35
        versionCode = 9
        versionName = "0.9.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}")
    }

    testOptions {
        // Robolectric 要读 res/ 与 manifest，所以单元测试也得把 Android 资源打进测试 APK
        unitTests.isIncludeAndroidResources = true
        unitTests.isReturnDefaultValues = true
        unitTests.all {
            // Robolectric 默认要去 ~/.m2 下载 android-all 并加文件锁；这台机器上用户目录不可写，
            // 于是改成"离线 + 读仓库内目录"。首次使用把 jar 放进去即可：
            //   org.robolectric:android-all-instrumented:<ver>.jar  ->  shike-android/.robolectric-deps/
            it.systemProperty("robolectric.offline", "true")
            it.systemProperty(
                "robolectric.dependency.dir",
                System.getenv("ROBOLECTRIC_DEPS") ?: "${rootDir}/.robolectric-deps",
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)

    // Compose 版本统一由 BOM 管，避免 ui / material3 各自版本漂移
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)

    // 内核是纯 Kotlin，测试跑在 JVM 上，不碰 Android 运行时
    testImplementation(libs.junit)

    // 界面：Robolectric 跑 Android 运行时，把 ComposeView 直接画成 PNG
    // （见 app/src/test/.../ScreensShotTest.kt）
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.ext.junit)
}
