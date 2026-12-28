// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * The source table: every interface message, in the words it is written in
 * first. Its shape is the contract — `messages.en.ts` declares itself typed by
 * it, so a missing translation, an extra key, or a translation whose function
 * takes different parameters is a compile error rather than a blank string at
 * runtime.
 *
 * Values are strings when they take no parameters and functions when they do.
 * The parameters live in the signature, not in a placeholder syntax: nothing
 * parses these strings, so nothing can disagree about what a placeholder means.
 * Both languages accept the same parameters, whether or not each of them needs
 * every one.
 *
 * Keys are semantic (`settings.language.title`), never a source sentence. The
 * same word can be two different messages, and one message can be quoted by a
 * second surface; a sentence used as a key can do neither.
 *
 * A value is also allowed to be a list of sentences. Some copy is a list by
 * nature — the steps under a startup failure — and splitting each item into its
 * own key or joining them into one paragraph would lose the structure the page
 * renders. Lists are read with `tList` and sentences with `t`; the two key types
 * cannot be passed to the wrong function.
 *
 * A message function that returns one of a fixed set of sentences annotates its
 * return type as `string`. Without the annotation the return type is inferred as a
 * literal union of the Chinese wording, and the other language can no longer be
 * assigned to it — which reads as a translation error but is a typing artefact.
 *
 * The static launch page cannot import this table: it has to be right before any
 * module is evaluated. Its two sentences live in `index.html`, once per language.
 */
