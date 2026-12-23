package com.shike.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.shike.app.ui.Fmt
import com.shike.app.ui.ShikeUiModel
import com.shike.app.ui.components.Dot
import com.shike.app.ui.components.Hairline
import com.shike.app.ui.components.KeyValueRow
import com.shike.app.ui.components.SectionTitle
import com.shike.app.ui.components.ShikeCard
import com.shike.app.ui.components.StateChip
import com.shike.app.ui.components.clickableNoRipple
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme
import com.shike.core.Config
import com.shike.core.Continuum
import com.shike.core.Device
import com.shike.core.SyncTier
import com.shike.core.TimeBase

/**
 * 设备 —— 三档同步、四规则合并、接力包、导出。
 *
 * 这一屏故意把「后台发生了什么事」摊开：哪几条自动裁决了、哪几条要你自己判、
 * 接力包多大、还剩多久有效。可解释性不是一句口号，是这些行。
 */
@Composable
fun DeviceScreen(
    model: ShikeUiModel,
    onNetwork: (Double, Long) -> Unit,
    onMerge: () -> Unit,
    onPackRelay: () -> Unit,
    onExport: () -> Unit,
    onDropPending: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = ShikeTheme.palette

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = Dimens.gutter, end = Dimens.gutter, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // —— 本机 ——
        item {
            ShikeCard(tint = p.sheet, border = p.line) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Dot(color = p.moss, size = 8.dp)
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = "这台手机",
                            style = MaterialTheme.typography.titleSmall,
                            color = p.ink,
                        )
                        Text(
                            text = "Pixel 8 · 拾课 ${'v'}0.9 · 离线可用",
                            style = MaterialTheme.typography.labelSmall,
                            color = p.inkFaint,
                        )
                    }
                    StateChip(text = model.syncTier.label, fg = tierColor(model.syncTier), bg = tierBg(model.syncTier))
                }

                Spacer(Modifier.height(12.dp))
                Text(
                    text = "网络档位（点一下切到对应条件，观察同步策略怎么变）",
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkSoft,
                )
                Spacer(Modifier.height(7.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    TierChip("在线 4G", model.syncTier == SyncTier.ONLINE) { onNetwork(0.01, 120L) }
                    TierChip("弱网", model.syncTier == SyncTier.WEAK) { onNetwork(0.18, 780L) }
                    TierChip("离线", model.syncTier == SyncTier.OFFLINE) { onNetwork(0.55, 2_600L) }
                }
                Spacer(Modifier.height(9.dp))
                Text(
                    text = model.syncWhy,
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
                Spacer(Modifier.height(10.dp))
                KeyValueRow("待提交操作", "${model.pendingOps} 条", valueColor = if (model.pendingOps > 0) p.moss else p.inkFaint)
                KeyValueRow("批量窗口", "${Config.SYNC_BATCH_MS / 1000} 秒", valueColor = p.inkSoft)
            }
        }

        // —— 时基 ——
        item {
            SectionTitle(text = "时基", trailing = model.clockTier.label)
            Spacer(Modifier.height(8.dp))
            ShikeCard(tint = p.sheet) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = Fmt.percent(model.clockConf),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = tierColorOf(model.clockTier),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "可信度",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkFaint,
                    )
                    Spacer(Modifier.weight(1f))
                    // 这里以前写「误差 1200 ms」，是把语义写反了：LagEstimate.lagMs 是
                    // 「换算出来的绝对时刻（相对录音起点）」，是解出来的坐标本身，不是误差。
                    Text(
                        text = "对齐在录音 ${Fmt.mmss(model.clockLagMs)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkSoft,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = model.clockWhy,
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "低于 ${Fmt.percent(Config.CLOCK_MIN)} 就不显示到秒，只显示到分钟。",
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkFaint,
                )
            }
        }

        // —— 其他设备与合并 ——
        item {
            SectionTitle(text = "其他设备", trailing = "${model.scene.devices.size} 台")
            Spacer(Modifier.height(8.dp))
            ShikeCard(tint = p.sheet, contentPadding = PaddingValues(4.dp)) {
                model.scene.devices.forEachIndexed { i, d ->
                    OtherDeviceRow(d)
                    if (i != model.scene.devices.lastIndex) Hairline(Modifier.padding(horizontal = 12.dp))
                }
            }
        }

        item {
            Spacer(Modifier.height(6.dp))
            MergeButton(onMerge = onMerge, count = model.audit.size + model.pendingQueue.size)
        }

        if (model.audit.isNotEmpty()) {
            item {
                Spacer(Modifier.height(10.dp))
                SectionTitle(text = "自动裁决", trailing = "${model.audit.size} 条")
            }
            items(model.audit, key = { "a-${it.target}-${it.rule}-${it.at}" }) { entry ->
                ShikeCard(tint = p.sheet, contentPadding = PaddingValues(horizontal = 13.dp, vertical = 10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StateChip(text = ruleLabel(entry.rule), fg = p.moss, bg = p.mossDim)
                        Spacer(Modifier.weight(1f))
                        Text(
                            text = entry.chose,
                            style = MaterialTheme.typography.labelSmall,
                            color = p.inkSoft,
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = entry.why,
                        style = MaterialTheme.typography.bodySmall,
                        color = p.inkSoft,
                    )
                }
            }
        }

        if (model.pendingQueue.isNotEmpty()) {
            item {
                Spacer(Modifier.height(10.dp))
                SectionTitle(text = "等你裁决", trailing = "${model.pendingQueue.size} 条")
            }
            items(model.pendingQueue, key = { "p-${it.target}" }) { item ->
                ShikeCard(tint = p.ochreDim.copy(alpha = 0.5f), border = p.ochre.copy(alpha = 0.5f)) {
                    Text(
                        text = item.why,
                        style = MaterialTheme.typography.bodySmall,
                        color = p.ink,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = "这台：${item.left}",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkSoft,
                    )
                    Text(
                        text = "对端：${item.right}",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkSoft,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "先放着（保留两侧，不替你选）",
                        style = MaterialTheme.typography.labelLarge,
                        color = p.ochre,
                        modifier = Modifier
                            .clip(RoundedCornerShape(Dimens.radiusChip))
                            .clickableNoRipple { onDropPending(item.target) }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }

        // —— 接力包 ——
        item {
            Spacer(Modifier.height(10.dp))
            SectionTitle(text = "接力包", trailing = if (model.relay == null) "未生成" else "已生成")
            Spacer(Modifier.height(8.dp))
            ShikeCard(tint = p.sheet) {
                val relay = model.relay
                if (relay == null) {
                    Text(
                        text = "换设备接着学时，把这个包带走：现场 + 未提交操作，${Config.RELAY_TTL_HOURS} 小时内有效。",
                        style = MaterialTheme.typography.bodySmall,
                        color = p.inkSoft,
                    )
                    Spacer(Modifier.height(10.dp))
                    PillButton(text = "打包带走", onClick = onPackRelay)
                } else {
                    KeyValueRow("包含操作", "${relay.ops.size} 条", valueColor = p.moss)
                    KeyValueRow("大小", Fmt.kb(relay.payloadKb), valueColor = p.ink)
                    KeyValueRow("有效期至", Fmt.whenText(relay.expiresAt, model.nowMs), valueColor = p.inkSoft)
                    KeyValueRow(
                        "是否仍有效",
                        if (Continuum.isValid(relay, model.nowMs)) "是" else "已过期，需重打",
                        valueColor = if (Continuum.isValid(relay, model.nowMs)) p.moss else p.ochre,
                    )
                }
            }
        }

        // —— 导出 ——
        item {
            Spacer(Modifier.height(10.dp))
            SectionTitle(text = "带走这一节", trailing = null)
            Spacer(Modifier.height(8.dp))
            ShikeCard(tint = p.sheet) {
                Text(
                    text = "一个自包含 HTML：时间轴、证据回链、待确认清单都在里面，双击就能开，不需要联网。",
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
                Spacer(Modifier.height(10.dp))
                val exp = model.export
                if (exp != null) {
                    KeyValueRow("文件大小", Fmt.kb(exp.sizeKb), valueColor = p.moss)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = exp.note,
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkFaint,
                    )
                    Spacer(Modifier.height(10.dp))
                }
                PillButton(text = if (exp == null) "导出为 HTML" else "重新导出", onClick = onExport)
            }
        }

        // —— 存储预算 ——
        item {
            Spacer(Modifier.height(10.dp))
            SectionTitle(text = "现场文档预算", trailing = "上限 ${Config.SCENE_MAX_KB} KB")
            Spacer(Modifier.height(8.dp))
            ShikeCard(tint = p.sheet) {
                Text(
                    text = model.budget,
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "schema ${model.scene.schema} · 现场 ${model.scene.id} · 时钟 ${model.scene.clock.n}",
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkFaint,
                )
            }
        }

        item {
            Spacer(Modifier.height(16.dp))
            Text(
                text = "内核 ${
                    listOf(
                        TimeBase.javaClass.simpleName,
                        "anchors",
                        "quality",
                        "leitner",
                        "sync",
                        "continuum",
                        "merge",
                    ).joinToString(" · ")
                }（JVM 单元测试覆盖）",
                style = MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
            )
        }
    }
}

@Composable
private fun OtherDeviceRow(device: Device) {
    val p = ShikeTheme.palette
    val online = device.net == "online"
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dimens.radiusCard))
            .padding(horizontal = 12.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Dot(color = if (online) p.moss else p.inkFaint, size = 7.dp)
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f)) {
            Text(device.name, style = MaterialTheme.typography.bodyMedium, color = p.ink)
            Text(
                text = kindLabel(device.kind) + " · " + if (online) "在线" else "离线（改动会自动排队）",
                style = MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
            )
        }
        Text(
            text = "${device.battery}%",
            style = MaterialTheme.typography.labelSmall,
            color = if (device.battery < 20) p.ochre else p.inkFaint,
        )
    }
}

