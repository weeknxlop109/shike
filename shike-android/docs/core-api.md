# 内核 API 契约（Kotlin）

本文件是 Android 版内核的接口约定。界面层只依赖这里列出的类型与函数，
内核内部怎么实现不暴露出去。所有文件包名 `com.shike.core`，纯 Kotlin，
**不允许出现任何 `android.*` 或 `androidx.*` 导入**——这样才能在 JVM 单元测试里直接跑，
也是「引擎与数据分离」（计划书 2.5 O4）的落地方式。

已由负责人写好、不要修改的文件：
- `Config.kt` —— 全部阈值（附录 B 的唯一来源）
- `Model.kt` —— `Scene` / `Anchor` / `Edge` / `Todo` / `Stamp` / `MergeResult` 等
- `SceneOps.kt` —— 编辑操作与 `project()`；`String.takeBytes()` / `String.utf8Size()`
- `SceneMerge.kt` —— 四规则合并 `SceneMerge.merge()`

下列签名必须严格照此实现，界面按它调用。

## TimeBase.kt — 声学时基

```kotlin
enum class ClockTier(val label: String) { ACOUSTIC, NETWORK, SYSTEM }
data class LagEstimate(val lagMs: Long, val conf: Double, val tier: ClockTier, val why: String)
object TimeBase {
    fun chime(fs: Int = Config.SAMPLE_RATE): DoubleArray
    fun bandpass(x: DoubleArray, fs: Int): DoubleArray
    fun crossCorrelate(x: DoubleArray, y: DoubleArray, maxLagSamples: Int): Int
    /** recording 是录音端波形；expectedAtMs 是拍照时刻在这段录音里「大致」该出现的位置。 */
    fun estimate(recording: DoubleArray, fs: Int, expectedAtMs: Long, rttMs: Long?): LagEstimate
}
```

## Anchors.kt — 双锚定位与改版迁移

```kotlin
enum class MigrateLevel(val label: String) { FINGERPRINT, CHUNK, PAGE_COORD, UNCONFIRMED }
data class PageText(val page: Int, val text: String)
data class Relocated(val anchorId: String, val page: Int, val tMs: Long,
                     val level: MigrateLevel, val conf: Double, val note: String)
object Anchors {
    fun fingerprint(ctx: String): String
    fun chunkHash(text: String): String
    fun contextOf(text: String, focus: Int, ctxLen: Int = Config.ANCHOR_CTX): String
    fun relocate(anchor: Anchor, newPages: List<PageText>): Relocated
}
```

## Quality.kt — 置信度、缺口、待确认清单

```kotlin
enum class Band(val label: String) { HIGH, MID, LOW }
enum class CheckState(val label: String) { PASS, FAIL, UNKNOWN }
data class Segment(val startMs: Long, val endMs: Long, val conf: Double,
                   val text: String, val pageTurn: Boolean = false)
data class Gap(val kind: String, val startMs: Long, val endMs: Long, val why: String)
data class CheckItem(val id: String, val kind: String, val title: String, val detail: String,
                     val state: CheckState, val tMs: Long, val page: Int, val stale: Boolean = false)
data class Tally(val pass: Int, val fail: Int, val unknown: Int)
object Quality {
    fun band(conf: Double): Band
    fun segmentConf(avgLogProb: Double, noSpeechProb: Double): Double
    fun detectGaps(segments: List<Segment>, photoPages: Set<Int>,
                   materialPages: Int, durationMs: Long): List<Gap>
    fun checklist(scene: Scene, segments: List<Segment> = emptyList(),
                  photoPages: Set<Int> = emptySet()): List<CheckItem>
    fun tally(items: List<CheckItem>): Tally
}
```

## Leitner.kt — 五盒复习

```kotlin
data class Card(val id: String, val box: Int, val dueMs: Long, val q: String,
                val a: String, val state: String = STATE_UNRESOLVED)
object Leitner {
    fun review(card: Card, correct: Boolean, nowMs: Long): Card
    fun due(cards: List<Card>, nowMs: Long): List<Card>
}
```
`state` 三态：`"understood"` / `"unresolved"` / `"verifying"`（待查证）。待查证的卡不动盒、不动到期时间。

## Sync.kt — 三档同步与幂等重放

```kotlin
enum class SyncTier(val label: String) { ONLINE, WEAK, OFFLINE }
data class Op(val id: String, val kind: String, val payload: String, val t: Stamp)
data class Batch(val tier: SyncTier, val ops: List<Op>, val flushAtMs: Long, val why: String)
object Sync {
    fun tier(loss: Double, rttMs: Long): SyncTier
    fun append(log: List<Op>, op: Op): List<Op>
    fun pending(log: List<Op>, nowMs: Long, lastFlushMs: Long): Batch
}
```

## Continuum.kt — 接力包与接力卡

```kotlin
data class Relay(val sceneId: String, val packedAt: Long, val expiresAt: Long,
                 val slices: String, val ops: List<Op>, val payloadKb: Double)
data class HandoffAction(val index: Int, val kind: String, val title: String,
                         val reason: String, val dueMs: Long, val rank: Double)
object Continuum {
    fun pack(scene: Scene, ops: List<Op>, nowMs: Long): Relay
    fun isValid(relay: Relay, nowMs: Long): Boolean
    fun handoff(scene: Scene, cards: List<Card>, nowMs: Long): List<HandoffAction>
}
```
`handoff` 排序键 = 到期紧迫度 × 未完成权重，取前三（`Config.HANDOFF_SIZE`）。

## SceneCodec.kt — 续页序列化

```kotlin
object SceneCodec {
    fun encode(scene: Scene): String
    fun decode(text: String): Scene
    fun sizeKb(scene: Scene): Double
    fun withinBudget(scene: Scene): Boolean
    fun budgetReport(scene: Scene): String
}
```
不引入 kotlinx.serialization，手写一个够用的 JSON 读写；必须能往返。
`budgetReport` 在超预算时要说清**超在哪**（哪一段占了多少字节）。

## Exporter.kt — 单文件导出

```kotlin
data class ExportResult(val html: String, val sizeKb: Double, val note: String)
object Exporter {
    fun export(scene: Scene, segments: List<Segment> = emptyList(),
               items: List<CheckItem> = emptyList()): ExportResult
}
```
单个自包含 HTML（样式内联、无外链、离线可开），含证据回链与待确认清单。

## Seed.kt — 演示数据

```kotlin
data class Demo(val scene: Scene, val segments: List<Segment>, val cards: List<Card>,
                val photoPages: Set<Int>, val questions: List<String>)
object Seed { fun demo(): Demo }
```
演示现场固定为：高等数学 · 第 7 讲 / 微分中值定理，现场 ID `S-0712`，
约 46 分钟，18 页课件，时间轴覆盖到第 12 页；必须同时含「低置信段」「疑似缺页」「位置待确认」
三种不完美，且序列化后 ≤ 4KB。
