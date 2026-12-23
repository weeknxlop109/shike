// 拾课（ShiKe）—— 安卓原生版。单仓库单模块：内核与界面同模块，
// 但内核（com.shike.core）不依赖任何 Android API，靠包结构而不是靠模块边界来隔离，
// 这样 JVM 单元测试可以直接跑内核，也不需要为了一个比赛项目拆多模块。
pluginManagement {
    repositories {
        // 国内镜像排前面：Gradle 插件门户与 Maven 中央库在校园网络下经常超时
        maven { url = uri("https://maven.aliyun.com/repository/gradle-plugin") }
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven { url = uri("https://maven.aliyun.com/repository/public") }
    }
}

rootProject.name = "ShiKe"
include(":app")
