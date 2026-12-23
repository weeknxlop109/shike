package com.shike.core

import kotlin.math.roundToInt

/**
 * 三档同步 —— 网络好就用增量，网络差就攒批，没有网络就交接力包。
 *
 * 为什么要有「档」而不是一个「在线/离线」开关：断网和弱网对用户的影响完全不同。
 * 断网时数据根本出不去，必须换载体（接力包）；弱网时数据出得去但每一跳都在丢，
 * 一条一条发只会让每次发送都失败一次。前者要换路，后者要攒批——这是两件事。
 *
 * 判定用的门限全部来自 [Config]：
 * - 在线：丢包 < [Config.LOSS_ONLINE]（5%）且往返 < 400 ms；
 * - 弱网：丢包 5%–30% 或往返 400–1200 ms（[Config.LOSS_WEAK] / [Config.RTT_WEAK_MS]）；
 * - 离线：丢包 > 30% 或往返 > 1200 ms。
 *
 * 注意这里的 400 ms 与 [Config.RTT_OK_MS] 是同一个数：网络校正可接受的最大往返时延
 * 和「在线档能忍的往返」本来就是同一件事（超过它就得靠攒批来摊薄握手成本），
 * 所以直接复用同一个常量，不另立一个 400。
 */

/** 同步档位。[label] 是界面直接显示的词——用户不需要知道 CRDT 是什么。 */
enum class SyncTier(val label: String) {
    ONLINE("在线"),
    WEAK("弱网"),
    OFFLINE("离线"),
}

/**
 * 操作日志里的一条。
 *
 * [t] 是 Lamport 时间（先比计数、再比设备标识），用来**排序**，不是物理时间。
 * 这一点很关键：它决定了重放顺序在多机之间是可复现的，而 op 的「多久以前写的」
 * 只能由同步层另记（见 [Batch.why] 与 [Sync.pending] 的说明）。
 */
data class Op(
    val id: String,
    val kind: String,
    val payload: String,
    val t: Stamp,
)

/**
 * 一次待发的批。
 *
 * @param ops 现在就该发出去的操作（为空表示「先别发」）。
 * @param flushAtMs 这批操作最早该发出的时刻。在线档是现在；弱网档是「攒满 2 秒」那一刻；
 *        离线档是「一恢复就发」的那一瞬（此刻，因为恢复时刻不可知）。
 * @param why 一句人话，说明当前档位是**凭什么**判出来的。界面直接显示这句话。
 */
data class Batch(
    val tier: SyncTier,
    val ops: List<Op>,
    val flushAtMs: Long,
    val why: String,
)

/**
 * 三档同步的判定、追加与攒批。
 *
 * 幂等的落点在 [Sync.append]：同一条操作（同一个 id）无论被重放多少次，日志里只有一条。
 * 这比「重放时去比对内容」可靠得多——内容可能被后来的编辑改过，id 不会。
 */
object Sync {

    /**
     * 最近一次观测到的网络状况。
     *
     * 为什么需要这个内部状态：[Sync.pending] 的契约签名只有 (log, nowMs, lastFlushMs)，
     * 没有网络参数；而「要不要现在发」完全由档位决定。所以界面在网络状态变化时
     * 调一次 [setNetwork]，把观测结果留在这里——界面本来也只有一个网络指示灯，
     * 进程内保存一份「当前网络」与它是同构的。
     */
    private var lastLoss: Double = 0.0
    private var lastRtt: Long = 0L

    /** 记录一次网络观测，返回据此判定的档位。界面在网络变化时调用。 */
    fun setNetwork(loss: Double, rttMs: Long): SyncTier {
        lastLoss = loss
        lastRtt = rttMs
        return tier(loss, rttMs)
    }

    /**
     * 判定档位。
     *
     * 边界取「≥ 在线门限 → 不算在线」「> 离线门限 → 才算离线」：
     * 5% 丢包算弱网，30% 丢包仍算弱网，30.1% 才离线——与计划书表 2-4 的
     * 「5–30% / 400–1200 ms」区间写法一致，不留空档也不重叠。
     *
     * 丢包率会被钳到 0–1；非有限值（测量失败的 NaN）一律按最差算成 1.0——
     * 测不出网络有多差时，假装它在线的代价是丢操作，假装它离线只是多攒一会儿。
     */
    fun tier(loss: Double, rttMs: Long): SyncTier {
        val l = if (loss.isFinite()) loss.coerceIn(0.0, 1.0) else 1.0
        val r = if (rttMs > 0L) rttMs else 0L
        if (l < Config.LOSS_ONLINE && r < Config.RTT_OK_MS) return SyncTier.ONLINE
        if (l > Config.LOSS_WEAK || r > Config.RTT_WEAK_MS) return SyncTier.OFFLINE
        return SyncTier.WEAK
    }

    /**
     * 往日志里追加一条操作，同 id 只保留第一条。
     *
     * 为什么保留第一条而不是最后一条：日志是「发生了什么」的账本，
     * 一条 id 相同的操作第二次出现只可能是重放（网络重试、接力包补传、
     * 对端回送），它携带的不是新事实。若用后来的覆盖，那么一条被篡改过的
     * 重放就能改掉已经生效的历史。
     */
    fun append(log: List<Op>, op: Op): List<Op> {
        require(op.id.isNotBlank()) { "操作必须有 id：幂等重放靠它认人" }
        if (log.any { it.id == op.id }) return log
        return log + op
    }