@Composable
private fun MergeButton(onMerge: () -> Unit, count: Int) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dimens.radiusCard))
            .background(p.mossDim.copy(alpha = 0.5f))
            .border(Dimens.hairline, p.moss.copy(alpha = 0.35f), RoundedCornerShape(Dimens.radiusCard))
            .clickableNoRipple(onMerge)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = "与平板合并",
                style = MaterialTheme.typography.titleSmall,
                color = p.ink,
            )
            Text(
                text = if (count == 0) "模拟一次双端离线后的合并" else "上次合并留下 $count 条记录",
                style = MaterialTheme.typography.labelSmall,
                color = p.inkSoft,
            )
        }
        Text(
            text = "合并",
            style = MaterialTheme.typography.labelLarge,
            color = p.moss,
        )
    }
}

@Composable
private fun TierChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val p = ShikeTheme.palette
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(Dimens.radiusChip))
            .background(if (selected) p.ink else p.sheetTint)
            .clickableNoRipple(onClick)
            .padding(horizontal = 11.dp, vertical = 6.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (selected) p.paper else p.inkSoft,
            maxLines = 1,
        )
    }
}

@Composable
private fun PillButton(text: String, onClick: () -> Unit) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(11.dp))
            .background(p.ink)
            .clickableNoRipple(onClick)
            .padding(horizontal = 16.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge, color = p.paper, maxLines = 1)
    }
}

