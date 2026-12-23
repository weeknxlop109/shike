package com.shike.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.remember
import com.shike.app.ui.ShikeRoot
import com.shike.app.ui.ShikeState
import com.shike.app.ui.theme.ShikeTheme

/**
 * 单 Activity：五屏都在 Compose 里换，不做 Fragment 导航。
 *
 * 为什么不用 Navigation-Compose：五个屏之间没有回退栈需求（它们是平级的），
 * 而底栏状态、跨屏共享的现场文档本来就该是同一份内存对象——
 * 引一套路由只会给「点证据跳到时间轴再返回」这类交互凭空增加一层状态同步。
 */
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val files = ShikeApplication.appFiles

        setContent {
            ShikeTheme {
                val state = remember { ShikeState(files) }
                ShikeRoot(state)
            }
        }
    }
}
