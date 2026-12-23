// 确认要用的构建插件与依赖在可达仓库里都存在，避免 Gradle 跑到一半才因为某个坐标不存在而失败。
const checks = [
  ["AGP 8.9.2", "https://dl.google.com/dl/android/maven2/com/android/tools/build/gradle/8.9.2/gradle-8.9.2.pom"],
  ["AGP 8.13.0", "https://dl.google.com/dl/android/maven2/com/android/tools/build/gradle/8.13.0/gradle-8.13.0.pom"],
  ["Kotlin plugin 2.1.20", "https://repo1.maven.org/maven2/org/jetbrains/kotlin/kotlin-gradle-plugin/2.1.20/kotlin-gradle-plugin-2.1.20.pom"],
  ["Kotlin compose plugin 2.1.20", "https://repo1.maven.org/maven2/org/jetbrains/kotlin/plugin/compose/org.jetbrains.kotlin.plugin.compose.gradle.plugin/2.1.20/org.jetbrains.kotlin.plugin.compose.gradle.plugin-2.1.20.pom"],
  ["compose-bom 2025.04.01", "https://dl.google.com/dl/android/maven2/androidx/compose/compose-bom/2025.04.01/compose-bom-2025.04.01.pom"],
  ["compose-bom 2025.09.00", "https://dl.google.com/dl/android/maven2/androidx/compose/compose-bom/2025.09.00/compose-bom-2025.09.00.pom"],
  ["activity-compose 1.10.1", "https://dl.google.com/dl/android/maven2/androidx/activity/activity-compose/1.10.1/activity-compose-1.10.1.pom"],
  ["core-ktx 1.16.0", "https://dl.google.com/dl/android/maven2/androidx/core/core-ktx/1.16.0/core-ktx-1.16.0.pom"],
  ["lifecycle-runtime-compose 2.9.0", "https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-runtime-compose/2.9.0/lifecycle-runtime-compose-2.9.0.pom"],
  ["junit 4.13.2", "https://repo1.maven.org/maven2/junit/junit/4.13.2/junit-4.13.2.pom"],
  ["androidx.test.ext:junit 1.2.1", "https://dl.google.com/dl/android/maven2/androidx/test/ext/junit/1.2.1/junit-1.2.1.pom"],
];

for (const [name, url] of checks) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    console.log(`${name.padEnd(34)} ${r.status === 200 ? "OK" : "HTTP " + r.status}`);
  } catch (e) {
    console.log(`${name.padEnd(34)} FAIL ${e.message}`);
  }
}