@Composable
private fun tierColor(tier: SyncTier): androidx.compose.ui.graphics.Color = when (tier) {
    SyncTier.ONLINE -> ShikeTheme.palette.moss
    SyncTier.WEAK -> ShikeTheme.palette.ochre
    SyncTier.OFFLINE -> ShikeTheme.palette.inkFaint
}

@Composable
private fun tierBg(tier: SyncTier): androidx.compose.ui.graphics.Color = when (tier) {
    SyncTier.ONLINE -> ShikeTheme.palette.mossDim
    SyncTier.WEAK -> ShikeTheme.palette.ochreDim
    SyncTier.OFFLINE -> ShikeTheme.palette.sheetTint
}

@Composable
private fun tierColorOf(tier: com.shike.core.ClockTier): androidx.compose.ui.graphics.Color = when (tier) {
    com.shike.core.ClockTier.ACOUSTIC -> ShikeTheme.palette.moss
    com.shike.core.ClockTier.NETWORK -> ShikeTheme.palette.ochre
    com.shike.core.ClockTier.SYSTEM -> ShikeTheme.palette.inkFaint
}

private fun kindLabel(kind: String): String = when (kind) {
    Device.KIND_TABLET -> "平板"
    Device.KIND_DESKTOP -> "电脑"
    else -> "手机"
}

private fun ruleLabel(rule: String): String = when (rule) {
    "delete_wins" -> "删除优先"
    "lww" -> "取较晚"
    "complete_wins" -> "完成单向"
    "union" -> "并集"
    else -> "已裁决"
}