export const messages = {
  'settings.interface.title': '界面',
  /** The row inside the interface section; the group names itself with it. */
  'settings.language.title': '语言',
  /** Each language names itself; both tables keep the same word for each option. */
  'settings.language.zh': '简体中文',
  'settings.language.en': 'English',
  'settings.language.failed': '切换语言失败：当前内容没能保存，保存好再试一次。',
  'setting.fingerDrawing.label': '手指书写',
  'setting.holdToErase.label': '停顿变橡皮擦',
  /** A help chip's accessible name, built from the name of the setting it explains. */
  'setting.helpLabel': (name: string) => `${name}说明`,
  /** The shortcuts guide names a switch and the position that switch has to be in. */
  'guide.settingMarker': (name: string, on: boolean) => `需${on ? '开启' : '关闭'}“${name}”`,

  /** The settings panel's own shell: what it is called and what its regions are. */
  'settings.title': '设置',
  'settings.close': '关闭设置',
  'settings.body': '设置内容',
  'settings.section.rendering': '渲染',
  'settings.section.input': '输入',
  'settings.section.storage': '存储',
  'settings.section.diagnostics': '诊断',

  /**
   * Every settings item names itself here. Names quoted by another surface live in
   * `setting-labels.ts`; the rest are read where they are drawn.
   */
  'setting.renderResolution.label': '渲染分辨率',
  'setting.frameRate.label': '动画帧率',
  'setting.speedSmoothing.label': '粗细平滑强度',
  'setting.positionSmoothing.label': '位置平滑强度',
  'setting.diagnosticsLog.label': '诊断日志',
  'setting.storagePersistence.label': '持久化存储',
  'setting.storageUsage.label': '已用空间',

  /** Help copy. The smoothing notes quote the default, which no language translates. */
  'setting.renderResolution.help':
    '越高画面越细腻，也越占性能。自动会按当前设备的屏幕选一个足够清晰、又不至于太吃性能的档位；掉帧或发烫时往下调。',
  'setting.fingerDrawing.help':
    '关闭后，单指触摸画布不再书写，而是平移画布；双指平移与缩放、手写笔和鼠标的操作都不受影响。默认开启。',
  'setting.holdToErase.help':
    '画笔落笔后按住不动约 0.5 秒，这一笔会临时变成橡皮擦，抬起笔后恢复画笔。它只影响当前这一笔，不改变工具栏选择的工具；手写笔、触摸和鼠标都适用。',
  'setting.speedSmoothing.help': (defaultStrength: number) =>
    `强度越高，笔画粗细变化越平稳，对运笔速度变化的响应也越慢。0 关闭平滑，默认 ${defaultStrength}。下一笔生效，不平滑笔迹位置。`,
  'setting.positionSmoothing.help': (defaultStrength: number) =>
    `强度越高，越能减少笔迹抖动，但急弯和细小转折更容易被拉平。0 关闭平滑，默认 ${defaultStrength}。下一笔生效，不影响粗细平滑。`,
  'setting.diagnosticsLog.help':
    '导出最近的控制台输出、未捕获的错误和指针输入采样，以及浏览器、画布与版本信息，用于在打不开开发者工具的设备上排查问题。记录一直在后台保留最近一小段，导出只是把它读出来，不会开始新的记录。文件是 zip 压缩的纯文本。',

  /** Readouts. The value itself is a number; only the words around it are translated. */
  'setting.frameRate.off': '关闭',
  'setting.frameRate.unlimited': '无限制',
  'setting.smoothingStrength.zero': '0（关闭）',
  'setting.speedSmoothing.offValue': '关闭粗细平滑',
  'setting.positionSmoothing.offValue': '关闭位置平滑',
  'setting.renderResolution.auto': '自动',
  'setting.renderResolution.autoCurrent': (percent: string) => `自动（当前 ${percent}%）`,
  'setting.diagnosticsLog.export': '导出',
  'setting.diagnosticsLog.exported': '诊断日志已下载',
  /** Read only facts about browser storage: never a promise of safety. */
  'setting.storagePersistence.granted': '已授予：浏览器不会因存储压力或长期未访问而自动清理本地数据',
  'setting.storagePersistence.denied': '未授予：磁盘紧张或长期不访问时，浏览器可能清理本地数据',
  'setting.storagePersistence.unsupported': '此浏览器不支持申请持久化存储',
  'setting.storagePersistence.pending': '读取中',
  'setting.storagePersistence.grant': '授予',
  'setting.storagePersistence.help':
    '先把本站安装成应用（添加到主屏幕或安装到桌面），再点“授予”，更可能成功。浏览器通常只在本站作为应用安装后才会授予持久化存储：普通标签页里多半会拒绝，Firefox 则会弹窗询问。注意安装后的应用与普通标签页可能是两份存储（iOS 上确实分开）：重要文稿先导出再装，先在 Safari 的工作区菜单里导出工作区，再在主屏应用里导入。',
  'setting.storagePersistence.grantedFeedback': '已授予持久化存储',
  'setting.storagePersistence.deniedFeedback': '未授予，浏览器没有同意这次申请',
  'setting.storageUsage.unavailable': '不可用',

  /**
   * The Layer sidebar. A Layer names itself by its number and its state, never by
   * its Shader, so the identity survives switching effects. Buttons carry two
   * forms: an accessible name that says which Layer it acts on, and a short title
   * for the hover tooltip.
   */
  /** Shared by every dialog, whichever face opens it. */
  'common.cancel': '取消',
  'common.confirm': '确认',
  /**
   * Sentences and actions more than one face shows. They live here because the
   * words do not change with the face; a fragment whose wording follows its own
   * noun stays in that surface's family instead.
   */
  'common.rename': '重命名',
  'common.delete': '删除',
  'common.irreversible': '此操作无法撤销。',
  /** The sentence a failed action falls back to when the thrown value carries no message. */
  'common.errorUnknown': '操作失败，发生未知错误',

  /**
   * The drawing toolbar: history, the tool switch, and the width control. The
   * tool names are also quoted by `current-paper-editor` when it returns focus,
   * but it selects the tool by its stable selection value, not by this name.
   */
  'toolbar.label': '绘图工具栏',
  'toolbar.undo': '撤销',
  'toolbar.redo': '重做',
  'toolbar.toolGroup': '绘图模式切换',
  'toolbar.brush': '画笔',
  'toolbar.eraser': '橡皮擦',
  'toolbar.width.label': '粗细',
  'toolbar.width.editTitle': '左右拖动调整粗细，双击编辑',

  /** The Workspace sidebar shell. Its name is the area, not the Paper list inside it. */
  'sidebar.label': '工作区侧栏',
  'sidebar.close': '关闭侧栏',
  'sidebar.toggle': (open: boolean): string => open ? '收起侧栏' : '打开侧栏',
  'sidebar.openSettings': '打开设置',
  'sidebar.repository': '在 GitHub 查看 -1paper 仓库',

  /**
   * The app menu in the Sidebar header. Its two entries name panels, so the panel
   * titles are these same two keys — one name per thing, whichever surface says it.
   * The panel's close and body labels are sentences of their own, not built from
   * the title.
   */
  'appMenu.label': '-1paper 应用菜单',
  'appMenu.content': '应用菜单',
  'appMenu.releaseNotes': '版本说明',
  'appMenu.inputGuide': '操作说明',
  'appMenu.repositoryEntry': '项目地址',
  'appMenu.repositoryLabel': '在 GitHub 打开 -1paper 项目',

  'inputGuide.close': '关闭操作说明',
  'inputGuide.body': '操作说明内容',

  /**
   * The shortcuts guide is a manual: an intent names itself, and each input lists
   * the tokens pressed in order. A token is either interface copy (`鼠标左键`) or a
   * key cap that no language changes (`Z`, `Shift`, `⌘`); the catalog says which.
   */
  'guide.intent.write': '书写',
  'guide.intent.erase': '擦除',
  'guide.intent.pan': '平移',
  'guide.intent.zoom': '缩放',
  'guide.intent.undo': '撤销',
  'guide.intent.redo': '重做',
  'guide.input.leftMouse': '鼠标左键',
  'guide.input.rightMouse': '鼠标右键',
  'guide.input.middleMouse': '鼠标中键',
  'guide.input.mouseBack': '鼠标后退键',
  'guide.input.mouseForward': '鼠标前进键',
  'guide.input.wheel': '鼠标滚轮',
  'guide.input.stylus': '手写笔',
  'guide.input.oneFingerDrag': '单指拖动',
  'guide.input.twoFingerDrag': '双指拖动',
  'guide.input.holdStill': '按住不动',
  'guide.input.space': '空格',
  'guide.input.drag': '拖动',

  /**
   * The release notes panel's shell. Its body is the changelog in the reader's
   * language, falling back to English when that copy cannot be read.
   */
  'releaseNotes.close': '关闭版本说明',
  'releaseNotes.body': '版本说明内容',
  'releaseNotes.empty': '这一版的更新记录没有读到。',
  'releaseNotes.previousVersion': (version: string) => `之前用的是 ${version}`,
  'releaseNotes.allChanges': '查看全部更新记录',

  'layer.sidebar.label': '图层侧栏',
  'layer.sidebar.title': '图层',
  /** The Layer Rail's own name and empty state: it lists quick picks, not the full sidebar. */
  'layer.rail.label': '图层列表',
  'layer.rail.empty': '无可绘制图层',
  'layer.rail.emptyDescription': '没有可以绘制的图层，建议新增图层。',
  'layer.rail.activeGroup': '当前图层',
  /** The toggle that pulls the Layer sidebar open; the Workspace sidebar keeps its own wording. */
  'layer.sidebar.toggle': (expanded: boolean): string => expanded ? '关闭图层侧栏' : '打开图层侧栏',
  /** The view-linking toggle shared by the Layer Rail and the Layer Sidebar. */
  'layer.link': '联动',
  'layer.unlink': '取消联动',
  'layer.add': '添加图层',
  'layer.expandAll': '全部展开',
  'layer.collapseAll': '全部折叠',
  'layer.label': (number: number) => `图层 ${number}`,
  'layer.labelDisabled': (number: number) => `图层 ${number}（已禁用）`,
  'layer.toggleEnabled': (enabled: boolean): string => enabled ? '禁用图层' : '启用图层',
  'layer.toggleEnabledAria': (number: number, enabled: boolean) => `${enabled ? '禁用' : '启用'}图层 ${number}`,
  'layer.toggleCollapsed': (collapsed: boolean): string => collapsed ? '展开' : '折叠',
  'layer.toggleCollapsedAria': (label: string, collapsed: boolean) => `${collapsed ? '展开' : '折叠'}${label}`,
  'layer.sectionActionsAria': (number: number) => `图层 ${number} 操作`,
  'layer.moveUpAria': (number: number) => `上移图层 ${number}`,
  'layer.moveUp': '上移一层',
  'layer.moveDownAria': (number: number) => `下移图层 ${number}`,
  'layer.moveDown': '下移一层',
  'layer.duplicateAria': (number: number) => `复制图层 ${number}`,
  'layer.duplicate': '复制图层',
  'layer.duplicating': '正在复制…',
  'layer.clearAria': (number: number) => `清空图层 ${number}`,
  'layer.clear': '清空图层',
  'layer.deleteAria': (number: number) => `删除图层 ${number}`,
  'layer.delete': '删除图层',
  'layer.effectFallback': '渲染效果',
  'layer.helpLabel': (name: string) => `${name}说明`,
  'layer.openTemplateLibraryAria': (number: number) => `打开图层 ${number} 模板库`,
  'layer.openTemplateLibrary': '打开模板库',
  'layer.editShaderAria': (number: number) => `编辑图层 ${number} Shader`,
  'layer.editShader': '打开 Shader 编辑器',
  'layer.activate': (label: string) => `激活${label}`,
  'layer.activateUnavailable': '该图层不使用本层笔画，无法激活',
  'layer.current': (label: string) => `${label}（当前图层）`,
  'layer.clearConfirmTitle': (number: number) => `清空图层 ${number}？`,
  'layer.deleteConfirmTitle': (number: number) => `删除图层 ${number}？`,
  'layer.deleteCurrentConfirmTitle': '删除当前图层？',
  'layer.clearConfirmDescription': '将清空该图层的全部笔画，此操作不可撤销！',
  'layer.confirmDescription': '此操作不可撤销！',

  /**
   * The Paper list and the Workspace menu that acts on all of it. A Paper names
   * itself: the messages that mention one take the name as a parameter and never
   * translate it.
   */
  'paper.list.label': 'Paper 列表',
  'paper.create': '新建',
  'paper.item.menuAria': (name: string) => `${name} 的菜单`,
  'paper.item.actionsAria': (name: string) => `${name} 操作`,
  'paper.item.renameField': (name: string) => `重命名 ${name}`,
  'paper.item.duplicate': '创建副本',
  'paper.item.moveToTop': '置顶',
  'paper.item.export': '导出',
  'paper.delete.title': (name: string) => `删除“${name}”？`,
  'paper.loadFailure.title': '当前 Paper 无法加载',
  'paper.loadFailure.body': '请从侧栏切换其他 Paper 或新建 Paper',
  'workspace.menu.label': 'Workspace 菜单',
  'workspace.menu.actionsLabel': 'Workspace 操作',
  'workspace.newLogoPaper': '新建 Logo Paper',
  'workspace.import': '导入 Paper',
  'workspace.export': '导出工作区',
  'workspace.clear': '清空工作区',
  'workspace.clearConfirm.title': '清空工作区？',
  'workspace.clearConfirm.description': (token: string) => `所有 Paper 将被永久删除。请输入“${token}”以确认。`,
  'workspace.clearConfirm.field': '确认清空工作区',
  /**
   * The word the user has to type. The sentence above quotes it instead of
   * repeating it, and the confirm button compares against this same word — so the
   * instruction and the rule that enforces it cannot drift apart.
   */
  'workspace.clearConfirm.token': '清空工作区',

  /**
   * The notices above the drawing area. They share one close word and each names
   * its own subject; the two that list their subjects keep the separator in the
   * message, so the caller hands over finished items and nothing else.
   */
  'notice.region': '画布提示',
  'notice.dismiss': '关闭',
  'notice.drawingBlocked.close': '关闭书写提示',
  'notice.drawingBlocked.layerDisabled': '当前图层已禁用，请启用图层或切换到其他可绘制图层后书写。',
  'notice.drawingBlocked.effect': '当前图层效果不使用本层笔画，请切换到笔画图层后书写。',
  'notice.error.close': '关闭错误提示',
  'notice.loadFailed.detail': (detail: string) => `当前 Paper 无法加载，请切换或新建：${detail}`,
  'notice.shaderVersion.close': '关闭 Shader 版本警告',
  'notice.shaderVersion.body': (items: readonly string[]) =>
    `此 Paper 的 ${items.join('、')} 版本不兼容当前 Shader API，已保留源码并使用默认渲染。`,
  'notice.shaderVersion.item': (layerNumber: number, fileApi: number, currentApi: number) =>
    `Layer ${layerNumber}（文件声明 Shader API v${fileApi}，当前版本 v${currentApi}）`,
  'notice.shaderFallback.close': '关闭 Shader 警告',
  'notice.shaderFallback.body': (layers: readonly number[]) =>
    `此 Paper 的 Layer ${layers.join('、')} 的 Shader 无法编译，已使用默认渲染。`,
  'notice.shaderParameters.close': '关闭 Shader 参数恢复提示',
  'notice.shaderParameters.summary': (layers: number, items: number) =>
    `部分图层保存的 Shader 参数无法恢复，已忽略无效项或改用默认值（${layers} 个图层，共 ${items} 项）。`,
  'notice.shaderParameters.toggle': (expanded: boolean): string => expanded ? '收起详情' : '查看详情',
  'notice.shaderParameters.details': 'Shader 参数恢复详情',
  /** A line keeps its two emphasised parts as elements, so only the punctuation moves. */
  'notice.shaderParameters.parameterSeparator': '：',
  'notice.shaderParameters.detailOpen': '（',
  'notice.shaderParameters.detailClose': '）',
  'notice.shaderParameters.action.groupDefaults': '整组已用默认值',
  'notice.shaderParameters.action.ignored': '已忽略',
  'notice.shaderParameters.action.defaultValue': '已用默认值',
  'notice.shaderParameters.reason.invalidValues': '保存的参数集合无效。',
  'notice.shaderParameters.reason.invalidName': '参数名不合法。',
  'notice.shaderParameters.reason.unknownParameter': '当前 Shader 未声明该参数。',
  'notice.shaderParameters.reason.invalidValue': '保存的取值无效。',

  /**
   * The status line and the view-link hint beside the Canvas. A DOM presenter
   * writes them, so they are read when the event arrives, not at import time.
   */
  'status.save.running': '正在保存…',
  'status.save.complete': '已保存',
  'status.load.running': '正在加载…',
  'status.load.complete': '已加载',
  'status.viewLink.linked': '已联动：所有图层同步移动和缩放',
  'status.viewLink.unlinked': '已取消联动：仅移动和缩放当前图层',

  /**
   * The whole-page failures around the editor: a lost GPU device and the
   * workspace loading line. The failure that made these necessary is a runtime
   * detail and arrives as a parameter.
   */
  'deviceLost.title': 'WebGPU 设备已丢失',
  'deviceLost.saving': '正在自动保存当前 Paper…',
  'deviceLost.saved': '当前 Paper 已自动保存。',
  'deviceLost.saveFailed': (detail: string) => `当前 Paper 自动保存失败：${detail}`,
  'deviceLost.recover': '请刷新页面后恢复',
  'workspace.loading': '正在处理 Paper…',
  /** Rendered only when React itself failed, so it reads the resolved language and no state. */
  'appFailure.retry': '请刷新页面后重试',

  /**
   * Autosave gives up when the Paper is not in a state it can save. Both lines
   * describe a skipped save, never a failed one.
   */
  'notice.autosave.notLoaded': '当前 Paper 尚未完成加载，未执行自动保存。',
  'notice.autosave.notBound': '当前 Paper 正在切换或尚未完成绑定，未执行自动保存。',

  /**
   * The template library. User template names are content, not interface copy:
   * the messages that mention one take it as a parameter and never translate it.
   * App-shipped built-in templates carry their own localized display names below,
   * selected by stable UUID so a user template with the same words is untouched.
   * Preview failures keep their detail verbatim for the same reason — only the
   * sentence around it belongs here.
   */
  'template.builtinName.inkPen': '水性笔',
  'template.builtinName.gridPaper': '网格纸',
  'template.builtinName.hud': 'HUD',
  'template.builtinName.fallingLeaves': '落叶特效',
  'template.builtinName.rainbow': '彩虹',
  'template.builtinName.ghostPen': '重影笔',
  'template.builtinName.outlinePen': '描边笔',
  'template.builtinName.cornellBoxPathTracer': '康奈尔盒路径追踪',
  'template.builtinName.breakout': '打砖块',
  'template.library.label': '模板库',
  'template.library.close': '关闭模板库',
  'template.group.user': '我的模板',
  'template.group.system': '系统预置',
  'template.group.experimental': '实验功能',
  'template.group.empty.user': '尚未保存模板',
  'template.group.empty.system': '暂无系统预置',
  'template.group.empty.experimental': '暂无实验模板',
  'template.group.list.user': '我的模板列表',
  'template.group.list.system': '系统预置列表',
  'template.group.list.experimental': '实验功能列表',
  'template.card.menuAria': (name: string) => `${name} 的菜单`,
  'template.card.actionsAria': (name: string) => `${name} 操作`,
  'template.action.apply': '应用',
  'template.applying': '应用中…',
  'template.appliedFallback': '模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。',
  'template.preview.pending': '生成中…',
  'template.preview.unavailable': '预览不可用',
  'template.preview.tierGroupAria': '预览大小',
  'template.preview.tier.small': '小',
  'template.preview.tier.medium': '中',
  'template.preview.tier.large': '大',
  'template.preview.tier.short.small': '小',
  'template.preview.tier.short.medium': '中',
  'template.preview.tier.short.large': '大',
  'template.dialog.saveAs.title': '另存为模板',
  'template.dialog.rename.title': '重命名模板',
  'template.nameField': '模板名称',
  'template.nameRequired': '请输入模板名称。',
  'template.warning.incompatible': '模板版本不兼容，可能存在风险。',
  'template.delete.title': (name: string) => `删除“${name}”？`,
  'template.preview.failure': (detail: string) => `预览失败：${detail}`,
  'template.preview.unavailableDetail': (detail: string) => `预览不可用：${detail}`,
  'template.preview.deviceLost': '预览设备已丢失',
  'template.preview.apiMismatch': (templateApi: number, currentApi: number) =>
    `模板 Shader API ${templateApi} 与当前 API ${currentApi} 不一致。`,
  'template.preview.compileFailed': (diagnostics: string): string =>
    `预览 Shader 编译失败，使用默认渲染。${diagnostics ? `\n${diagnostics}` : ''}`,

  /** The Shader editor window: the status line, the warnings, and the footer actions. */
  'shader.apply.unknownError': '应用失败，发生未知错误',
  'shader.apply.failed': (detail: string) => `应用失败：${detail}`,
  'shader.status.applying': '正在应用…',
  'shader.status.dirtyFallback': '当前已应用版本正在使用默认渲染；有未应用更改',
  'shader.status.dirty': '有未应用更改',
  'shader.status.fallback': '已应用，但正在使用默认渲染',
  'shader.status.applied': '已应用',
  /** The window name keeps the Shader term in both interfaces. */
  'shader.window.title': 'Shader 编辑器',
  'shader.window.close': '关闭 Shader 编辑器',
  'shader.pane.code': '代码',
  'shader.pane.parameters': '参数',
  'shader.help.link': 'Shader API 帮助（在新标签页打开）',
  'shader.draft.label': 'WGSL 草稿',
  'shader.warnings.region': 'Shader 警告',
  'shader.warnings.customGpuBinding': (apiVersion: number) =>
    `自定义 GPU binding 不属于 Shader API v${apiVersion}，不保证兼容性。`,
  'shader.warnings.title': '已应用的 Shader 有警告',
  'shader.warnings.body': '以下声明未生效，或不在 Shader API 的兼容承诺内。',
  'shader.warnings.line': (line: number, message: string) => `第 ${line} 行：${message}`,
  'shader.warnings.compile.title': '已应用，但 Shader 编译失败',
  'shader.warnings.compile.body': 'Layer 正使用默认渲染。请修正 WGSL 后再次应用。',
  'shader.diagnostics.region': 'Shader 编译诊断',
  /** The host-level diagnostic has no source position; its label stays as the runtime prints it. */
  'shader.diagnostics.where': (line: number | null, column: number | null): string =>
    line === null ? 'Shader ABI runtime' : `第 ${line} 行${column === null ? '' : `，第 ${column} 列`}：`,
  'shader.parameters.stale': '参数对应已应用版本，应用草稿后更新参数声明',
  'shader.parameters.failed': (detail: string) => `参数修改失败：${detail}`,
  'shader.footer.saveTemplate': '另存为模板',
  'shader.footer.saveTemplateUnavailable': '需要由当前 Brush Material 提供 Shader API version',
  'shader.footer.apply': '应用',
  'shader.footer.applying': '应用中…',
  'shader.confirm.overwrite.title': '覆盖未应用的 Shader 更改？',
  'shader.confirm.overwrite.body': '应用模板将覆盖当前 Shader 编辑器的未应用更改。',
  'shader.confirm.discard.title': '丢弃未应用的 Shader 更改？',
  'shader.confirm.discard.body': '关闭 Shader 编辑器将丢弃尚未应用的 WGSL 草稿。',
  'shader.opacity.hold': '按住查看画布',
  'shader.opacity.holdTitle': (percent: number) => `按住查看画布，松手恢复到 ${percent}%`,
  'shader.opacity.dragHint': (min: number) => `向左拖入空槽临时查看，松手回到 ${min}%`,
  'shader.opacity.label': '不透明度',
  'shader.opacity.peekValue': (percent: number) => `正在查看画布，松手恢复到 ${percent}%`,

  /** The parameter panel is shared by the Shader editor and the layer sidebar. */
  'param.helpLabel': (name: string) => `${name}说明`,
  'param.group.label': 'Shader 参数',
  'param.empty': '此 Shader 没有可调参数',
  'param.invalid': '参数值不可用',
  'param.unavailable': '当前图层的参数不可用',
  'param.numeric.editTitle': '输入数字，Enter 确认，Escape 取消',
  'param.numeric.readTitle': (valueText: string) =>
    `${valueText}（左右拖动调整，滚轮或方向键微调，双击编辑）`,
  'param.color.edit': (name: string) => `编辑 ${name}`,
  'param.color.current': (value: string) => `当前颜色 ${value}`,
  'param.color.popover': (name: string) => `${name} 颜色面板`,
  'param.color.close': (name: string) => `关闭 ${name} 颜色面板`,
  'param.color.group': (name: string) => `${name} 颜色控件`,
  'param.color.hex': (name: string) => `${name} HEX`,
  'param.color.hexLabel': 'HEX',

  /** A one-line terminal error, for a startup throw nobody could classify. */
  'boot.error.startFailed': '应用没能启动',

  /** The boot overlay's progress line, replaced as startup moves on. */
  'boot.status.openingWorkspace': '正在打开工作区',
  'boot.status.startingEngine': '正在启动绘图引擎',
  'boot.status.openingPaper': '正在打开当前文稿',

  /** The failure page: six labels shared by every reason, then one entry each. */
  'boot.failure.tag': '启动失败',
  'boot.failure.versionsLabel': '有 WebGPU 的浏览器',
  'boot.failure.stepsLabel': '可以试这些',
  'boot.failure.retry': '重试',
  'boot.failure.readme': '看 README',
  'boot.failure.report': '报告问题',
  'boot.failure.insecureContext.title': '这个地址不是 HTTPS',
  'boot.failure.insecureContext.lead':
    'WebGPU 只在安全上下文里可用。浏览器在 http:// 下不会把它交给页面，所以这里什么都画不出来。',
  'boot.failure.insecureContext.steps': [
    '用 https:// 打开本站。',
    '本地开发请用 http://localhost 或 http://127.0.0.1，这两个地址也算安全上下文。',
  ],
  'boot.failure.noNavigatorGpu.title': '这个浏览器没有 WebGPU',
  'boot.failure.noNavigatorGpu.lead':
    '-1paper 把每一层都当作一段 WGSL Shader 在 GPU 上运行。浏览器不提供 WebGPU，就没有东西可以画，这不是加载慢。',
  'boot.failure.noNavigatorGpu.versions': [
    'Chrome / Edge 113 及以上（Windows、macOS、ChromeOS）',
    'Chrome 144 及以上（Linux，需要 Intel Gen12 及更新的显卡）',
    'Chrome 121 及以上（Android 12 及以上）',
    'Safari 26 及以上（macOS 26、iOS 26）',
    'Firefox 141 及以上（仅 Windows）',
  ],
  'boot.failure.noNavigatorGpu.steps': [
    '如果是在微信、QQ、飞书或 IDE 的内置预览里打开的，把这个地址复制到桌面版 Chrome 或 Edge。',
    '如果之前关掉过 WebGPU 相关的实验开关，重新打开后刷新页面。',
  ],
  'boot.failure.noAdapter.title': '这台机器没有可用的 GPU',
  'boot.failure.noAdapter.lead':
    '浏览器支持 WebGPU，但没有找到能用的显卡。这多半不是浏览器版本的问题，而是这台机器没把 GPU 交出来。',
  'boot.failure.noAdapter.steps': [
    '打开 chrome://gpu，看 WebGPU 一行是不是 Hardware accelerated。',
    'Chrome 设置 → 系统 → 打开「使用硬件加速模式」，然后重启浏览器。',
    '虚拟机、远程桌面和云主机默认没有 GPU 直通，换一台物理机再试。',
    'Linux 需要可用的 Vulkan 驱动，vulkaninfo 能列出设备才算有。',
  ],
  'boot.failure.deviceLost.title': 'GPU 设备在启动时丢失',
  'boot.failure.deviceLost.lead': '显卡驱动被重置了。已经存下的文稿不会被覆盖，重新加载可以再试一次。',
  'boot.failure.deviceLost.steps': [
    '先关掉其他占用显卡的页面或程序，再点重试。',
    '如果每次都丢失，更新显卡驱动。',
  ],
  'boot.failure.unknown.title': '应用没能启动',
  'boot.failure.unknown.lead': '启动过程中出现了未预期的错误，第一帧还没画出来。刷新一次通常能排掉偶发问题。',
  'boot.failure.unknown.steps': [
    '刷新页面再试一次。',
    '如果每次都失败，把下面那行技术信息一起贴进 issue。',
  ],
};

export type Messages = typeof messages;

export type MessageKey = keyof Messages;

/** The arguments a key's value takes; empty for the plain-string messages. */
export type MessageArgs<K extends MessageKey> = Messages[K] extends (...args: infer A) => string ? A : [];

/** Keys whose value is a list of sentences; read them with `tList`. */
export type ListMessageKey = {
  [K in MessageKey]: Messages[K] extends readonly string[] ? K : never;
}[MessageKey];

/** Keys whose value is a sentence or a sentence builder; read them with `t`. */
export type TextMessageKey = {
  [K in MessageKey]: Messages[K] extends readonly string[] ? never : K;
}[MessageKey];
