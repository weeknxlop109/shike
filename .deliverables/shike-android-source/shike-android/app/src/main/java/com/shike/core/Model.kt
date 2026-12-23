package com.shike.core

/**
 * 现场（scene）—— 唯一的真相源。
 *
 * 一个现场同时是「课内的时间轴 + 证据边」与「课间的进度 + 未完成动作」。
 * 除它以外的三栏时间轴、复习卡片、接力卡、导出页、周报，全部是它的投影，
 * 所以这里的字段增删必须先想清楚「哪几个投影会跟着变」。
 */

/** 现场文档版本。结构一旦改动就要加一，旧副本靠它决定怎么读。 */
const val SCHEMA_VERSION = 1

/**
 * Lamport 时间戳：先比计数，计数相同再比设备标识。
 *
 * 为什么不是物理时间：多机离线时物理钟不可信，拿它做「谁更晚」的裁决
 * 会得出不确定的结果——A 比 B 晚、B 比 C 晚、C 又比 A 晚。计数加设备标识
 * 是偏序，任意两台设备算出的结论一致。
 */
data class Stamp(val n: Int, val dev: String) : Comparable<Stamp> {
    override fun compareTo(other: Stamp): Int {
        if (n != other.n) return n.compareTo(other.n)
        return dev.compareTo(other.dev)
    }

    companion object {
        val ZERO = Stamp(0, "")
    }
}

/** 材料（课件）：只留指纹与元信息，原文件不进现场文档。 */
data class Material(
    val fp: String,
    val title: String,
    val pages: Int,
    val kind: String = "pdf",
)

/**
 * 锚点：把「课件上的一个位置」与「录音里的一个时刻」钉在一起。
 *
 * ctx / chunk 是改版迁移用的两条退路：课件换了版本，先比上下文指纹，
 * 指纹对不上再比分块哈希，都对不上就显式写「位置待确认」——
 * 绝不允许按页码猜一个位置悄悄跳过去。
 */
data class Anchor(
    val id: String,
    val page: Int,
    val x: Float,
    val tMs: Long,
    val ctx: String,
    val chunk: String,
    val conf: Double,
    val t: Stamp = Stamp.ZERO,
)

/** 证据边：一条笔记 / 一句疑问 ↔ 一个锚点。 */
data class Edge(
    val id: String,
    val from: String,
    val to: String,
    val kind: String = KIND_PAIR,
    val text: String = "",
    val t: Stamp = Stamp.ZERO,
    val deleted: Boolean = false,
    val snapshot: Edge? = null,
) {
    companion object {
        const val KIND_PAIR = "pair"
        const val KIND_QUESTION = "question"
    }
}

/** 未完成动作。完成态是单向的：勾上就不会因为合并被撤回。 */
data class Todo(
    val id: String,
    val text: String,
    val done: Boolean = false,
    val t: Stamp = Stamp.ZERO,
    val deleted: Boolean = false,
    val dueMs: Long? = null,
)

/** 参与过这个现场的设备。四元组决定了它能做什么动作。 */
data class Device(
    val id: String,
    val name: String,
    val kind: String = KIND_PHONE,
    val net: String = "online",
    val battery: Int = 100,
) {
    companion object {
        const val KIND_PHONE = "phone"
        const val KIND_TABLET = "tablet"
        const val KIND_DESKTOP = "desktop"
    }
}

/** 进度字段：值是数字（页码、段号、毫秒），带自己的时间戳。 */
data class NumField(val v: Double, val t: Stamp)
data class TextField(val v: String, val t: Stamp)

/** 意图：我此刻在哪、想做什么。接力卡第一句话就从这里来。 */
data class Intent(val v: String = "", val t: Stamp = Stamp.ZERO)

/** 由现场推导出来的核对进度，不参与业务逻辑，只用于显示。 */
data class Derived(
    val stale: List<String> = emptyList(),
    val checked: Int = 0,
    val total: Int = 0,
)

/**
 * 现场。
 *
 * progress 的键固定为 page / seg / tMs 三个，用 Map 是为了让合并逻辑
 * 对「以后又加了一个进度字段」保持无感。
 */
data class Scene(
    val schema: Int = SCHEMA_VERSION,
    val id: String,
    val course: String = "",
    val session: String = "",
    val startedAt: Long = 0,
    val durationMs: Long = 0,
    val material: List<Material> = emptyList(),
    val anchor: List<Anchor> = emptyList(),
    val edges: List<Edge> = emptyList(),
    val progress: Map<String, NumField> = emptyMap(),
    val intent: Intent = Intent(),
    val todos: List<Todo> = emptyList(),
    val devices: List<Device> = emptyList(),
    val clock: Stamp = Stamp.ZERO,
    val derived: Derived = Derived(),
)

/** 投影：从现场取出「此刻该做什么」所需的最小事实集。 */
data class Projection(
    val page: Int,
    val seg: Int,
    val tMs: Long,
    val intent: String,
    val liveEdges: List<Edge>,
    val anchorOf: Map<String, Anchor>,
    val openTodos: List<Todo>,
    val weakAnchors: List<Anchor>,
)

/** 合并审计日志的一条：任何自动裁决都得能解释、能回滚。 */
data class AuditEntry(
    val rule: String,
    val target: String,
    val chose: String,
    val why: String,
    val at: Long,
)

/** 待裁决队列的一条：结构性冲突不进自动合并。 */
data class PendingItem(
    val kind: String,
    val target: String,
    val left: String,
    val right: String,
    val why: String,
)

data class MergeResult(
    val scene: Scene,
    val audit: List<AuditEntry>,
    val pending: List<PendingItem>,
)
