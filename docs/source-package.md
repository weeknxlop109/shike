# 拾课源码包说明

这个目录对应 Android Studio 可直接打开的 `shike-android/` 工程。源码包不包含本机的 Android SDK 路径、Gradle 缓存、构建产物或 Robolectric 下载缓存。

## 打开与运行

1. 解压后用 Android Studio 的 `File ▸ Open` 打开 `shike-android/`。
2. 等待 Gradle 同步；如果本机没有 `local.properties`，Android Studio 会提示选择自己的 Android SDK。
3. 运行 `app`，或执行：

```powershell
cd shike-android
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :app:testDebugUnitTest
```

项目使用 AGP 8.9.2、Gradle 8.13、Kotlin 2.1.20、Compose BOM 2025.04.01，最低 Android 版本为 8.0（API 26）。

## Robolectric 测试依赖

`ScreensShotTest` 和 `LaunchSmokeTest` 使用 Robolectric。为避免默认写入用户目录，本工程将 Robolectric 配置为离线模式，并读取 `shike-android/.robolectric-deps/`；该运行时 JAR（约 207 MB）未放进精简源码包。若要运行全部单元测试，请先从完整项目副本复制 `.robolectric-deps/` 到工程根目录，或把环境变量 `ROBOLECTRIC_DEPS` 指向包含所需 Robolectric Android runtime JAR 的本地目录。仅构建/运行 Android 应用不需要这项测试依赖。

## 产物

APK 输出位置为 `shike-android/app/build/outputs/apk/debug/app-debug.apk`。项目根目录的 `docs/apk-install.md` 记录了当前已验证 APK 的大小、SHA-256、签名和安装排查步骤。
