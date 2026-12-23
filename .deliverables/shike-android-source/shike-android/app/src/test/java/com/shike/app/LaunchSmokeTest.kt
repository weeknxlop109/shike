package com.shike.app

import android.os.Looper
import android.view.View.MeasureSpec
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf

/**
 * 真机「点图标没反应 / 一开就退」的复现用例。
 *
 * 和 ScreensShotTest 的区别：这里启动的是 **真的 MainActivity**（走 ShikeApplication.onCreate
 * → enableEdgeToEdge → setContent → ShikeRoot 整条链路），而不是在裸 ComponentActivity 上
 * 拼一个 ComposeView。启动期崩溃（lateinit 未初始化、主题属性缺失、Compose 组合期异常）
 * 只有这条链路能测出来。
 */
@RunWith(AndroidJUnit4::class)
class LaunchSmokeTest {

    @Test
    fun activityStartsAndDraws() {
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.setup().get()   // create -> start -> resume -> visible

        val root = activity.window.decorView
        assertNotNull("decorView 为空，窗口没建起来", root)
        assertTrue("Activity 启动后立刻 finish 了", !activity.isFinishing)

        val looper = shadowOf(Looper.getMainLooper())
        repeat(3) {
            looper.idle()
            looper.runToEndOfTasks()
        }

        val metrics = activity.resources.displayMetrics
        root.measure(
            MeasureSpec.makeMeasureSpec(metrics.widthPixels, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(metrics.heightPixels, MeasureSpec.EXACTLY),
        )
        root.layout(0, 0, metrics.widthPixels, metrics.heightPixels)
        repeat(3) {
            looper.idle()
            looper.runToEndOfTasks()
        }

        assertTrue("布局后 decorView 尺寸为 0", root.width > 0 && root.height > 0)
    }
}