    /**
     * 算出此刻该发什么。
     *
     * 契约签名里没有「每条操作写于何时」——[Op.t] 是 Lamport 计数，不是墙钟。
     * 所以攒批窗口只能锚在 [lastFlushMs] 上：把「上次全部发清的时刻」当窗口起点，
     * 攒满 [Config.SYNC_BATCH_MS]（2 秒）再一起发。代价是某条操作可能多等不到 2 秒，
     * 收益是绝不会半批半批地发——弱网下每一次多余握手都可能是一次失败。
     *
     * 日志约定为「尚未确认的操作」：发送成功后由调用方把已 ack 的条目从 log 里摘掉。
     *
     * @param lastFlushMs 上一次发清的墙钟时刻（epoch ms）。首次发送前传 [nowMs]。
     */
    fun pending(log: List<Op>, nowMs: Long, lastFlushMs: Long): Batch {
        val t = tier(lastLoss, lastRtt)
        // 按 Lamport 排序后再发：对端按同样顺序重放，结果才一致。
        val ops = log.sortedWith(compareBy({ it.t }, { it.id }))

        if (ops.isEmpty()) {
            return Batch(t, emptyList(), nowMs, whyOf(t) + "；没有待发操作")
        }

        return when (t) {
            SyncTier.ONLINE ->
                Batch(t, ops, nowMs, whyOf(t) + "；${ops.size} 条增量立刻发")

            SyncTier.WEAK -> {
                val windowEnd = lastFlushMs + Config.SYNC_BATCH_MS
                if (nowMs >= windowEnd) {
                    Batch(
                        t,
                        ops,
                        nowMs,
                        whyOf(t) + "；已攒满 ${Config.SYNC_BATCH_MS / 1000} 秒，${ops.size} 条一起发",
                    )
                } else {
                    Batch(
                        t,
                        emptyList(),
                        windowEnd,
                        whyOf(t) + "；还差 ${one((windowEnd - nowMs) / 1000.0)} 秒攒满一批，先记在本机",
                    )
                }
            }

            SyncTier.OFFLINE ->
                // 恢复时刻不可知，所以最早可发时刻就是此刻：一恢复就发。
                Batch(
                    t,
                    emptyList(),
                    nowMs,
                    whyOf(t) + "；${ops.size} 条先留在本机，恢复后立刻补传",
                )
        }
    }

    /** 档位的人话解释：说清是哪一个指标把档位压下去的，而不是只说「弱网」。 */
    private fun whyOf(t: SyncTier): String = when (t) {
        SyncTier.ONLINE ->
            "丢包 ${pct(lastLoss)}（< ${pct(Config.LOSS_ONLINE)}）且往返 ${lastRtt} ms" +
                "（< ${Config.RTT_OK_MS} ms）：在线档，边记边到"

        SyncTier.WEAK ->
            weakTrigger() + "：越过了在线档但还没到离线档，" +
                "先记在本机，攒满 ${Config.SYNC_BATCH_MS / 1000} 秒一起送"

        SyncTier.OFFLINE ->
            offlineTrigger() + "：已经到离线档，现在发不出去，操作留在本机，恢复后补传"
    }

    /** 弱网档是被谁触发的——只列真正越线的那个指标。 */
    private fun weakTrigger(): String {
        val parts = mutableListOf<String>()
        if (lastLoss >= Config.LOSS_ONLINE) {
            parts += "丢包 ${pct(lastLoss)}（≥ ${pct(Config.LOSS_ONLINE)}）"
        }
        if (lastRtt >= Config.RTT_OK_MS) {
            parts += "往返 ${lastRtt} ms（≥ ${Config.RTT_OK_MS} ms）"
        }
        if (parts.isEmpty()) parts += "丢包 ${pct(lastLoss)}、往返 ${lastRtt} ms"
        return parts.joinToString("且")
    }

    /** 离线档是被谁触发的。 */
    private fun offlineTrigger(): String {
        val parts = mutableListOf<String>()
        if (lastLoss > Config.LOSS_WEAK) {
            parts += "丢包 ${pct(lastLoss)}（> ${pct(Config.LOSS_WEAK)}）"
        }
        if (lastRtt > Config.RTT_WEAK_MS) {
            parts += "往返 ${lastRtt} ms（> ${Config.RTT_WEAK_MS} ms）"
        }
        if (parts.isEmpty()) parts += "网络已断开"
        return parts.joinToString("且")
    }

    /** 丢包率显示成百分比整数：界面上不需要「12.3%」这种精度。 */
    private fun pct(x: Double): String = (x * 100.0).roundToInt().toString() + "%"

    /** 保留一位小数，避免区域设置影响小数点（不依赖 String.format）。 */
    private fun one(x: Double): String {
        val r = (x * 10.0).roundToInt()
        return "${r / 10}.${r % 10}"
    }
}
