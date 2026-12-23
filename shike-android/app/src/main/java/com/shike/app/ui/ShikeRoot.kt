package com.shike.app.ui

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.shike.app.ui.components.CapsuleNavBar
import com.shike.app.ui.components.Dot
import com.shike.app.ui.components.Tab
import com.shike.app.ui.components.clickableNoRipple
import com.shike.app.ui.screens.CheckScreen
import com.shike.app.ui.screens.DeviceScreen
import com.shike.app.ui.screens.ReviewScreen
import com.shike.app.ui.screens.TimelineScreen
import com.shike.app.ui.screens.TodayScreen
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme
import com.shike.core.ClockTier
import com.shike.core.CheckState

/**
 * 根节点：状态栏内距、一屏内容、通栏底栏（五件事）。
 *
 * 底栏为什么是五格而不是四格：移动端的设计规范里底栏超过五格就要收进「更多」，
 * 而「待确认」是这个产品的证据链入口，收起来就等于把它藏了。
 * 五格恰好是上限，所以标题压到 10.5sp、图标 21dp，宽度用胶囊两端留白消化。
 */
@Composable
fun ShikeRoot(state: ShikeState, startTab: Tab = Tab.Today) {
    val p = ShikeTheme.palette
    val model = state.model
    var tab by remember { mutableStateOf(startTab) }
    var dialog by remember { mutableStateOf<DialogKind?>(null) }

    val openChecks = model.checkItems.count { it.state != CheckState.PASS }
    val tierColor = when (model.clockTier) {
        ClockTier.ACOUSTIC -> p.moss
        ClockTier.NETWORK -> p.ochre
        ClockTier.SYSTEM -> p.inkFaint
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(p.paper),
    ) {
        Column(Modifier.fillMaxSize()) {
            AppHeader(
                model = model,
                tierColor = tierColor,
                onTierClick = { tab = Tab.Device },
            )
            model.storageError?.let { error ->
                Text(
                    text = error,
                    modifier = Modifier.fillMaxWidth().background(p.ochreDim).padding(horizontal = Dimens.gutter, vertical = 6.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = p.ink,
                )
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                Crossfade(
                    targetState = tab,
                    label = "route",
                    modifier = Modifier.fillMaxSize(),
                ) { current ->
                when (current) {
                    Tab.Today -> TodayScreen(
                        model = model,
                        onCapture = { state.capturePage() },
                        onSpeak = { dialog = DialogKind.SPEAK },
                        onAddTodo = { dialog = DialogKind.TODO },
                        onToggleTodo = { state.toggleTodo(it) },
                        onOpenCheck = { tab = Tab.Check },
                        onOpenReview = { tab = Tab.Review },
                        onOpenTimeline = { tab = Tab.Timeline },
                        modifier = Modifier.fillMaxSize(),
                    )

                    Tab.Timeline -> TimelineScreen(
                        model = model,
                        modifier = Modifier.fillMaxSize(),
                    )

                    Tab.Check -> CheckScreen(
                        model = model,
                        onResolve = { id, st, fix -> state.resolve(id, st, fix) },
                        modifier = Modifier.fillMaxSize(),
                    )

                    Tab.Review -> ReviewScreen(
                        model = model,
                        onGrade = { id, ok -> state.grade(id, ok) },
                        modifier = Modifier.fillMaxSize(),
                    )

                    Tab.Device -> DeviceScreen(
                        model = model,
                        onNetwork = { loss, rtt -> state.changeNetwork(loss, rtt) },
                        onMerge = { state.mergeWithPeer() },
                        onPackRelay = { state.packRelay() },
                        onExport = { state.exportHtml() },
                        onDropPending = { state.dropPendingItem(it) },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
        }
        }

        CapsuleNavBar(
            current = tab,
            onSelect = { tab = it },
            badges = mapOf(
                Tab.Check to openChecks,
                Tab.Review to model.dueCards.size,
            ),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding(), 
        )

        dialog?.let { kind ->
            InputSheet(
                title = if (kind == DialogKind.SPEAK) "说一句" else "记一条",
                placeholder = if (kind == DialogKind.SPEAK) {
                    "比如：这里的 ξ 为什么存在？"
                } else {
                    "比如：把罗尔定理的三个条件抄一遍"
                },
                hint = if (kind == DialogKind.SPEAK) {
                    "演示模式：这里输入文字来模拟一条课堂记录，不会录音或申请麦克风权限。"
                } else {
                    "这条会挂在当前时间点上，跟着视频走。"
                },
                onDismiss = { dialog = null },
                onConfirm = { text ->
                    if (kind == DialogKind.SPEAK) state.speak(text) else state.addTodo(text)
                    dialog = null
                },
            )
        }
    }
}

@Composable
private fun AppHeader(
    model: ShikeUiModel,
    tierColor: Color,
    onTierClick: () -> Unit,
) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = Dimens.gutter, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = "拾课 · ${model.courseTitle}",
                style = MaterialTheme.typography.labelMedium,
                color = p.inkFaint,
            )
            Text(
                text = model.sessionTitle,
                style = MaterialTheme.typography.titleLarge,
                color = p.ink,
                fontWeight = FontWeight.SemiBold,
            )
        }
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(Dimens.radiusChip))
                .clickableNoRipple(onTierClick)
                .padding(horizontal = 6.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Dot(tierColor, 6.dp)
            Spacer(Modifier.width(5.dp))
            Text(
                text = model.clockTier.label,
                style = MaterialTheme.typography.labelSmall,
                color = p.inkSoft,
            )
        }
    }
}

