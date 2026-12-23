package com.shike.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 声学时基的行为测试：对齐 `tests/core.test.mjs` 里关于带通、互相关、三档降级的断言，
 * 另外补两条只有真的跑过算法才会踩到的坑——能量差带偏时延、噪声冒充提示音。
 */
class TimeBaseTest {

    /**
     * 计划书对声学时基的精度承诺（±10 ms）。
     *
     * 为什么写在这里而不是 [Config]：Config 收的是「对外承诺的阈值」（60 ms、±2 s、0.99/0.80/0.30），
     * 精度是验收标准而不是运行时阈值，混进去会让人以为界面该拿它做判断。
     */
    private val toleranceMs = 10L

    @Test
    fun `带通不改变长度且压掉直流，通带里的提示音不衰没`() {
        val fs = 8000
        // 0.5 的直流叠一个 1 kHz 正弦：第 1000 个样本上正弦恰好过零，剩下的只能是直流泄漏。
        val x = DoubleArray(2000) { i ->
            0.5 + 0.08 * sin(2.0 * PI * 1000.0 * i.toDouble() / fs.toDouble())
        }
        val y = TimeBase.bandpass(x, fs)
        assertEquals("滤波不许改变长度", x.size.toLong(), y.size.toLong())
        assertTrue("直流必须被压掉，实测 ${y[1000]}", abs(y[1000]) < 0.05)
        val peak = y.maxOrNull() ?: 0.0
        assertTrue("通带内的 1 kHz 不许一起被滤没，实测峰值 $peak", peak > 0.05)
    }

    @Test
    fun `互相关能找回已知时延，且不因能量差异而偏`() {
        val fs = 16000
        val trueLag = 2468
        val ref = TimeBase.chime(fs)
        val recording = DoubleArray(fs * 4)
        for (i in ref.indices) recording[trueLag + i] = ref[i]

        val probe = TimeBase.bandpass(recording, fs)
        val template = TimeBase.bandpass(ref, fs)
        assertEquals("互相关必须落在真实时延上", trueLag.toLong(), TimeBase.crossCorrelate(probe, template, fs * 3).toLong())

        // 话筒增益不同 → 录音整体放大 100 倍。归一化之后峰的位置不许动。
        val loud = DoubleArray(recording.size) { recording[it] * 100.0 }
        val loudLag = TimeBase.crossCorrelate(TimeBase.bandpass(loud, fs), template, fs * 3)
        assertEquals("能量差把时延带偏了", trueLag.toLong(), loudLag.toLong())
    }

    @Test
    fun `提示音：16 kHz 下 60 ms 是 960 个样本，两端收到零`() {
        val chime = TimeBase.chime()
        val expected = (Config.CHIME_MS.toLong() * Config.SAMPLE_RATE / 1000L).toInt()
        assertEquals(expected.toLong(), chime.size.toLong())
        assertEquals(0.0, chime.first(), 1e-12)
        assertEquals(0.0, chime.last(), 1e-12)
        assertTrue("提示音得有能量", chime.any { abs(it) > 0.5 })
    }

    @Test
    fun `时基自检：合成录音里的提示音误差在 ±10 ms 内`() {
        val fs = 16000
        val truthMs = 3200L
        val recording = syntheticRecording(fs, 6000, beepAtMs = truthMs, snr = 2.2, seed = 20261211)

        // 预期故意比真值早 200 ms：估算要自己把偏差修回来，而不是照着预期原样返回。
        val estimated = TimeBase.estimate(recording, fs, expectedAtMs = 3000L, rttMs = null)
        assertEquals(ClockTier.ACOUSTIC, estimated.tier)
        assertEquals(Config.CONF_ACOUSTIC, estimated.conf, 1e-9)
        val error = estimated.lagMs - truthMs
        assertTrue("误差 $error ms 超过 ±$toleranceMs ms", abs(error) <= toleranceMs)
        assertTrue("why 要写人话：${estimated.why}", estimated.why.contains("提示音"))
    }

