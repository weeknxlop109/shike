package com.shike.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View.MeasureSpec
import androidx.activity.ComponentActivity
import androidx.compose.ui.platform.ComposeView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.shike.app.data.AppFiles
import com.shike.app.ui.ShikeRoot
import com.shike.app.ui.ShikeState
import com.shike.app.ui.components.Tab
import com.shike.app.ui.theme.ShikeTheme
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 把 5 个屏各画一张 PNG。
 *
 * 为什么值得这么做：这个工程的目标形态是「手机 App 版式」，而版式问题（间距、折行、
 * 底栏压字、中文换行、竖屏溢出）在编译期一个都发现不了。Robolectric 提供真实的
 * Android 运行时，ComposeView 直接画到 Bitmap 上，于是"长什么样"变成可重复产出的文件：
 *
 *     app/build/outputs/screenshots/shot-today.png  … shot-device.png
 *
 * 改完 UI 重跑一次，肉眼比对即可，不需要模拟器、不需要真机。
 * 411×891dp / xxxhdpi 是 Pixel 8 的逻辑尺寸，这样折行与底栏压缩在哪台机器上都一致。
 *
 * 这里没有用 `createComposeRule`：Compose 的测试规则靠 Espresso 的 idle 机制推帧，
 * 在 Robolectric 的暂停主线程下容易等到 ComposeTimeoutException。自己 idle 主线程
 * + 手动 measure/layout/draw 反而更短、更可控。
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h891dp-xxhdpi")
class ScreensShotTest {

    private fun shot(tab: Tab, name: String) {
        // 每个屏一份干净的现场：临时目录里没有历史文件，ShikeState 会落到演示数据
        val dir = File(File(System.getProperty("java.io.tmpdir") ?: "."), "shike-shot-$name")
        dir.deleteRecursively()
        dir.mkdirs()
        val state = ShikeState(AppFiles(dir))

        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        val compose = ComposeView(activity).apply {
            setContent {
                ShikeTheme {
                    ShikeRoot(state = state, startTab = tab)
                }
            }
        }
        activity.setContentView(compose)

        // 组合 → 布局 → 绘制，全靠主线程消息驱动；Robolectric 下要自己把队列跑空
        val looper = shadowOf(Looper.getMainLooper())
        repeat(3) {
            looper.idle()
            looper.runToEndOfTasks()
        }

        val metrics = activity.resources.displayMetrics
        val w = metrics.widthPixels
        val h = metrics.heightPixels
        compose.measure(
            MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY),
        )
        compose.layout(0, 0, w, h)
        repeat(3) {
            looper.idle()
            looper.runToEndOfTasks()
        }

        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        compose.draw(Canvas(bitmap))

        val out = File("build/outputs/screenshots/shot-$name.png")
        out.parentFile?.mkdirs()
        out.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        println("screenshot -> ${out.absolutePath} (${w}x$h, ${out.length() / 1024} KB)")
    }

    @Test
    fun today() = shot(Tab.Today, "today")

    @Test
    fun timeline() = shot(Tab.Timeline, "timeline")

    @Test
    fun check() = shot(Tab.Check, "check")

    @Test
    fun review() = shot(Tab.Review, "review")

    @Test
    fun device() = shot(Tab.Device, "device")
}