private enum class DialogKind { SPEAK, TODO }

/**
 * 「说一句 / 记一条」的输入层。
 *
 * 不用 ModalBottomSheet：那个组件的停靠位置由 Material 决定，
 * 我们要让输入框贴着键盘、同时保留上面可见的现场，所以自己做一层。
 */
@Composable
private fun InputSheet(
    title: String,
    placeholder: String,
    hint: String,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    val p = ShikeTheme.palette
    var text by remember { mutableStateOf("") }
    val focus = remember { FocusRequester() }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.25f))
                .clickableNoRipple(onDismiss),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(p.sheet)
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .padding(start = Dimens.gutter, end = Dimens.gutter, top = 16.dp, bottom = 16.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = p.ink,
                    )
                    Spacer(Modifier.weight(1f))
                    Text(
                        text = "取消",
                        style = MaterialTheme.typography.labelMedium,
                        color = p.inkFaint,
                        modifier = Modifier
                            .clip(RoundedCornerShape(Dimens.radiusChip))
                            .clickableNoRipple(onDismiss)
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }

                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(p.paper)
                        .border(1.dp, p.line, RoundedCornerShape(12.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.weight(1f)) {
                        if (text.isEmpty()) {
                            Text(
                                text = placeholder,
                                style = MaterialTheme.typography.bodyMedium,
                                color = p.inkFaint,
                            )
                        }
                        BasicTextField(
                            value = text,
                            onValueChange = { text = it },
                            textStyle = TextStyle(color = p.ink, fontSize = 15.sp, lineHeight = 20.sp),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = {
                                if (text.isNotBlank()) onConfirm(text)
                            }),
                            modifier = Modifier
                                .fillMaxWidth()
                                .focusRequester(focus),
                        )
                    }
                    Text(
                        text = "发送",
                        style = MaterialTheme.typography.labelLarge,
                        color = if (text.isBlank()) p.inkFaint else p.moss,
                        modifier = Modifier
                            .clip(RoundedCornerShape(Dimens.radiusChip))
                            .clickableNoRipple { if (text.isNotBlank()) onConfirm(text) }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }

                Spacer(Modifier.height(9.dp))
                Text(
                    text = hint,
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkFaint,
                )
            }
        }
    }

    LaunchedEffect(Unit) { focus.requestFocus() }
}
