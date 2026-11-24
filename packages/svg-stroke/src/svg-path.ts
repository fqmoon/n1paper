// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Vec2 } from './affine.ts';

/** A straight run between two points. */
export interface LineSegment {
    readonly kind: 'line';
    readonly from: Vec2;
    readonly to: Vec2;
}

/** A cubic Bézier run between two points. */
export interface CubicSegment {
    readonly kind: 'cubic';
    readonly from: Vec2;
    readonly c1: Vec2;
    readonly c2: Vec2;
    readonly to: Vec2;
}

export type PathSegment = LineSegment | CubicSegment;

/**
 * One connected run of geometry. Elliptical arcs never appear here: they are
 * converted to cubics while parsing, so a single sampler can consume everything.
 */
export interface Subpath {
    readonly start: Vec2;
    readonly segments: readonly PathSegment[];
    readonly closed: boolean;
}

export class SvgPathSyntaxError extends SyntaxError {
    constructor(message: string) {
        super(message);
        this.name = 'SvgPathSyntaxError';
    }
}

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const SUPPORTED_COMMANDS = new Set('MmLlHhVvCcSsAaZz');
const ALL_COMMANDS = new Set('MmLlHhVvCcSsQqTtAaZz');
const PATH_COMMAND_PATTERN = /^[A-Za-z]$/;
const TAU = Math.PI * 2;
/** Arcs are split so no cubic spans more than a quarter turn. */
const MAX_ARC_SWEEP = Math.PI / 2;
/**
 * A quarter turn that came out a few ulps wide still counts as one step. Real
 * quarter arcs in source files are rarely exact, and splitting them for a
 * fraction of an arc second doubles the point count for no visible gain.
 */
const ARC_SWEEP_SLACK = 1e-5;

function isWhitespace(character: string): boolean {
    return character === ' ' || character === '\t' || character === '\n' || character === '\r' || character === '\f';
}

class Scanner {
    private index = 0;
    private readonly source: string;

    // Written out instead of a parameter property: strip-only type removal
    // (plain `node file.ts`) rejects that syntax.
    constructor(source: string) {
        this.source = source;
    }

    skipSeparators(): void {
        while (this.index < this.source.length) {
            const character = this.source[this.index];
            if (isWhitespace(character) || character === ',') this.index += 1;
            else break;
        }
    }

    atEnd(): boolean {
        this.skipSeparators();
        return this.index >= this.source.length;
    }

    peek(): string {
        return this.source[this.index] ?? '';
    }

    take(): string {
        const character = this.source[this.index] ?? '';
        this.index += 1;
        return character;
    }

    position(): number {
        return this.index;
    }

    readNumber(command: string): number {
        this.skipSeparators();
        const match = NUMBER_PATTERN.exec(this.source.slice(this.index));
        if (!match) {
            throw new SvgPathSyntaxError(`Command "${command}" expects a number at index ${this.index}`);
        }
        this.index += match[0].length;
        return Number(match[0]);
    }

    /** Arc flags are single characters; "01" is two flags, not the number 1. */
    readFlag(command: string): boolean {
        this.skipSeparators();
        const character = this.source[this.index];
        if (character !== '0' && character !== '1') {
            throw new SvgPathSyntaxError(`Command "${command}" expects an arc flag at index ${this.index}`);
        }
        this.index += 1;
        return character === '1';
    }
}

function samePoint(a: Vec2, b: Vec2): boolean {
    return a.x === b.x && a.y === b.y;
}

/**
 * Converts a SVG elliptical arc into cubic segments.
 * Returns `null` when the radii are degenerate, which the spec renders as a line.
 */
