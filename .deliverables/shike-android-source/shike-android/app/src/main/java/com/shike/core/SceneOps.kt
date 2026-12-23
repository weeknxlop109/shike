package com.shike.core

/**
 * 现场上的编辑操作。
 *
 * 所有编辑都走这里，不要就地改 Scene——因为每次编辑都要做三件配套的事：
 * 推高 Lamport 计数、决定是「修改」还是「删除留墓碑」、保证结果能重放出同样状态。
 * 少做一件，离线合并时就会丢操作或者复活被删的东西。
 */
object SceneOps {

    /** 推高一次 Lamport 计数。 */
    fun tick(clock: Stamp, dev: String): Stamp = Stamp(clock.n + 1, dev)

    fun maxClock(vararg clocks: Stamp): Stamp = clocks.maxOrNull() ?: Stamp.ZERO

    fun create(
        id: String,
        course: String = "",
        session: String = "",
        startedAt: Long = 0,
        durationMs: Long = 0,
        material: List<Material> = emptyList(),
        devices: List<Device> = emptyList(),
    ): Scene = Scene(
        id = id,
        course = course,
        session = session,
        startedAt = startedAt,
        durationMs = durationMs,
        material = material,
        devices = devices,
    )

    /** 写一句意图。超过 140 字节就截断——界面上是一行输入框，本来也写不了更多。 */
    fun applyIntent(scene: Scene, text: String, dev: String): Scene {
        val t = tick(scene.clock, dev)
        return scene.copy(intent = Intent(text.takeBytes(Config.LIMIT_INTENT), t), clock = t)
    }

    /** 更新进度。逐个字段打时间戳，而不是整个 progress 打一个。 */
    fun applyProgress(scene: Scene, patch: Map<String, Double>, dev: String): Scene {
        val t = tick(scene.clock, dev)
        val progress = scene.progress.toMutableMap()
        for ((k, v) in patch) progress[k] = NumField(v, t)
        return scene.copy(progress = progress, clock = t)
    }

    fun addEdge(scene: Scene, edge: Edge, dev: String): Scene {
        if (scene.edges.size >= Config.LIMIT_EDGES) return scene
        val t = tick(scene.clock, dev)
        val e = edge.copy(t = t)
        return scene.copy(edges = scene.edges + e, clock = t)
    }

    /**
     * 删证据边：不是从列表里摘掉，而是留墓碑 + 原文快照。
     * 直接摘掉的话，对端那条「修改」会在下次合并时把它复活，
     * 而且用户没有任何办法看出「这里原来有一条笔记」。
     */
    fun removeEdge(scene: Scene, id: String, dev: String): Scene {
        val t = tick(scene.clock, dev)
        val edges = scene.edges.map { e ->
            if (e.id == id) e.copy(deleted = true, snapshot = e.snapshot ?: e, t = t) else e
        }
        return scene.copy(edges = edges, clock = t)
    }

    fun toggleTodo(scene: Scene, id: String, dev: String): Scene {
        val t = tick(scene.clock, dev)
        val todos = scene.todos.map { x -> if (x.id == id) x.copy(done = !x.done, t = t) else x }
        return scene.copy(todos = todos, clock = t)
    }

    fun addTodo(scene: Scene, todo: Todo, dev: String): Scene {
        if (scene.todos.size >= Config.LIMIT_TODOS) return scene
        val t = tick(scene.clock, dev)
        return scene.copy(todos = scene.todos + todo.copy(t = t), clock = t)
    }

    fun project(scene: Scene): Projection {
        val live = scene.edges.filter { !it.deleted }
        return Projection(
            page = (scene.progress["page"]?.v ?: 1.0).toInt(),
            seg = (scene.progress["seg"]?.v ?: 1.0).toInt(),
            tMs = (scene.progress["tMs"]?.v ?: 0.0).toLong(),
            intent = scene.intent.v,
            liveEdges = live,
            anchorOf = scene.anchor.associateBy { it.id },
            openTodos = scene.todos.filter { !it.done && !it.deleted },
            weakAnchors = scene.anchor.filter { it.conf < Config.CONF_HIGH },
        )
    }
}

/**
 * 按字节截断（不是按字符）。上限是按 UTF-8 字节写的，一个汉字占 3 字节，
 * 按字符截会让中文用户比英文用户多写三倍，序列化预算当场超。
 */
fun String.takeBytes(max: Int): String {
    if (this.toByteArray(Charsets.UTF_8).size <= max) return this
    var end = length
    while (end > 0 && substring(0, end).toByteArray(Charsets.UTF_8).size > max) end--
    return substring(0, end)
}

/** 字符串的 UTF-8 字节数。预算检查全用它。 */
fun String.utf8Size(): Int = toByteArray(Charsets.UTF_8).size
