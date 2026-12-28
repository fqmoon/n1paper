// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Messages } from './messages';

/** "a", "a and b", "a, b and c": the last two joined the way a sentence joins them. */
function joinEnglishList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * A count with its noun in the form English needs. Two counts of the same
 * sentence can disagree: one Layer can hold many items.
 */
function counted(count: number, one: string, other: string): string {
  return `${count} ${new Intl.PluralRules('en').select(count) === 'one' ? one : other}`;
}

/**
 * The translation, shaped by the source table rather than by a second
 * declaration of the same keys. English follows `docs/terminology/app.md` for
 * the names it already fixes (Finger Drawing, Hold to Erase) instead of
 * inventing a second vocabulary in the interface.
 *
 * A message whose parameters only one language uses still takes them: the pair
 * has to accept the same arguments, so the call site does not learn which
 * language it is speaking to.
 */
export const english: Messages = {
  'settings.interface.title': 'Interface',
  'settings.language.title': 'Language',
  'settings.language.zh': '简体中文',
  'settings.language.en': 'English',
  'settings.language.failed': 'Could not switch language: your work was not saved. Try again once it saves.',
  'setting.fingerDrawing.label': 'Finger Drawing',
  'setting.holdToErase.label': 'Hold to Erase',
  'setting.helpLabel': (name) => `${name} help`,
  'guide.settingMarker': (name, on) => `Requires ${name} ${on ? 'on' : 'off'}`,

  'settings.title': 'Settings',
  'settings.close': 'Close settings',
  'settings.body': 'Settings content',
  'settings.section.rendering': 'Rendering',
  'settings.section.input': 'Input',
  'settings.section.storage': 'Storage',
  'settings.section.diagnostics': 'Diagnostics',

  'setting.renderResolution.label': 'Render Resolution',
  'setting.frameRate.label': 'Frame Rate',
  'setting.speedSmoothing.label': 'Thickness Smoothing',
  'setting.positionSmoothing.label': 'Position Smoothing',
  'setting.diagnosticsLog.label': 'Diagnostics Log',
  'setting.storagePersistence.label': 'Persistent Storage',
  'setting.storageUsage.label': 'Space Used',

  'setting.renderResolution.help':
    'Higher values look finer and cost more. Auto picks a level that is sharp enough for this screen without using too much performance; lower it if the frame rate drops or the device gets hot.',
  'setting.fingerDrawing.help':
    'When off, one finger on the canvas pans instead of drawing; two-finger pan and zoom, the stylus and the mouse are unaffected. On by default.',
  'setting.holdToErase.help':
    'Hold the pen still for about 0.5 seconds after a stroke starts and that stroke becomes an eraser; lifting the pen restores the brush. It affects only that stroke and does not change the tool picked in the toolbar; stylus, touch and mouse all apply.',
  'setting.speedSmoothing.help': (defaultStrength) =>
    `Higher values smooth the change in thickness and respond more slowly to changes in stroke speed. 0 turns smoothing off; the default is ${defaultStrength}. It takes effect on the next stroke and does not smooth stroke position.`,
  'setting.positionSmoothing.help': (defaultStrength) =>
    `Higher values reduce jitter in the stroke, but sharp corners and small turns are flattened more easily. 0 turns smoothing off; the default is ${defaultStrength}. It takes effect on the next stroke and does not affect thickness smoothing.`,
  'setting.diagnosticsLog.help':
    'Exports recent console output, uncaught errors and pointer input samples, plus browser, canvas and version information, for tracking down problems on devices where developer tools cannot be opened. The log always keeps a short recent stretch in the background; exporting only reads it out and does not start a new recording. The file is plain text in a zip archive.',

  'setting.frameRate.off': 'Off',
  'setting.frameRate.unlimited': 'Unlimited',
  'setting.smoothingStrength.zero': '0 (off)',
  'setting.speedSmoothing.offValue': 'Thickness smoothing off',
  'setting.positionSmoothing.offValue': 'Position smoothing off',
  'setting.renderResolution.auto': 'Auto',
  'setting.renderResolution.autoCurrent': (percent) => `Auto (currently ${percent}%)`,
  'setting.diagnosticsLog.export': 'Export',
  'setting.diagnosticsLog.exported': 'Diagnostics log downloaded',
  'setting.storagePersistence.granted': 'Granted: the browser will not clear local data because storage runs low or the site goes unused',
  'setting.storagePersistence.denied': 'Not granted: the browser may clear local data when storage runs low or the site goes unused',
  'setting.storagePersistence.unsupported': 'This browser does not support requesting persistent storage',
  'setting.storagePersistence.pending': 'Checking',
  'setting.storagePersistence.grant': 'Grant',
  'setting.storagePersistence.help':
    'Install this site as an app first (add it to the home screen or install it on the desktop), then choose Grant for a better chance. Browsers usually grant persistent storage only after a site is installed as an app: in an ordinary tab they mostly refuse, and Firefox asks with a prompt. Note that the installed app and ordinary tabs may keep separate storage (they do on iOS): export important papers first, export the workspace in Safari and then import it in the home-screen app.',
  'setting.storagePersistence.grantedFeedback': 'Persistent storage granted',
  'setting.storagePersistence.deniedFeedback': 'Not granted: the browser declined this request',
  'setting.storageUsage.unavailable': 'Unavailable',

  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.errorUnknown': 'Something went wrong, and the error is unknown.',
  'common.rename': 'Rename',
  'common.delete': 'Delete',
  'common.irreversible': 'This cannot be undone.',

  'toolbar.label': 'Drawing toolbar',
  'toolbar.undo': 'Undo',
  'toolbar.redo': 'Redo',
  'toolbar.toolGroup': 'Drawing mode',
  'toolbar.brush': 'Brush',
  'toolbar.eraser': 'Eraser',
  'toolbar.width.label': 'Width',
  'toolbar.width.editTitle': 'Drag left or right to adjust width; double-click to edit',

  'sidebar.label': 'Workspace sidebar',
  'sidebar.close': 'Close sidebar',
  'sidebar.toggle': (open) => open ? 'Collapse sidebar' : 'Open sidebar',
  'sidebar.openSettings': 'Open settings',
  'sidebar.repository': 'View the -1paper repository on GitHub',

  'appMenu.label': '-1paper app menu',
  'appMenu.content': 'App menu',
  'appMenu.releaseNotes': 'Release Notes',
  'appMenu.inputGuide': 'Input Guide',
  'appMenu.repositoryEntry': 'Project link',
  'appMenu.repositoryLabel': 'Open the -1paper project on GitHub',

  'inputGuide.close': 'Close Input Guide',
  'inputGuide.body': 'Input Guide content',

  /* Key caps (Z, Shift, ⌘) are never translated; only the words around them are. */
  'guide.intent.write': 'Write',
  'guide.intent.erase': 'Erase',
  'guide.intent.pan': 'Pan',
  'guide.intent.zoom': 'Zoom',
  'guide.intent.undo': 'Undo',
  'guide.intent.redo': 'Redo',
  'guide.input.leftMouse': 'Left mouse',
  'guide.input.rightMouse': 'Right mouse',
  'guide.input.middleMouse': 'Middle mouse',
  'guide.input.mouseBack': 'Mouse back button',
  'guide.input.mouseForward': 'Mouse forward button',
  'guide.input.wheel': 'Mouse wheel',
  'guide.input.stylus': 'Stylus',
  'guide.input.oneFingerDrag': 'One-finger drag',
  'guide.input.twoFingerDrag': 'Two-finger drag',
  'guide.input.holdStill': 'Hold still',
  'guide.input.space': 'Space',
  'guide.input.drag': 'Drag',

  'releaseNotes.close': 'Close Release Notes',
  'releaseNotes.body': 'Release Notes content',
  'releaseNotes.empty': 'The release notes for this version could not be read.',
  'releaseNotes.previousVersion': (version) => `Previously ${version}`,
  'releaseNotes.allChanges': 'See all release notes',

  'layer.sidebar.label': 'Layer sidebar',
  'layer.sidebar.title': 'Layers',
  'layer.rail.label': 'Layer list',
  'layer.rail.empty': 'No drawable layers',
  'layer.rail.emptyDescription': 'There are no layers you can draw on. Add a layer to start drawing.',
  'layer.rail.activeGroup': 'Current layer',
  'layer.sidebar.toggle': (expanded) => expanded ? 'Close layer sidebar' : 'Open layer sidebar',
  'layer.link': 'Link',
  'layer.unlink': 'Unlink',
  'layer.add': 'Add layer',
  'layer.expandAll': 'Expand all',
  'layer.collapseAll': 'Collapse all',
  'layer.label': (number) => `Layer ${number}`,
  'layer.labelDisabled': (number) => `Layer ${number} (disabled)`,
  'layer.toggleEnabled': (enabled) => enabled ? 'Disable layer' : 'Enable layer',
  'layer.toggleEnabledAria': (number, enabled) => `${enabled ? 'Disable' : 'Enable'} layer ${number}`,
  'layer.toggleCollapsed': (collapsed) => collapsed ? 'Expand' : 'Collapse',
  'layer.toggleCollapsedAria': (label, collapsed) => `${collapsed ? 'Expand' : 'Collapse'} ${label}`,
  'layer.sectionActionsAria': (number) => `Layer ${number} actions`,
  'layer.moveUpAria': (number) => `Move layer ${number} up`,
  'layer.moveUp': 'Move up one layer',
  'layer.moveDownAria': (number) => `Move layer ${number} down`,
  'layer.moveDown': 'Move down one layer',
  'layer.duplicateAria': (number) => `Duplicate layer ${number}`,
  'layer.duplicate': 'Duplicate layer',
  'layer.duplicating': 'Duplicating…',
  'layer.clearAria': (number) => `Clear layer ${number}`,
  'layer.clear': 'Clear layer',
  'layer.deleteAria': (number) => `Delete layer ${number}`,
  'layer.delete': 'Delete layer',
  'layer.effectFallback': 'Rendering effect',
  'layer.helpLabel': (name) => `${name} help`,
  'layer.openTemplateLibraryAria': (number) => `Open Template Library for layer ${number}`,
  'layer.openTemplateLibrary': 'Open Template Library',
  'layer.editShaderAria': (number) => `Edit Shader for layer ${number}`,
  'layer.editShader': 'Open Shader Editor',
  'layer.activate': (label) => `Activate ${label}`,
  'layer.activateUnavailable': 'This layer does not use its own strokes and cannot be activated',
  'layer.current': (label) => `${label} (current layer)`,
  'layer.clearConfirmTitle': (number) => `Clear layer ${number}?`,
  'layer.deleteConfirmTitle': (number) => `Delete layer ${number}?`,
  'layer.deleteCurrentConfirmTitle': 'Delete the current layer?',
  'layer.clearConfirmDescription': 'This clears every stroke in the layer and cannot be undone!',
  'layer.confirmDescription': 'This cannot be undone!',

  'paper.list.label': 'Paper list',
  'paper.create': 'New',
  'paper.item.menuAria': (name) => `Menu for ${name}`,
  'paper.item.actionsAria': (name) => `${name} actions`,
  'paper.item.renameField': (name) => `Rename ${name}`,
  'paper.item.duplicate': 'Duplicate',
  'paper.item.moveToTop': 'Move to top',
  'paper.item.export': 'Export',
  'paper.delete.title': (name) => `Delete ${name}?`,
  'paper.loadFailure.title': 'This Paper cannot be loaded',
  'paper.loadFailure.body': 'Switch to another Paper in the sidebar or create a new one',
  'workspace.menu.label': 'Workspace menu',
  'workspace.menu.actionsLabel': 'Workspace actions',
  'workspace.newLogoPaper': 'New Logo Paper',
  'workspace.import': 'Import Paper',
  'workspace.export': 'Export workspace',
  'workspace.clear': 'Clear workspace',
  'workspace.clearConfirm.title': 'Clear workspace?',
  'workspace.clearConfirm.description': (token) =>
    `Every Paper will be permanently deleted. Type “${token}” to confirm.`,
  'workspace.clearConfirm.field': 'Confirm clearing the workspace',
  /* The same word the sentence quotes, and the same word the confirm button
     compares against — one key, so the instruction and the rule cannot drift. */
  'workspace.clearConfirm.token': 'Clear workspace',

  'notice.region': 'Canvas notices',
  'notice.dismiss': 'Close',
  'notice.drawingBlocked.close': 'Close the drawing notice',
  'notice.drawingBlocked.layerDisabled': 'This Layer is disabled. Enable it or switch to another Layer you can draw on, then write.',
  'notice.drawingBlocked.effect': 'This Layer\u2019s effect does not use its own strokes. Switch to a stroke Layer, then write.',
  'notice.error.close': 'Close the error notice',
  'notice.loadFailed.detail': (detail) =>
    `This Paper could not be loaded. Switch to another Paper or create one: ${detail}`,
  'notice.shaderVersion.close': 'Close the Shader version warning',
  'notice.shaderVersion.body': (items) =>
    `Shader API version mismatch in this Paper: ${joinEnglishList(items)}. The source is kept and the default rendering is in use.`,
  'notice.shaderVersion.item': (layerNumber, fileApi, currentApi) =>
    `Layer ${layerNumber} (the file declares Shader API v${fileApi}, this build is v${currentApi})`,
  'notice.shaderFallback.close': 'Close the Shader warning',
  'notice.shaderFallback.body': (layers) =>
    `The Shader failed to compile for ${layers.length === 1 ? 'Layer' : 'Layers'} ${joinEnglishList(layers.map(String))}. The default rendering is in use.`,
  'notice.shaderParameters.close': 'Close the Shader parameter recovery notice',
  'notice.shaderParameters.summary': (layers, items) =>
    `Some saved Shader parameters could not be recovered: invalid items were ignored or replaced with defaults (${counted(layers, 'Layer', 'Layers')}, ${counted(items, 'item', 'items')}).`,
  'notice.shaderParameters.toggle': (expanded) => expanded ? 'Hide details' : 'Show details',
  'notice.shaderParameters.details': 'Shader parameter recovery details',
  'notice.shaderParameters.parameterSeparator': ': ',
  'notice.shaderParameters.detailOpen': ' (',
  'notice.shaderParameters.detailClose': ')',
  'notice.shaderParameters.action.groupDefaults': 'Group reset to defaults',
  'notice.shaderParameters.action.ignored': 'Ignored',
  'notice.shaderParameters.action.defaultValue': 'Default applied',
  'notice.shaderParameters.reason.invalidValues': 'The saved set of parameters was invalid.',
  'notice.shaderParameters.reason.invalidName': 'The parameter name is invalid.',
  'notice.shaderParameters.reason.unknownParameter': 'This Shader does not declare that parameter.',
  'notice.shaderParameters.reason.invalidValue': 'The saved value is invalid.',
  'status.save.running': 'Saving…',
  'status.save.complete': 'Saved',
  'status.load.running': 'Loading…',
  'status.load.complete': 'Loaded',
  'status.viewLink.linked': 'Linked: every Layer moves and zooms with this one',
  'status.viewLink.unlinked': 'Unlinked: only the current Layer moves and zooms',
  'deviceLost.title': 'WebGPU device lost',
  'deviceLost.saving': 'Saving the current Paper automatically…',
  'deviceLost.saved': 'The current Paper was saved automatically.',
  'deviceLost.saveFailed': (detail) => `The current Paper could not be saved automatically: ${detail}`,
  'deviceLost.recover': 'Reload the page to recover',
  'workspace.loading': 'Preparing the Paper…',
  'appFailure.retry': 'Reload the page and try again',

  'notice.autosave.notLoaded': 'This Paper has not finished loading, so nothing was saved automatically.',
  'notice.autosave.notBound': 'This Paper is switching or not bound yet, so nothing was saved automatically.',

  'template.builtinName.inkPen': 'Ink Pen',
  'template.builtinName.gridPaper': 'Grid Paper',
  'template.builtinName.hud': 'HUD',
  'template.builtinName.fallingLeaves': 'Falling Leaves',
  'template.builtinName.rainbow': 'Rainbow',
  'template.builtinName.ghostPen': 'Ghost Pen',
  'template.builtinName.outlinePen': 'Outline Pen',
  'template.builtinName.cornellBoxPathTracer': 'Cornell Box Path Tracer',
  'template.builtinName.breakout': 'Breakout',
  'template.library.label': 'Template Library',
  'template.library.close': 'Close Template Library',
  'template.group.user': 'My Templates',
  'template.group.system': 'Built-in',
  'template.group.experimental': 'Experimental',
  'template.group.empty.user': 'No saved templates yet',
  'template.group.empty.system': 'No built-in templates',
  'template.group.empty.experimental': 'No experimental templates yet',
  'template.group.list.user': 'My templates',
  'template.group.list.system': 'Built-in templates',
  'template.group.list.experimental': 'Experimental templates',
  'template.card.menuAria': (name) => `Menu for ${name}`,
  'template.card.actionsAria': (name) => `${name} actions`,
  'template.action.apply': 'Apply',
  'template.applying': 'Applying…',
  'template.appliedFallback': 'The template was applied, but its Shader failed to compile for this layer, so the default rendering is in use.',
  'template.preview.pending': 'Generating…',
  'template.preview.unavailable': 'Preview unavailable',
  'template.preview.tierGroupAria': 'Preview size',
  'template.preview.tier.small': 'Small',
  'template.preview.tier.medium': 'Medium',
  'template.preview.tier.large': 'Large',
  /* The header row is 36px per option; the words do not fit it, so the visible
   label is one letter and the whole word stays in the accessible name. */
  'template.preview.tier.short.small': 'S',
  'template.preview.tier.short.medium': 'M',
  'template.preview.tier.short.large': 'L',
  'template.dialog.saveAs.title': 'Save as Template',
  'template.dialog.rename.title': 'Rename Template',
  'template.nameField': 'Template name',
  'template.nameRequired': 'Enter a template name.',
  'template.warning.incompatible': 'The template version is incompatible, which may be risky.',
  'template.delete.title': (name) => `Delete ${name}?`,
  'template.preview.failure': (detail) => `Preview failed: ${detail}`,
  'template.preview.unavailableDetail': (detail) => `Preview unavailable: ${detail}`,
  'template.preview.deviceLost': 'The preview device was lost',
  'template.preview.apiMismatch': (templateApi, currentApi) =>
    `The template's Shader API ${templateApi} does not match the current API ${currentApi}.`,
  'template.preview.compileFailed': (diagnostics) =>
    `The preview Shader failed to compile, so the default rendering is in use.${diagnostics ? `\n${diagnostics}` : ''}`,

  'shader.apply.unknownError': 'The apply failed for an unknown reason',
  'shader.apply.failed': (detail) => `Apply failed: ${detail}`,
  'shader.status.applying': 'Applying…',
  'shader.status.dirtyFallback': 'The applied version uses the default rendering; there are unapplied changes',
  'shader.status.dirty': 'Unapplied changes',
  'shader.status.fallback': 'Applied, but using the default rendering',
  'shader.status.applied': 'Applied',
  'shader.window.title': 'Shader Editor',
  'shader.window.close': 'Close Shader Editor',
  'shader.pane.code': 'Code',
  'shader.pane.parameters': 'Parameters',
  'shader.help.link': 'Shader API help (opens in a new tab)',
  'shader.draft.label': 'WGSL draft',
  'shader.warnings.region': 'Shader warnings',
  'shader.warnings.customGpuBinding': (apiVersion) =>
    `Custom GPU bindings are not part of Shader API v${apiVersion}; compatibility is not guaranteed.`,
  'shader.warnings.title': 'The applied Shader has warnings',
  'shader.warnings.body': 'Some declarations were ignored or are not covered by the Shader API compatibility promise.',
  'shader.warnings.line': (line, message) => `Line ${line}: ${message}`,
  'shader.warnings.compile.title': 'Applied, but the Shader failed to compile',
  'shader.warnings.compile.body': 'Layer is using the default rendering. Fix the WGSL and apply again.',
  'shader.diagnostics.region': 'Shader compile diagnostics',
  /* The runtime label is a name, not a sentence: it stays as the runtime prints it. */
  'shader.diagnostics.where': (line, column): string =>
    line === null ? 'Shader ABI runtime' : `Line ${line}${column === null ? '' : `, column ${column}`}:`,
  'shader.parameters.stale': 'These parameters belong to the applied version; apply the draft to update the declarations',
  'shader.parameters.failed': (detail) => `Changing the parameter failed: ${detail}`,
  'shader.footer.saveTemplate': 'Save as Template',
  'shader.footer.saveTemplateUnavailable': 'The current Brush Material has to provide a Shader API version',
  'shader.footer.apply': 'Apply',
  'shader.footer.applying': 'Applying…',
  'shader.confirm.overwrite.title': 'Overwrite unapplied Shader changes?',
  'shader.confirm.overwrite.body': 'Applying the template will overwrite the unapplied changes in the Shader Editor.',
  'shader.confirm.discard.title': 'Discard unapplied Shader changes?',
  'shader.confirm.discard.body': 'Closing the Shader Editor will discard the unapplied WGSL draft.',
  'shader.opacity.hold': 'Hold to view the canvas',
  'shader.opacity.holdTitle': (percent) => `Hold to view the canvas; release to return to ${percent}%`,
  'shader.opacity.dragHint': (min) => `Drag left into the empty slot to peek; release to return to ${min}%`,
  'shader.opacity.label': 'Opacity',
  'shader.opacity.peekValue': (percent) => `Viewing the canvas; release to return to ${percent}%`,

  'param.helpLabel': (name) => `${name} help`,
  'param.group.label': 'Shader parameters',
  'param.empty': 'This Shader has no adjustable parameters',
  'param.invalid': 'The parameter value is not usable',
  'param.unavailable': 'The parameters for the current layer are not available',
  'param.numeric.editTitle': 'Type a number, Enter to confirm, Escape to cancel',
  'param.numeric.readTitle': (valueText) =>
    `${valueText} (drag left or right to adjust, wheel or arrow keys to fine-tune, double-click to edit)`,
  'param.color.edit': (name) => `Edit ${name}`,
  'param.color.current': (value) => `Current color ${value}`,
  'param.color.popover': (name) => `${name} color picker`,
  'param.color.close': (name) => `Close ${name} color picker`,
  'param.color.group': (name) => `${name} color controls`,
  'param.color.hex': (name) => `${name} HEX`,
  'param.color.hexLabel': 'HEX',

  'boot.error.startFailed': 'The application could not start',

  'boot.status.openingWorkspace': 'Opening workspace',
  'boot.status.startingEngine': 'Starting drawing engine',
  'boot.status.openingPaper': 'Opening current Paper',

  'boot.failure.tag': 'Startup failed',
  'boot.failure.versionsLabel': 'Browsers with WebGPU',
  'boot.failure.stepsLabel': 'Things to try',
  'boot.failure.retry': 'Retry',
  'boot.failure.readme': 'Read the README',
  'boot.failure.report': 'Report a problem',
  'boot.failure.insecureContext.title': 'This address is not HTTPS',
  'boot.failure.insecureContext.lead':
    'WebGPU only works in a secure context. A browser serving this page over http:// never hands WebGPU to it, so nothing can be drawn here.',
  'boot.failure.insecureContext.steps': [
    'Open this site over https://.',
    'For local development use http://localhost or http://127.0.0.1; both count as secure contexts.',
  ],
  'boot.failure.noNavigatorGpu.title': 'This browser has no WebGPU',
  'boot.failure.noNavigatorGpu.lead':
    '-1paper runs every layer as a WGSL shader on the GPU. Without WebGPU there is nothing to draw with — this is not a slow load.',
  'boot.failure.noNavigatorGpu.versions': [
    'Chrome / Edge 113 or newer (Windows, macOS, ChromeOS)',
    'Chrome 144 or newer (Linux, with an Intel Gen12 or newer GPU)',
    'Chrome 121 or newer (Android 12 or newer)',
    'Safari 26 or newer (macOS 26, iOS 26)',
    'Firefox 141 or newer (Windows only)',
  ],
  'boot.failure.noNavigatorGpu.steps': [
    'If you opened this inside WeChat, QQ, Feishu or an IDE preview, copy the address into desktop Chrome or Edge.',
    'If you ever turned off a WebGPU experiment flag, turn it back on and reload the page.',
  ],
  'boot.failure.noAdapter.title': 'This machine has no usable GPU',
  'boot.failure.noAdapter.lead':
    'The browser supports WebGPU but found no graphics card it can draw with. That is usually the machine, not the browser version.',
  'boot.failure.noAdapter.steps': [
    'Open chrome://gpu and check whether the WebGPU line says Hardware accelerated.',
    'In Chrome settings → System, turn on "Use graphics acceleration when available", then restart the browser.',
    'Virtual machines, remote desktops and cloud hosts have no GPU passthrough by default; try a physical machine.',
    'Linux needs a working Vulkan driver: vulkaninfo has to list a device.',
  ],
  'boot.failure.deviceLost.title': 'The GPU device was lost while starting',
  'boot.failure.deviceLost.lead':
    'The graphics driver was reset. Papers you already saved are not overwritten; reloading tries again.',
  'boot.failure.deviceLost.steps': [
    'Close other pages or programs using the GPU, then retry.',
    'If it is lost every time, update the graphics driver.',
  ],
  'boot.failure.unknown.title': 'The application did not start',
  'boot.failure.unknown.lead':
    'Something unexpected happened during startup and the first frame never drew. A reload usually clears a one-off problem.',
  'boot.failure.unknown.steps': [
    'Reload the page and try again.',
    'If it fails every time, paste the technical line below into an issue.',
  ],
};
