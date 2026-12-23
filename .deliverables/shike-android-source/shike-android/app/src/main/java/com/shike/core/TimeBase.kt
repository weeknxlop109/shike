package com.shike.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 时基档位：录音里的「第几毫秒」到底有多可信。
 *
 * 三档不是「精度高一点、低一点」的连续刻度，而是三种**来源不同**的证据，
 * 所以界面上必须能一眼区分（实线 / 虚线标「约」/ 灰线标「不可靠」）：
 * 评委和用户都不该被一条看起来一样的时间轴骗过去。
 */
enum class ClockTier(val label: String) {
    /** 在录音里真的听到了提示音，误差在毫秒量级。 */
    ACOUSTIC("声学"),

    /** 没听到提示音，改用网络往返时延的一半推算（计划书「声学时基」章节）。 */
    NETWORK("网络校正"),

    /** 只剩手机系统时间，只能算「大概在哪个位置」，界面按灰线处理。 */
    SYSTEM("系统时间"),
}

/**
 * 一次时基估计的结果。
 *
 * @property lagMs 换算出来的绝对时刻（相对录音起点），单位毫秒。
 * @property conf 该档位的可信度，直接取 [Config] 里的三档常量，不做二次加工。
 * @property why 一句人话，解释这一档是怎么来的、为什么降级；界面直接显示，不做二次文案。
 */
data class LagEstimate(
    val lagMs: Long,
    val conf: Double,
    val tier: ClockTier,
    val why: String,
)

/**
 * 声学时基：从录音里把自己播放的提示音找回来，从而把「录音起点」对到手机时钟上。
 *
 * 为什么用提示音而不是纯系统时间：手机时钟会漂，录音又常常比拍照早几十秒开始，
 * 只靠系统时间，一张照片可能被记到错几十秒的位置——在四十分钟的一节课里，
 * 那意味着点错一整页。播一个特征鲜明、人耳几乎不可闻的短音，再从录音里把它
 * 找回来，等于给录音打了一枚「时基钉子」。
 *
 * 整条链路只做四件事：生成提示音 → 带通滤掉人声 → 归一化互相关求时延 → 三档降级。
 * 每一步的具体取舍写在各自函数的注释里。
 */
object TimeBase {

    /**
     * 相关峰的接受下限。
     *
     * 为什么不写进 [Config]：这是算法的内部灵敏度，不是计划书里要对评委讲的阈值；
     * [Config] 收的是「对外承诺的数字」（60 ms、±2 s、0.99/0.80/0.30）。
     * 取值沿用 anchors.js：带通之后的纯噪声与本提示音的相关度实测在 0.4~0.5 之间，
     * 真正的提示音（哪怕被噪声埋住）会逼近 1，0.55 把两者分开。
     */
    private const val RHO_MIN = 0.55

    /** 能量的数值下限，低于它认为是数字静音（全零），避免除以 0 把相关度算成 NaN。 */
    private const val ENERGY_FLOOR = 1e-12

    /**
     * 生成提示音：汉宁窗包络的 1 kHz 正弦，时长与采样率取自 [Config]。
     *
     * 为什么加汉宁窗：直接切断一个正弦会产生「咔哒」的宽带冲击，它会把互相关
     * 的峰抹平，也会被参会者听见。汉宁窗两端为零、频谱旁瓣低，既听不出来又保住了单峰。
     * 为什么是 1 kHz：人声的能量集中在几百赫兹，[Config.BAND_LO_HZ]~[Config.BAND_HI_HZ]
     * 这一段教室里相对干净，信噪比最好。
     */
    fun chime(fs: Int = Config.SAMPLE_RATE): DoubleArray {
        if (fs <= 0) return DoubleArray(0)
        val n = (Config.CHIME_MS.toDouble() * fs.toDouble() / 1000.0).roundToInt()
        // 窗长为 1 时 (n - 1) 会除零，这种采样率下提示音没有意义，直接返回空数组。
        if (n <= 1) return DoubleArray(0)
        val out = DoubleArray(n)
        val last = (n - 1).toDouble()
        for (i in 0 until n) {
            val window = 0.5 - 0.5 * cos(2.0 * PI * i.toDouble() / last)
            val carrier = sin(2.0 * PI * Config.CHIME_HZ * i.toDouble() / fs.toDouble())
            out[i] = carrier * window
        }
        return out
    }

