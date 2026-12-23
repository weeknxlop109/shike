package com.shike.core

/**
 * 全部阈值与上限的唯一来源（对应计划书附录 B）。
 *
 * 为什么集中在一处：计划书正文、附录、验证用例三处都引用了这些数字，
 * 一旦散落到各模块里，改一个阈值就得翻五个文件，而且很容易只改了一半。
 * 界面上的「±10 ms」「60% 覆盖」「五盒」都必须从这里取，不允许写字面量。
 */
object Config {
    // —— 时钟与定位 ——
    /** 时基可信度下限：低于它就不再声称自己知道「几点了」。 */
    const val CLOCK_MIN = 0.80

    /** 声学时基：提示音时长与频率。 */
    const val CHIME_MS = 60
    const val CHIME_HZ = 1000.0

    /** 拍照前后各留多大窗口去搜提示音（秒）。 */
    const val SEARCH_WINDOW_S = 2.0

    /** 带通滤波器上下限（二阶巴特沃斯，双向）。 */
    const val BAND_LO_HZ = 800.0
    const val BAND_HI_HZ = 1200.0

    /** 三档时基的可信度：声学 / 网络校正 / 系统时间。 */
    const val CONF_ACOUSTIC = 0.99
    const val CONF_NETWORK = 0.80
    const val CONF_SYSTEM = 0.30

    /** 网络校正可接受的最大往返时延，超过就不如退回系统时间。 */
    const val RTT_OK_MS = 400L

    // —— 置信度与缺口 ——
    /** 高档：≥0.80 不标色。 */
    const val CONF_HIGH = 0.80
    /** 低档：<0.55 标黄并进待确认清单。 */
    const val CONF_LOW = 0.55

    /** 静音多久且其间有翻页，才算「疑似漏录」。 */
    const val SILENT_MS = 120_000L
    /** 照片覆盖不足课件页数的这个比例，就算「疑似缺页」。 */
    const val PAGE_COVER = 0.60
    /** 滑窗长度与窗内低置信占比阈值。 */
    const val WINDOW_MS = 120_000L
    const val LOW_RATIO = 0.40

    // —— 双锚与迁移 ——
    /** 同一张照片判为同簇的感知哈希汉明距离上限。 */
    const val PHASH_HAMMING = 8
    /** 上下文指纹取前后各多少个字符。 */
    const val ANCHOR_CTX = 40
    /** 分块哈希的块大小（字节）。 */
    const val CHUNK_BYTES = 512

    // —— 同步 ——
    /** 弱网攒批窗口：攒满多久发一次。 */
    const val SYNC_BATCH_MS = 2_000L
    /** 恢复连接后多久必须完成合并（SLA）。 */
    const val MERGE_SLA_MS = 5_000L
    /** 三档判定：丢包率与往返时延。 */
    const val LOSS_ONLINE = 0.05
    const val LOSS_WEAK = 0.30
    const val RTT_WEAK_MS = 1_200L

    // —— 复习（五盒） ——
    /** 盒子 → 间隔天数。答对进下一盒，答错回第 1 盒，待查证不动。 */
    val LEITNER_DAYS = mapOf(1 to 1, 2 to 2, 3 to 4, 4 to 7, 5 to 15)
    const val LEITNER_MAX_BOX = 5

    // —— 接力 ——
    /** 接力包有效期（小时）。 */
    const val RELAY_TTL_HOURS = 24L
    /** 接力卡只放三件事。 */
    const val HANDOFF_SIZE = 3

    // —— 现场文档上限（表 2-3） ——
    const val LIMIT_ID = 64
    const val LIMIT_COURSE = 64
    const val LIMIT_SESSION = 64
    const val LIMIT_MATERIAL = 8
    const val LIMIT_ANCHOR = 200
    const val LIMIT_EDGES = 400
    const val LIMIT_PROGRESS_BYTES = 256
    const val LIMIT_INTENT = 140
    const val LIMIT_TODOS = 20
    /** 现场文档（不含材料原文件）上限，单位 KB。 */
    const val SCENE_MAX_KB = 4

    /** 提示音相关：采样率统一 16 kHz，够 1 kHz 一个倍频程，又不至于太占内存。 */
    const val SAMPLE_RATE = 16_000
}
