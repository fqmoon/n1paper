// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { normalizeShaderParameterValue } from './brush-material.js';
import type { LayerId } from './layer-id.js';
import type { ShaderParamDefinition, ShaderParamValue } from './shader-abi.js';

/** A recoverable problem with parameter values in an imported file, not shader source. */
export interface ShaderParameterRecoveryWarning {
    readonly code: 'invalid-values' | 'invalid-name' | 'unknown-parameter' | 'invalid-value';
    /** Null for an invalid parameter collection; otherwise the original stored name. */
    readonly parameterName: string | null;
    readonly message: string;
}

/** A parameter recovery warning associated with a Layer in a successfully imported Paper. */
export interface PaperShaderParameterWarning extends ShaderParameterRecoveryWarning {
    readonly layerId: LayerId;
}

interface RecoveredShaderParameters {
    readonly parameterValues: Readonly<Record<string, ShaderParamValue>>;
    readonly shaderParameterWarnings: readonly ShaderParameterRecoveryWarning[];
}

/** Restore usable values independently. This tolerance applies only to file imports. */
export function recoverShaderParameters(
    definitions: readonly ShaderParamDefinition[],
    persistedValues: unknown,
): RecoveredShaderParameters {
    const values = Object.fromEntries(definitions.map(definition => [definition.name, definition.defaultValue]));
    const warnings: ShaderParameterRecoveryWarning[] = [];
    const report = (code: ShaderParameterRecoveryWarning['code'], parameterName: string | null, message: string) => {
        warnings.push(Object.freeze({ code, parameterName, message }));
    };
    if (persistedValues !== undefined) {
        const prototype = persistedValues !== null && typeof persistedValues === 'object'
            ? Object.getPrototypeOf(persistedValues) : undefined;
        if (persistedValues === null || typeof persistedValues !== 'object' || Array.isArray(persistedValues)
            || (prototype !== Object.prototype && prototype !== null)) {
            report('invalid-values', null, 'Saved shader parameter values must be an object; using declared defaults.');
        } else {
            const definitionsByName = new Map(definitions.map(definition => [definition.name, definition]));
            for (const [name, value] of Object.entries(persistedValues)) {
                if (!/^n1_param_[\p{XID_Continue}]+$/u.test(name)) {
                    report('invalid-name', name, 'Invalid saved shader parameter name; ignored.');
                    continue;
                }
                const definition = definitionsByName.get(name);
                if (!definition) {
                    report('unknown-parameter', name, 'Saved parameter is not declared by this shader; ignored.');
                    continue;
                }
                try {
                    values[name] = normalizeShaderParameterValue(definition, value);
                } catch (error) {
                    if (!(error instanceof TypeError)) throw error;
                    report('invalid-value', name, `${error.message}; using the declared default.`);
                }
            }
        }
    }
    return Object.freeze({
        parameterValues: Object.freeze(values),
        shaderParameterWarnings: Object.freeze(warnings),
    });
}