function arcToCubics(
    from: Vec2,
    radii: Vec2,
    rotationDegrees: number,
    largeArc: boolean,
    sweep: boolean,
    to: Vec2,
): PathSegment[] | null {
    if (samePoint(from, to)) return [];
    let rx = Math.abs(radii.x);
    let ry = Math.abs(radii.y);
    if (rx === 0 || ry === 0) return null;

    const phi = (rotationDegrees * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    const halfX = (from.x - to.x) / 2;
    const halfY = (from.y - to.y) / 2;
    const x1 = cosPhi * halfX + sinPhi * halfY;
    const y1 = -sinPhi * halfX + cosPhi * halfY;

    // Radii too small for the endpoints are scaled up, as the spec requires.
    const scale = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
    if (scale > 1) {
        const growth = Math.sqrt(scale);
        rx *= growth;
        ry *= growth;
    }

    const rxSquared = rx * rx;
    const rySquared = ry * ry;
    const denominator = rxSquared * y1 * y1 + rySquared * x1 * x1;
    const numerator = rxSquared * rySquared - denominator;
    const direction = largeArc === sweep ? -1 : 1;
    const factor = denominator === 0 ? 0 : direction * Math.sqrt(Math.max(0, numerator / denominator));

    const centerXPrime = (factor * rx * y1) / ry;
    const centerYPrime = (-factor * ry * x1) / rx;
    const centerX = cosPhi * centerXPrime - sinPhi * centerYPrime + (from.x + to.x) / 2;
    const centerY = sinPhi * centerXPrime + cosPhi * centerYPrime + (from.y + to.y) / 2;

    const ux = (x1 - centerXPrime) / rx;
    const uy = (y1 - centerYPrime) / ry;
    const vx = (-x1 - centerXPrime) / rx;
    const vy = (-y1 - centerYPrime) / ry;

    const startAngle = Math.atan2(uy, ux);
    let sweepAngle = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    if (!sweep && sweepAngle > 0) sweepAngle -= TAU;
    if (sweep && sweepAngle < 0) sweepAngle += TAU;

    const pointAt = (angle: number): Vec2 => {
        const ex = rx * Math.cos(angle);
        const ey = ry * Math.sin(angle);
        return { x: centerX + cosPhi * ex - sinPhi * ey, y: centerY + sinPhi * ex + cosPhi * ey };
    };
    const derivativeAt = (angle: number): Vec2 => {
        const ex = -rx * Math.sin(angle);
        const ey = ry * Math.cos(angle);
        return { x: cosPhi * ex - sinPhi * ey, y: sinPhi * ex + cosPhi * ey };
    };

    const steps = Math.max(1, Math.ceil(Math.abs(sweepAngle) / MAX_ARC_SWEEP - ARC_SWEEP_SLACK));
    const sweepPerStep = sweepAngle / steps;
    const handleScale = (4 / 3) * Math.tan(sweepPerStep / 4);

    const segments: PathSegment[] = [];
    let previous = from;
    let angle = startAngle;
    for (let step = 1; step <= steps; step += 1) {
        const nextAngle = angle + sweepPerStep;
        const last = step === steps;
        const end = last ? to : pointAt(nextAngle);
        const startDerivative = derivativeAt(angle);
        const endDerivative = derivativeAt(nextAngle);
        segments.push({
            kind: 'cubic',
            from: previous,
            c1: { x: previous.x + handleScale * startDerivative.x, y: previous.y + handleScale * startDerivative.y },
            c2: { x: end.x - handleScale * endDerivative.x, y: end.y - handleScale * endDerivative.y },
            to: end,
        });
        previous = end;
        angle = nextAngle;
    }
    return segments;
}

/**
 * Parses path position data into subpaths of lines and cubics.
 *
 * Only geometry is read: style, stroke width, caps and fills are not part of the
 * input, and arcs are converted so the result has a single curve kind.
 */
export function parseSvgPath(pathData: string): Subpath[] {
    const scanner = new Scanner(pathData);
    const subpaths: Subpath[] = [];

    let current: Vec2 = { x: 0, y: 0 };
    let start: Vec2 = current;
    let segments: PathSegment[] = [];
    let previousCubicControl: Vec2 | null = null;
    let command: string | null = null;

    const flush = (closed: boolean): void => {
        if (segments.length > 0) subpaths.push({ start, segments, closed });
        segments = [];
    };

    const point = (relative: boolean, x: number, y: number): Vec2 =>
        relative ? { x: current.x + x, y: current.y + y } : { x, y };

    const pushLine = (to: Vec2): void => {
        if (samePoint(current, to)) return;
        segments.push({ kind: 'line', from: current, to });
        current = to;
    };

    while (!scanner.atEnd()) {
        const next = scanner.peek();
        if (PATH_COMMAND_PATTERN.test(next)) {
            scanner.take();
            if (!ALL_COMMANDS.has(next)) {
                throw new SvgPathSyntaxError(`Unknown path command "${next}" at index ${scanner.position() - 1}`);
            }
            if (!SUPPORTED_COMMANDS.has(next)) {
                throw new SvgPathSyntaxError(`Unsupported path command "${next}" at index ${scanner.position() - 1}`);
            }
            command = next;
        } else if (command === null) {
            throw new SvgPathSyntaxError(`Expected a path command at index ${scanner.position()}`);
        } else if (command === 'm') {
            // Extra coordinate pairs after a moveto are implicit linetos.
            command = 'l';
        } else if (command === 'M') {
            command = 'L';
        }

        const relative = command === command.toLowerCase();
        const name = command.toUpperCase();

        switch (name) {
            case 'M': {
                flush(false);
                const to = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                current = to;
                start = to;
                previousCubicControl = null;
                break;
            }
            case 'L': {
                pushLine(point(relative, scanner.readNumber(command), scanner.readNumber(command)));
                previousCubicControl = null;
                break;
            }
            case 'H': {
                const x = scanner.readNumber(command);
                pushLine({ x: relative ? current.x + x : x, y: current.y });
                previousCubicControl = null;
                break;
            }
            case 'V': {
                const y = scanner.readNumber(command);
                pushLine({ x: current.x, y: relative ? current.y + y : y });
                previousCubicControl = null;
                break;
            }
            case 'C': {
                const c1 = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                const c2 = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                const to = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                segments.push({ kind: 'cubic', from: current, c1, c2, to });
                current = to;
                previousCubicControl = c2;
                break;
            }
            case 'S': {
                // The reflection rule only applies when the previous command was a cubic.
                const c1: Vec2 = previousCubicControl
                    ? { x: 2 * current.x - previousCubicControl.x, y: 2 * current.y - previousCubicControl.y }
                    : current;
                const c2 = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                const to = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                segments.push({ kind: 'cubic', from: current, c1, c2, to });
                current = to;
                previousCubicControl = c2;
                break;
            }
            case 'A': {
                const radii = { x: scanner.readNumber(command), y: scanner.readNumber(command) };
                const rotation = scanner.readNumber(command);
                const largeArc = scanner.readFlag(command);
                const sweep = scanner.readFlag(command);
                const to = point(relative, scanner.readNumber(command), scanner.readNumber(command));
                const cubics = arcToCubics(current, radii, rotation, largeArc, sweep, to);
                if (cubics === null) pushLine(to);
                else {
                    for (const segment of cubics) segments.push(segment);
                    if (cubics.length > 0) current = to;
                }
                previousCubicControl = null;
                break;
            }
            case 'Z': {
                pushLine(start);
                flush(true);
                current = start;
                previousCubicControl = null;
                break;
            }
            default:
                throw new SvgPathSyntaxError(`Unsupported path command "${name}"`);
        }
    }

    flush(false);
    return subpaths;
}