    /**
     * 二阶巴特沃斯带通，**正一遍再反一遍**，也就是零相位滤波。
     *
     * 为什么要反着再滤一次：单方向 IIR 的群延迟随频率变化，提示音过完滤波器会整体
     * 往后挪几十个样本，而且挪多少还跟信号内容有关——那正好是我们要测的量，等于
     * 用自己的滤波器污染自己的测量。反向再滤一遍相位抵消，时延估计不再被滤波器带偏。
     * 代价是幅频响应被平方（通带更陡、边沿更软），这对「找峰」没有影响。
     *
     * 长度不变（不做卷积延拓），直流被压掉（带通的零频增益为零），这两点被测试钉住。
     *
     * 中心频率与 Q 由 [Config.BAND_LO_HZ]、[Config.BAND_HI_HZ] 推出（几何中心与相对带宽），
     * 不另设常量：改了带边，滤波器的通带跟着走，不会出现「配置改了但滤波器没改」。
     */
    fun bandpass(x: DoubleArray, fs: Int): DoubleArray {
        if (x.isEmpty() || fs <= 0) return x.copyOf()
        val f0 = sqrt(Config.BAND_LO_HZ * Config.BAND_HI_HZ)
        val bandwidth = Config.BAND_HI_HZ - Config.BAND_LO_HZ
        if (bandwidth <= 0.0) return x.copyOf()
        val q = f0 / bandwidth
        val w0 = 2.0 * PI * f0 / fs.toDouble()
        val alpha = sin(w0) / (2.0 * q)
        val a0 = 1.0 + alpha
        if (a0 == 0.0) return x.copyOf()
        val b0 = alpha / a0
        val b2 = -alpha / a0
        val a1 = -2.0 * cos(w0) / a0
        val a2 = (1.0 - alpha) / a0

        val forward = iir(x, b0, b2, a1, a2)
        forward.reverse()
        val backward = iir(forward, b0, b2, a1, a2)
        backward.reverse()
        return backward
    }

    /**
     * 单方向二阶 IIR（RBJ 带通形式），就地计算到新数组。
     *
     * 抽出来是因为正向、反向各要跑一次，写两遍容易让两遍的系数不一致——
     * 那会得到一个「正反不对称」的滤波器，比单方向还糟。
     */
    private fun iir(x: DoubleArray, b0: Double, b2: Double, a1: Double, a2: Double): DoubleArray {
        val y = DoubleArray(x.size)
        var x1 = 0.0
        var x2 = 0.0
        var y1 = 0.0
        var y2 = 0.0
        for (i in x.indices) {
            val cur = x[i]
            val out = b0 * cur + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1
            x1 = cur
            y2 = y1
            y1 = out
            y[i] = out
        }
        return y
    }

    /**
     * 归一化互相关求时延：把 y 在 x 上滑动，返回相似度最高的那个 lag（样本数）。
     *
     * 为什么归一化：录音的音量跟手机远近、是否捂到麦克风有关，x 与 y 的能量差
     * 可以差一个数量级。不归一化的话，「哪一段最响」会盖过「哪一段最像提示音」，
     * 于是时延被能量牵着走——这正是需求里明确禁止的那种偏。
     *
     * 归一化后 rho 是余弦相似度，落在 [-1, 1]，与两边的绝对幅度无关。
     * 复杂度 O(n·m)：m 只有几百个样本（60 ms），n 是搜索窗，够用且不必上 FFT。
     *
     * @param maxLagSamples 允许搜索的最大起点偏移；负值或过大都会自动收敛到 x 的有效范围。
     */
    fun crossCorrelate(x: DoubleArray, y: DoubleArray, maxLagSamples: Int): Int =
        bestMatch(x, y, maxLagSamples).first

    /**
     * 互相关的主循环：返回 (最优 lag, 该处的归一化相关系数)。
     *
     * 用前缀和算窗内均值与能量，避免每个 lag 重新扫一遍——那样就是 O(n·m) 里的 m
     * 被算两次，实测慢一倍，而「均值要减掉」是归一化相关的必要条件：
     * 不去均值的相关会被两边的直流偏置伪造出一个大峰。
     */
    private fun bestMatch(x: DoubleArray, y: DoubleArray, maxLagSamples: Int): Pair<Int, Double> {
        val m = y.size
        if (m == 0 || x.size < m) return 0 to 0.0

        var ySum = 0.0
        for (v in y) ySum += v
        val yMean = ySum / m.toDouble()
        val yCentered = DoubleArray(m) { y[it] - yMean }
        var yEnergy = 0.0
        for (v in yCentered) yEnergy += v * v
        if (yEnergy <= ENERGY_FLOOR) return 0 to 0.0

        // 前缀和：sum[i] 表示前 i 个样本的累积量，于是区间和是 O(1)。
        val prefixSum = DoubleArray(x.size + 1)
        val prefixSquare = DoubleArray(x.size + 1)
        for (i in x.indices) {
            prefixSum[i + 1] = prefixSum[i] + x[i]
            prefixSquare[i + 1] = prefixSquare[i] + x[i] * x[i]
        }

        val last = minOf(maxLagSamples, x.size - m)
        val count = m.toDouble()
        var bestLag = 0
        var bestRho = Double.NEGATIVE_INFINITY
        var tau = 0
        while (tau <= last) {
            val sum = prefixSum[tau + m] - prefixSum[tau]
            val energy = prefixSquare[tau + m] - prefixSquare[tau] - sum * sum / count
            if (energy > ENERGY_FLOOR) {
                val mean = sum / count
                var dot = 0.0
                for (k in 0 until m) {
                    dot += (x[tau + k] - mean) * yCentered[k]
                }
                val rho = dot / sqrt(energy * yEnergy)
                if (rho > bestRho) {
                    bestRho = rho
                    bestLag = tau
                }
            }
            tau++
        }
        // 一个候选都没通过能量门槛（整窗都是数字静音）：不臆造峰，按「没找到」处理。
        if (bestRho == Double.NEGATIVE_INFINITY) return 0 to 0.0
        return bestLag to bestRho
    }

