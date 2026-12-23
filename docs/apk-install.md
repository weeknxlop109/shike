# 装不上 / 打不开时的排查顺序

产物：`shike-android/app/build/outputs/apk/debug/app-debug.apk`

| 项 | 值 |
| --- | --- |
| 包名 | `com.shike.app` |
| 版本 | `0.9.0`（versionCode 9） |
| 大小 | **10,541,869 字节**（10.05 MiB / 10.54 MB） |
| SHA-256 | `9288C77E2D4FC08CEFAEF562731C9887F7202F4408D7473FD752CED8245358B6` |
| 签名 | v2（Android Debug 证书，指纹 `a32aefde…e109`） |
| minSdk / targetSdk | 26 / 35 |

这份 APK 本身在构建侧已经验过：v2 签名通过、4 字节对齐通过、120 个 zip 条目全部可读、
10 个 dex 齐全，并且 `LaunchSmokeTest` 在 Robolectric 里真的启动了 `MainActivity`
（走 `ShikeApplication.onCreate → enableEdgeToEdge → setContent → ShikeRoot` 整条链路）
并画出了界面。所以「装不上」几乎一定是**传输**或**机型状态**的问题，不是代码的问题。

## 症状 → 原因

### 1. 提示「应用未安装」（没有别的字）

最常见的一种：**手机上已经装着包名相同、但签名不同的旧版本**。
debug 包的签名来自本机的
`.toolchain/android-home/debug.keystore`；只要这个 APK 换过机器构建，
或者装过某个改过包名的旧演示包，签名就对不上，系统会拒绝覆盖安装。

```text
adb install 时的真实错误码是 INSTALL_FAILED_UPDATE_INCOMPATIBLE
```

处理：**先在手机上卸载「拾课」**（设置 ▸ 应用 ▸ 拾课 ▸ 卸载），再装新的。
卸载不会丢东西——所有现场数据都在 `filesDir/shike` 里，跟着安装一起清掉；
真要保留就先在「我的」屏（`DeviceScreen`）导出一次。

### 2. 提示「解析软件包出现问题」/「安装包解析失败」

这是**文件本身不完整**，不是签名问题。典型来源：微信 / QQ 传文件时被改名、
被截断，或者下载中断。特征是手机上的文件大小对不上上表的 10,541,869 字节。

处理：

1. 用数据线 / U 盘拷，不要用微信传 `app-debug.apk`；
2. 拷完在手机上确认大小是 10.05 MiB（10541869 字节）；
3. 或者把手机上的那个文件再拷回电脑，跑一次校验：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\apk_check.ps1 <拷回来的.apk>
```

SHA-256 与上表不一致 = 这份拷贝坏了，重新传。

### 3. 提示「不允许安装未知来源应用」

设置 ▸ 应用 ▸ 特殊权限 ▸ 安装未知应用 ▸ 给「文件管理」或浏览器打开开关。

### 4. 系统版本太低

`minSdk 26`，即 **Android 8.0** 起步。Android 7 及以下会直接解析失败。

## 最稳的安装方式

手机用数据线连电脑、开「USB 调试」，然后：

```powershell
# 本机 adb 在 .toolchain/android-sdk/platform-tools
$adb = '.toolchain\android-sdk\platform-tools\adb.exe'
& $adb devices
& $adb install -r -d shike-android\app\build\outputs\apk\debug\app-debug.apk
```

`adb install` 会把失败原因直接打出来（`INSTALL_FAILED_*`），
比系统那句笼统的「应用未安装」有用得多。启动即退的话再看：

```powershell
& $adb logcat -d AndroidRuntime:E "*:S"
```

### 关于 `-r -d`

`-r` 覆盖安装（保留数据），`-d` 允许 versionCode 降低。
真遇到签名冲突时 `-r` 也会失败，那时仍然要先卸载。

## 构建侧的两个坑（已修）

- `tools/build.ps1` 原本把 fork 出来的 JVM tmpdir 指到 `E:\dswork\tmp`，
  这在 DSH 沙箱下是工作区之外，Kotlin 编译器会报
  `AccessDeniedException: kotlin-compiler-in-hie-*.alive`。
  已改为 `.toolchain/tmp`（工作区内）。
- `app/src/test/.../LaunchSmokeTest.kt`：启动链路的回归用例，跑法

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 :app:testDebugUnitTest --tests "com.shike.app.LaunchSmokeTest"
```
