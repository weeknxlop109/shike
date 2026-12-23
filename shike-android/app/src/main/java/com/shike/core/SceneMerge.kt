package com.shike.core

/**
 * 两份现场副本的合并。
 *
 * 冲突四规则，顺序不可交换：
 *   1. 删除优先于修改，但保留墓碑与原文快照（否则「删了又回来」会让用户不再相信删除）；
 *   2. 同字段取较晚的 Lamport 时间，相同则取设备标识较小者（保证两台设备算出同一结果）；
 *   3. 结构性冲突不进自动合并，进待裁决队列（自动合并会生成谁都没写过的内容）；
 *   4. 任何自动裁决都写审计日志，可回滚。
 *
 * 这里没有任何「按时间戳猜」的逻辑：物理时间只在显示时用，裁决一律用 Lamport。
 */
object SceneMerge {

    fun merge(local: Scene, remote: Scene, at: Long = 0L): MergeResult {
        val audit = mutableListOf<AuditEntry>()
        val pending = mutableListOf<PendingItem>()

        // —— 规则 3 的前置：不可变字段冲突即拒绝，不猜 ——
        for ((key, a, b) in listOf(
            Triple("id", local.id, remote.id),
            Triple("course", local.course, remote.course),
            Triple("session", local.session, remote.session),
        )) {
            if (a != b && a.isNotEmpty() && b.isNotEmpty()) {
                pending += PendingItem(
                    kind = "immutable",
                    target = key,
                    left = a,
                    right = b,
                    why = "标识、课程、课次不可变，两侧取值不同",
                )
            }
        }

        // —— material：按文件指纹取并集（同一份课件在两台设备上 fp 相同） ——
        val material = LinkedHashMap<String, Material>()
        for (m in local.material + remote.material) material[m.fp] = m

        // —— anchor：按 id 去重，坐标取较晚 ——
        val anchors = LinkedHashMap<String, Anchor>()
        for (a in local.anchor) anchors[a.id] = a
        for (a in remote.anchor) {
            val cur = anchors[a.id]
            if (cur == null) {
                anchors[a.id] = a
                continue
            }
            // 计数相同、设备标识相同 → 同一台设备的同一次写，坐标不该不同；
            // 真不同就说明是两份副本各自写出来的，按来源顺序取一份并留审计。
            val cmp = cur.t.compareTo(a.t)
            if (cmp > 0) continue          // 本地更晚，保留本地
            if (cmp < 0) {                  // 远端更晚，静默采用（无需审计，没有分歧）
                anchors[a.id] = a
                continue
            }
            if (cur.page == a.page && cur.tMs == a.tMs && cur.x == a.x) continue
            anchors[a.id] = a
            audit += AuditEntry(
                rule = "LWW",
                target = "anchor:${a.id}",
                chose = a.t.dev,
                why = "同一锚点两侧坐标不同且时间戳相同，按来源顺序取远端",
                at = at,
            )
        }

        // —— edges：OR-set + 墓碑，删除优先 ——
        val edges = LinkedHashMap<String, Edge>()
        for (e in local.edges) edges[e.id] = e
        for (e in remote.edges) {
            val cur = edges[e.id]
            if (cur == null) {
                edges[e.id] = e
                continue
            }
            val delA = cur.deleted
            val delB = e.deleted
            if (delA && delB) continue
            if (delA != delB) {
                // 规则 1：一方删除、一方修改 → 以删除为准；墓碑里留被删掉的那次改写作为快照
                val tomb = (if (delA) cur else e).copy(
                    deleted = true,
                    snapshot = if (delA) e else cur,
                    t = if (delA) maxOf(cur.t, e.t) else maxOf(cur.t, e.t),
                )
                edges[e.id] = tomb
                audit += AuditEntry(
                    rule = "delete-wins",
                    target = "edge:${e.id}",
                    chose = if (delA) cur.t.dev else e.t.dev,
                    why = "删除优先于修改，保留墓碑与原文快照，可恢复",
                    at = at,
                )
                continue
            }
            val cmp = cur.t.compareTo(e.t)
            if (cmp < 0) edges[e.id] = e
            else if (cmp == 0 && cur.text != e.text) {
                pending += PendingItem(
                    kind = "edge",
                    target = e.id,
                    left = cur.text,
                    right = e.text,
                    why = "同一证据边被两侧同时改写，属结构性冲突",
                )
            }
        }

        // —— progress：同字段取较晚 ——
        val progress = local.progress.toMutableMap()
        for ((k, v) in remote.progress) {
            val cur = progress[k]
            if (cur == null || v.t > cur.t) {
                progress[k] = v
                if (cur != null && cur.v != v.v) {
                    audit += AuditEntry(
                        rule = "LWW",
                        target = "progress.$k",
                        chose = v.t.dev,
                        why = "两侧进度不同（${fmt(cur.v)} → ${fmt(v.v)}），取较晚的 Lamport 时间",
                        at = at,
                    )
                }
            }
        }

        // —— intent：同字段取较晚 ——
        var intent = local.intent
        if (remote.intent.t > local.intent.t) {
            audit += AuditEntry(
                rule = "LWW",
                target = "intent",
                chose = remote.intent.t.dev,
                why = "两侧意图不同，取较晚的 Lamport 时间",
                at = at,
            )
            intent = remote.intent
        }

        // —— todos：按 id 合并，完成态单向 ——
        val todos = LinkedHashMap<String, Todo>()
        for (t in local.todos) todos[t.id] = t
        for (t in remote.todos) {
            val cur = todos[t.id]
            if (cur == null) {
                todos[t.id] = t
                continue
            }
            if (cur.deleted && !t.deleted) {
                // 一侧删了一侧还在改：自动合并会出现「半删半留」，只能交给人裁决
                pending += PendingItem(
                    kind = "todo",
                    target = t.id,
                    left = cur.text,
                    right = t.text,
                    why = "一侧删除、一侧修改未完成动作",
                )
                continue
            }
            todos[t.id] = cur.copy(done = cur.done || t.done, t = maxOf(cur.t, t.t))
        }

        // —— devices / clock：取并集，时钟取最大 ——
        val devs = LinkedHashMap<String, Device>()
        for (d in local.devices + remote.devices) devs[d.id] = d

        val derived = Derived(
            stale = (local.derived.stale + remote.derived.stale).distinct(),
            checked = maxOf(local.derived.checked, remote.derived.checked),
            total = maxOf(local.derived.total, remote.derived.total),
        )

        val merged = local.copy(
            material = material.values.take(Config.LIMIT_MATERIAL),
            anchor = anchors.values.take(Config.LIMIT_ANCHOR),
            edges = edges.values.take(Config.LIMIT_EDGES),
            progress = progress,
            intent = intent,
            todos = todos.values.take(Config.LIMIT_TODOS),
            devices = devs.values.toList(),
            clock = maxOf(local.clock, remote.clock),
            derived = derived,
        )
        return MergeResult(merged, audit, pending)
    }

    private fun fmt(v: Double): String =
        if (v == v.toLong().toDouble()) v.toLong().toString() else v.toString()
}
