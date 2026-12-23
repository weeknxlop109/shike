package com.shike.app

import android.app.Application
import com.shike.app.data.AppFiles
import java.io.File

/**
 * 进程级唯一入口。
 *
 * 存储目录放在 `filesDir/shike`：现场文档、复习卡、同步账本都在这一个目录下，
 * 便于整个目录拷走或清空——「带走这一节」的时候，用户不需要知道有哪几个文件。
 */
class ShikeApplication : Application() {

    override fun onCreate() {
        super.onCreate()
        if (!filesReady) {
            appFiles = AppFiles(File(filesDir, "shike"))
            filesReady = true
        }
    }

    companion object {
        private var filesReady = false
        lateinit var appFiles: AppFiles
            private set
    }
}
