// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { N1PaperCoreModule } from './n1paper-core.js';
import type { N1PaperRuntimeExports } from './runtime-types.js';
import type { N1Paper, PaperAnimation } from './index.js';

declare const core: N1PaperCoreModule;
declare const runtime: N1PaperRuntimeExports;

core._sd_create_stroke(1);
// @ts-expect-error Core exports retain their Emscripten leading underscore.
core.sd_create_stroke(1);

runtime.sd_create_stroke(1);
// @ts-expect-error Runtime exports do not expose C ABI names.
runtime._sd_create_stroke(1);

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends
  (<Value>() => Value extends Right ? 1 : 2) ? true : false;
type Assert<Value extends true> = Value;

type RuntimeSignatureMatchesCore = Assert<Equal<
  N1PaperRuntimeExports['sd_stroke_decode'],
  N1PaperCoreModule['_sd_stroke_decode']
>>;

type AnimationControls = Assert<Equal<
  keyof PaperAnimation,
  'setFrameRate' | 'pause' | 'resume' | 'setTime' | 'getTime'
>>;
type PaperAnimationHandle = Assert<Equal<N1Paper['animation'], PaperAnimation>>;
type RemovedAnimationMethods = Assert<Equal<Extract<
  keyof N1Paper,
  'setAnimationFrameRate' | 'pauseAnimation' | 'resumeAnimation' | 'setAnimationTime' | 'getAnimationTime'
>, never>>;