    /**
     * 时基主入口：给一段录音、一个「大概在哪」的预期时刻，回答「录音里的这一刻到底准不准」。
     *
     * 三档降级（顺序即优先级，与计划书的界面线型一一对应）：
     * 1. 在 [Config.SEARCH_WINDOW_S] 宽度的窗里找提示音，找到就用声学档；
     * 2. 没找到但往返时延可用（不超过 [Config.RTT_OK_MS]），用「时延的一半」推算网络档；
     * 3. 都没有，退回系统时间，并明确说「只能算约」。
     *
     * 为什么不让网络档兜住一切：往返时延里还含服务器处理与排队，一半时延只是估计，
     * 且超过 [Config.RTT_OK_MS] 之后这个估计的误差已经比系统时间还不可控——
     * 宁可诚实地说「不可靠」，也不给一个看起来很准的假时刻。
     *
     * @param expectedAtMs 预期提示音出现在录音的第几毫秒（拍照时刻减去录音起点）。
     * @param rttMs 实测往返时延；无法测量时传 null。
     */
    fun estimate(recording: DoubleArray, fs: Int, expectedAtMs: Long, rttMs: Long?): LagEstimate {
        val ref = chime(fs)
        val radius = (Config.SEARCH_WINDOW_S * fs.toDouble()).roundToInt()
        val center = (expectedAtMs.toDouble() * fs.toDouble() / 1000.0).roundToInt()
        val start = maxOf(0, center - radius)
        val end = minOf(recording.size, center + radius + ref.size)

        // 只对窗口做带通，而不是整段录音：一节课四十分钟、16 kHz，整段滤波要几十毫秒
        // 乘以几百万样本，手机上会在拍照那一刻卡住界面。
        val hasWindow = ref.isNotEmpty() && end - start >= ref.size + 2
        var rho = 0.0
        var tau = 0
        if (hasWindow) {
            val window = bandpass(recording.copyOfRange(start, end), fs)
            val template = bandpass(ref, fs)
            val maxLag = maxOf(0, center + radius - start)
            val match = bestMatch(window, template, maxLag)
            tau = match.first
            rho = match.second
        }

        if (hasWindow && rho >= RHO_MIN) {
            val atSample = start + tau
            val lagMs = (atSample.toDouble() * 1000.0 / fs.toDouble()).roundToLong()
            return LagEstimate(
                lagMs = lagMs,
                conf = Config.CONF_ACOUSTIC,
                tier = ClockTier.ACOUSTIC,
                why = "在预期位置前后 ${Config.SEARCH_WINDOW_S.roundToInt()} s 内听到了提示音" +
                    "（相关度 ${fmt2(rho)}），此刻的时刻按声学对齐。",
            )
        }

        val networkWhy: String
        val rtt = rttMs
        if (rtt != null && rtt >= 0L && rtt <= Config.RTT_OK_MS) {
            // 往返时延的一半近似单程：提示音从手机到麦克风、录音起点的元数据又各带一点延迟。
            val lagMs = expectedAtMs - rtt / 2L
            return LagEstimate(
                lagMs = lagMs,
                conf = Config.CONF_NETWORK,
                tier = ClockTier.NETWORK,
                why = "没听到提示音，改用网络往返时延 ${rtt} ms 的一半推算，" +
                    "时刻能对上但误差约 ±${rtt / 2L} ms，界面按虚线标「约」。",
            )
        }
        networkWhy = if (rtt == null) {
            "这次没有可用的网络往返时延"
        } else {
            "网络往返时延 ${rtt} ms 超过可接受上限 ${Config.RTT_OK_MS} ms，推算出来的时刻比系统时间还不靠谱"
        }
        val beepWhy = if (hasWindow) {
            "提示音没找到（最高相关度 ${fmt2(rho)} 低于 $RHO_MIN）"
        } else {
            "搜索窗里样本不够，没法定提示音"
        }
        return LagEstimate(
            lagMs = expectedAtMs,
            conf = Config.CONF_SYSTEM,
            tier = ClockTier.SYSTEM,
            why = "$beepWhy，且$networkWhy，时刻退回系统时间，只能算「大概在哪」，界面按灰线标「不可靠」。",
        )
    }

    /** 两位小数的定点显示，避开 [String.format] 的地区差异（某些地区的小数点是逗号）。 */
    private fun fmt2(v: Double): String {
        val scaled = (v * 100.0).roundToInt()
        val whole = scaled / 100
        val frac = scaled % 100
        return "$whole.${frac.toString().padStart(2, '0')}"
    }
}
