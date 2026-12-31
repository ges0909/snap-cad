/**
 * Evaluates CAD status-line/HUD input expressions (DraftBoard/Graphite style).
 * Returns null for empty input, invalid syntax, unknown identifiers/functions,
 * or non-finite results.
 */

import { MM_PER_UNIT, mmPerUnit } from './units';
import type { UnitSystem } from '../storage/DocumentSchema';

// Longest first: mm before m, '' before '.
const UNIT_SUFFIXES = ["''", 'mm', 'cm', 'in', 'm', '"', "'"];

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  sin: (x) => Math.sin((x * Math.PI) / 180),
  cos: (x) => Math.cos((x * Math.PI) / 180),
  atan: (x) => (Math.atan(x) * 180) / Math.PI,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  truncate: Math.trunc,
  abs: Math.abs,
  ceiling: Math.ceil,
  floor: Math.floor,
  neg: (x) => -x,
  round: Math.round,
};

const NUMBER_RE = /^(?:\d+(?:[,.]\d+)?|[,.]\d+)(?:[eE][+-]?\d+)?/;
const IDENT_RE = /^[a-z]+/;
// Inch amount following a foot literal: CAD notation 1'12'' or 1'12".
const INCH_AFTER_FOOT_RE = /^\s*(?:\d+(?:[,.]\d+)?|[,.]\d+)\s*(?:"|'')/;

class Parser {
  private pos = 0;

  constructor(
    private readonly input: string,
    private readonly units: UnitSystem | null,
  ) {}

  parseExpression(): number {
    let value = this.parseTerm();
    for (;;) {
      this.skipWhitespace();
      const op = this.input[this.pos];
      if (op !== '+' && op !== '-') return value;
      this.pos++;
      const rhs = this.parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
  }

  atEnd(): boolean {
    this.skipWhitespace();
    return this.pos >= this.input.length;
  }

  private parseTerm(): number {
    let value = this.parseFactor();
    for (;;) {
      this.skipWhitespace();
      const op = this.input[this.pos];
      if (op !== '*' && op !== '/' && op !== ':') return value;
      this.pos++;
      const rhs = this.parseFactor();
      if (op === '*') value *= rhs;
      else value /= rhs;
    }
  }

  private parseFactor(): number {
    this.skipWhitespace();
    const ch = this.input[this.pos];
    if (ch === '+' || ch === '-') {
      this.pos++;
      const value = this.parseFactor();
      return ch === '-' ? -value : value;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    this.skipWhitespace();
    const ch = this.input[this.pos];
    if (ch === '(') {
      this.pos++;
      const value = this.parseExpression();
      this.skipWhitespace();
      if (this.input[this.pos] !== ')') throw new Error('expected )');
      this.pos++;
      return value;
    }
    if (ch !== undefined && /[\d.,]/.test(ch)) return this.parseNumber();
    if (ch !== undefined && /[a-z]/.test(ch)) return this.parseFunction();
    throw new Error('expected number, function or (');
  }

  private parseNumber(): number {
    const match = NUMBER_RE.exec(this.input.slice(this.pos));
    if (!match) throw new Error('invalid number');
    this.pos += match[0].length;
    const value = parseFloat(match[0].replace(',', '.'));
    this.skipWhitespace();
    for (const unit of UNIT_SUFFIXES) {
      if (!this.input.startsWith(unit, this.pos)) continue;
      const units = this.units;
      if (units === null) throw new Error('unit suffix in angle');
      this.pos += unit.length;
      let mm = value * mmPerUnit(unit);
      if (unit === "'") {
        // CAD feet/inches notation: 1'12'' or 1'12" = 1 foot + 12 inches.
        const inches = INCH_AFTER_FOOT_RE.exec(this.input.slice(this.pos));
        if (inches) {
          this.pos += inches[0].length;
          mm +=
            parseFloat(inches[0].replace(/["'\s]/g, '').replace(',', '.')) *
            25.4;
        }
      }
      // Unitless literals are already in document units; unit literals are
      // converted via millimeters into the document unit.
      return mm / MM_PER_UNIT[units];
    }
    return value;
  }

  private parseFunction(): number {
    const match = IDENT_RE.exec(this.input.slice(this.pos));
    if (!match) throw new Error('invalid identifier');
    const fn = FUNCTIONS[match[0]];
    if (!fn) throw new Error(`unknown function: ${match[0]}`);
    this.pos += match[0].length;
    this.skipWhitespace();
    if (this.input[this.pos] !== '(') throw new Error('expected (');
    this.pos++;
    const arg = this.parseExpression();
    this.skipWhitespace();
    if (this.input[this.pos] !== ')') throw new Error('expected )');
    this.pos++;
    return fn(arg);
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos]!)) {
      this.pos++;
    }
  }
}

function evaluate(input: string, units: UnitSystem | null): number | null {
  if (input.trim() === '') return null;
  const parser = new Parser(input, units);
  try {
    const result = parser.parseExpression();
    if (!parser.atEnd() || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

export function evaluateExpression(
  input: string,
  units: UnitSystem,
): number | null {
  return evaluate(input, units);
}

/** Evaluates a degree value or formula; length unit suffixes are not allowed. */
export function evaluateAngleExpression(input: string): number | null {
  return evaluate(input, null);
}
