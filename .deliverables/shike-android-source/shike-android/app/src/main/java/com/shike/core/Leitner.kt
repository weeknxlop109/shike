package com.shike.core

/**
 * 五盒复习（莱特纳）—— 课上丢下的一个问号，课后必须有个去处。
 *
 * 为什么是「五个盒子」而不是「熟练度 0–100」：复习真正要回答的问题是
 * 「什么时候再见它一次」，而盒子只决定间隔（[Config.LEITNER_DAYS]：1、2、4、7、15 天）。
 * 一个分数则要额外解释「82 分为何比 79 分好」——那是不可能解释清楚的，
 * 而解释不了的数字只会让人不再相信这个系统。
 *
 * 三种状态（对应计划书 F5「疑问台账与五盒复习」）：
 * - [STATE_UNDERSTOOD] 已理解：答对，进下一盒，间隔变长；
 * - [STATE_UNRESOLVED] 仍未解：答错，回第 1 盒，明天再见；
 * - [STATE_VERIFYING] 待查证：盒子与到期时间都不动，等下一次证据。
 */

/** 「已理解」：答对后进入下一盒。 */
const val STATE_UNDERSTOOD = "understood"

/** 「仍未解」：答错，回到第 1 盒。也是新建卡片的默认状态。 */
const val STATE_UNRESOLVED = "unresolved"

/**
 * 「待查证」：课上既没听懂、当场也查不了（比如「ξ 唯一吗」要等老师下次课回答）。
 * 这种卡不是「不会」，而是「证据不足」，所以不能当成答错把它打回第 1 盒。
 */
const val STATE_VERIFYING = "verifying"

/**
 * 一天有多少毫秒。这是物理常量（86400 s），不是可调阈值，所以不进 [Config]；
 * 真正可调的「每个盒子隔几天」在 [Config.LEITNER_DAYS] 里。
 */
private const val DAY_MS = 86_400_000L

/**
 * 一张复习卡。
 *
 * @param box 盒子号 1–5，越大间隔越长。
 * @param dueMs 下次该复习的物理时刻（epoch ms）。这是唯一决定「今天复习哪几张」的字段。
 * @param q 卡片正面：当时丢下的那个问号（课上限制 40 字以内，见 [Seed]）。
 * @param a 卡片背面：答案。可以为空——「还没查到答案」本身也是一种需要被看见的状态。
 * @param state 三态之一：[STATE_UNDERSTOOD] / [STATE_UNRESOLVED] / [STATE_VERIFYING]。
 */
data class Card(
    val id: String,
    val box: Int,
    val dueMs: Long,
    val q: String,
    val a: String,
    val state: String = STATE_UNRESOLVED,
)

/**
 * 五盒复习的全部规则。
 *
 * 所有方法都是纯函数：传入卡片、返回新卡片，不改原对象。
 * 这样做不是为了函数式洁癖，而是因为同一张卡可能在手机和平板上各有一份副本，
 * 就地修改会让「合并」变成一件无法推理的事。
 */
object Leitner {

    /**
     * 结一张卡，返回新卡。
     *
     * 待查证（[STATE_VERIFYING]）的卡原样返回：盒子不动、到期时间不动。
     * 为什么这条要单独写死：待查证的含义是「我还不确定」，如果这时也按答错把它
     * 打回第 1 盒，用户会因为「诚实」而被罚——下次他就会把不确定的东西标成已理解，
     * 整个台账的可信度就没了。所以待查证的卡在队列里一直待着，直到拿到证据。
     *
     * 到期时间的方向性：
     * - 答对：新到期时间取 `max(原到期, now + 新盒间隔)`，保证**不回退**。
     *   为什么要 max：设备时钟可能被往回拨（换机、时区、手动改时间），
     *   若直接用 `now + 间隔`，被拨回的钟会让一张卡立刻又到期，反复刷屏。
     * - 答错：到期时间就是 `now + 1 天`，这是唯一允许「提前」的方向。
     *   回到第 1 盒的意思本来就是「明天再来」，若这里也强行保序，
     *   一张从第 5 盒掉下来的卡要在两周后才到期，等于奖励答错。
     *
     * @param correct 用户自评：true = 已理解，false = 仍未解。
     * @param nowMs 当前时刻（epoch ms）。由调用方传入，方便测试与「回到当时」回放。
     */
    fun review(card: Card, correct: Boolean, nowMs: Long): Card {
        if (card.state == STATE_VERIFYING) return card
        if (!correct) {
            // 答错：回第 1 盒。间隔取 Config.LEITNER_DAYS[1]。
            return card.copy(
                box = 1,
                dueMs = nextDueMs(1, nowMs),
                state = STATE_UNRESOLVED,
            )
        }
        val box = minOf(Config.LEITNER_MAX_BOX, maxOf(1, card.box) + 1)
        val due = maxOf(card.dueMs, nextDueMs(box, nowMs))
        return card.copy(box = box, dueMs = due, state = STATE_UNDERSTOOD)
    }

    /**
     * 今天该复习的卡：只取 [Card.dueMs] ≤ [nowMs] 的，越早到期越靠前。
     *
     * 排序加了 id 作为第二关键字：两张卡同一毫秒到期时，不能依赖输入顺序——
     * 手机和平板上列表顺序如果不一样，用户会以为两张卡不是同一批。
     *
     * 待查证的卡不在这里被剔除：它们的到期时间是冻结的，一旦到期就一直留在队列里。
     * 这正是想要的——「待查证」不该因为等得久而悄悄消失。
     */
    fun due(cards: List<Card>, nowMs: Long): List<Card> =
        cards.filter { it.dueMs <= nowMs }
            .sortedWith(compareBy({ it.dueMs }, { it.id }))

    /** 盒号对应的间隔天数。盒号越界时钳到 1–5，避免 [Config.LEITNER_DAYS] 取空。 */
    fun intervalDays(box: Int): Long {
        val b = box.coerceIn(1, Config.LEITNER_MAX_BOX)
        return (Config.LEITNER_DAYS[b] ?: 1).toLong()
    }

    /** 从 [fromMs] 起算，盒 [box] 的下次到期时刻。间隔来自 [Config.LEITNER_DAYS]。 */
    fun nextDueMs(box: Int, fromMs: Long): Long = fromMs + intervalDays(box) * DAY_MS
}