    @Test
    fun `降级两档：先网络后系统，每档都写清为什么`() {
        val fs = 16000
        val silence = DoubleArray(fs * 2)
        val expected = 1200L

        val network = TimeBase.estimate(silence, fs, expected, rttMs = 180L)
        assertEquals(ClockTier.NETWORK, network.tier)
        assertEquals(Config.CONF_NETWORK, network.conf, 1e-9)
        assertEquals("网络档按往返时延的一半回推", expected - 90L, network.lagMs)
        assertTrue("why 里要说清用的是网络时延：${network.why}", network.why.contains("180"))

        val system = TimeBase.estimate(silence, fs, expected, rttMs = null)
        assertEquals(ClockTier.SYSTEM, system.tier)
        assertEquals(Config.CONF_SYSTEM, system.conf, 1e-9)
        assertEquals("系统档不猜，就用预期时刻", expected, system.lagMs)
        assertTrue("why 里要说清为什么退回系统时间：${system.why}", system.why.contains("系统时间"))

        val tooSlow = TimeBase.estimate(silence, fs, expected, rttMs = Config.RTT_OK_MS + 1L)
        assertEquals("往返时延超上限时不许硬套网络档", ClockTier.SYSTEM, tooSlow.tier)
    }

    @Test
    fun `噪声不许冒充提示音：同一段噪声，加了提示音才升档`() {
        val fs = 16000
        val noiseOnly = syntheticRecording(fs, 600, beepAtMs = -1L, snr = 0.0, seed = 7)
        val quiet = TimeBase.estimate(noiseOnly, fs, expectedAtMs = 100L, rttMs = null)
        assertEquals("纯噪声不该被当成提示音", ClockTier.SYSTEM, quiet.tier)

        val withBeep = syntheticRecording(fs, 600, beepAtMs = 250L, snr = 2.2, seed = 7)
        val heard = TimeBase.estimate(withBeep, fs, expectedAtMs = 100L, rttMs = null)
        assertEquals(ClockTier.ACOUSTIC, heard.tier)
        val error = heard.lagMs - 250L
        assertTrue("提示音在 250 ms，实测误差 $error ms", abs(error) <= toleranceMs)
    }

    @Test
    fun `录音太短时给系统档而不是崩掉`() {
        val tooShort = TimeBase.estimate(DoubleArray(10), 16000, expectedAtMs = 1000L, rttMs = null)
        assertEquals(ClockTier.SYSTEM, tooShort.tier)
        assertTrue("短录音也要说清原因：${tooShort.why}", tooShort.why.contains("样本"))
        assertEquals("空数组互相关的兜底是 0", 0L, TimeBase.crossCorrelate(DoubleArray(0), TimeBase.chime(16000), 100).toLong())
    }

    /**
     * 合成一段「教室录音」：确定性伪噪声 + 一点 180 Hz 的「说话人」+ 可选的真提示音。
     *
     * 为什么自己写一个线性同余生成器而不用 `Random(seed)`：同一个种子在不同 JDK 版本上
     * 产生的序列不保证一致，测试会在换机器之后悄悄变成「偶尔失败」。自带的 LCG 只有
     * 一次乘加，跨平台逐位相同。
     */
    private fun syntheticRecording(fs: Int, durationMs: Int, beepAtMs: Long, snr: Double, seed: Int): DoubleArray {
        val n = (durationMs.toLong() * fs.toLong() / 1000L).toInt()
        val out = DoubleArray(n)
        var state = seed.toLong()
        for (i in 0 until n) {
            state = (state * 1103515245L + 12345L) and 0x7FFFFFFFL
            val noise = (state.toDouble() / 2147483647.0) * 2.0 - 1.0
            val t = i.toDouble() / fs.toDouble()
            // 180 Hz 的「说话人」：让录音像真实教室，同时检验滤波器不会把语音当成提示音。
            val speech = sin(2.0 * PI * 180.0 * t) * 0.18 * (0.6 + 0.4 * sin(2.0 * PI * 0.7 * t))
            out[i] = speech + noise * 0.06
        }
        if (beepAtMs >= 0L) {
            val beep = TimeBase.chime(fs)
            val at = (beepAtMs.toDouble() * fs.toDouble() / 1000.0).roundToInt()
            for (i in beep.indices) {
                val index = at + i
                if (index in 0 until n) out[index] = out[index] + beep[i] * snr
            }
        }
        return out
    }
}
