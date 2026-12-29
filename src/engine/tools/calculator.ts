import { create, all } from 'mathjs';

const math: any = create(all);
const fractionMath: any = create(all, { number: 'Fraction' });

const DEG_FACTOR = Math.PI / 180;
const TRIG_KEYS = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'atan2'];

export type AngleMode = 'rad' | 'deg';

export interface CalculatorEvaluateInput {
  expression: string;
  angle_mode?: string;
  exact?: boolean;
}

export interface CalculatorEvaluateResult {
  ok: boolean;
  expression?: string;
  result?: string;
  numeric?: number;
  fraction?: string;
  ans?: any;
  angle_mode?: AngleMode;
  variables?: string[];
  error?: string;
}

export interface GraphPoint {
  x: number;
  y: number | null;
}

export interface GraphResult {
  ok: boolean;
  expression?: string;
  variable?: string;
  range?: { x_min: number; x_max: number };
  points?: GraphPoint[];
  roots?: number[];
  y_intercept?: { x: number; y: number } | null;
  min?: { x: number; y: number };
  max?: { x: number; y: number };
  turning_points?: { x: number; y: number; type: 'min' | 'max' }[];
  ascii_plot?: string;
  error?: string;
}

export interface GraphInput {
  expression: string;
  x_min?: number;
  x_max?: number;
  samples?: number;
  width?: number;
  height?: number;
  angle_mode?: string;
  variable?: string;
}

export function normalizeAngleMode(mode: unknown): AngleMode | undefined {
  if (mode === undefined || mode === null || mode === '') return undefined;
  const text = String(mode).trim().toLowerCase();
  if (text === 'deg' || text === 'degree' || text === 'degrees') return 'deg';
  if (text === 'rad' || text === 'radian' || text === 'radians') return 'rad';
  return undefined;
}

function normalizeExpression(expression: string): string {
  return expression
    .trim()
    .replace(/^\s*=/, '')
    .replace(/π/g, 'pi')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/\bAns\b/g, 'ans');
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function roundSig(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  if (value === 0) return 0;
  return Number(value.toPrecision(digits));
}

function isMatrixLike(value: any): boolean {
  return !!value && typeof value === 'object' && typeof value.toArray === 'function';
}

function isFractionLike(value: any): boolean {
  return !!value && typeof value === 'object' && typeof value.n === 'number' && typeof value.d === 'number' && typeof value.s === 'number';
}

function isComplexLike(value: any): boolean {
  return !!value && typeof value === 'object' && typeof value.re === 'number' && typeof value.im === 'number';
}

function isResultSet(value: any): boolean {
  return !!value && typeof value === 'object' && Array.isArray(value.entries);
}

function unwrapResult(value: any, expression: string): any {
  let current = value;
  if (isResultSet(current)) {
    const entries = current.entries.filter((entry: any) => entry !== undefined);
    current = entries.length ? entries[entries.length - 1] : undefined;
  } else if (Array.isArray(current) && /[\n;]/.test(expression) && !/^\s*\[/.test(expression)) {
    current = current.length ? current[current.length - 1] : undefined;
  }
  return current;
}

function isSymbolicNode(value: any): boolean {
  if (!value || typeof value !== 'object') return false;
  if (typeof math.isNode === 'function' && math.isNode(value)) return true;
  return typeof value.toString === 'function' && typeof value.type === 'string' && !isMatrixLike(value) && !isComplexLike(value) && !isFractionLike(value) && typeof value.toArray !== 'function' && typeof value.toNumber !== 'function' && value.re === undefined;
}

function isAnsValue(value: any): boolean {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'bigint') return true;
  if (!value || typeof value !== 'object') return false;
  if (isFractionLike(value) || isComplexLike(value) || isMatrixLike(value)) return true;
  if (typeof math.isUnit === 'function' && math.isUnit(value)) return true;
  if (typeof math.isBigNumber === 'function' && math.isBigNumber(value)) return true;
  return typeof value.toNumber === 'function' || typeof value.toArray === 'function';
}

function toPlain(value: any, depth = 0): any {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'function' || typeof value === 'symbol') return null;
  if (depth > 6) return null;
  if (isComplexLike(value)) return { re: value.re, im: value.im };
  if (isMatrixLike(value)) {
    try {
      const array = value.toArray();
      return Array.isArray(array) ? array.map((entry: any) => toPlain(entry, depth + 1)) : toPlain(array, depth + 1);
    } catch (e) {
      return null;
    }
  }
  if (isFractionLike(value)) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : String(value);
  }
  if (typeof value.toNumber === 'function') {
    try {
      const numeric = value.toNumber();
      if (typeof numeric === 'number' && Number.isFinite(numeric)) return numeric;
    } catch (e) {}
  }
  if (typeof math.isUnit === 'function' && math.isUnit(value)) {
    try { return String(value.toString()); } catch (e) {}
  }
  if (isSymbolicNode(value)) {
    try { return String(value.toString()); } catch (e) { return null; }
  }
  try {
    const text = JSON.stringify(value);
    if (text !== undefined) {
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) || (parsed && typeof parsed === 'object') ? parsed : null;
    }
  } catch (e) {}
  try {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
  } catch (e) {}
  try { return String(value); } catch (e) { return null; }
}

function cleanMathError(message: unknown): string {
  const text = String(message ?? 'Invalid expression');
  return text.replace(/\s+/g, ' ').trim();
}

function formatNumberText(value: number): string {
  return String(value);
}

export class CalculatorEngine {
  private scope: Record<string, any> = {};
  private angleMode: AngleMode = 'rad';

  constructor() {
    this.scope.ans = 0;
  }

  getAngleMode(): AngleMode {
    return this.angleMode;
  }

  private setAngleMode(mode?: AngleMode): void {
    if (!mode) return;
    if (mode === this.angleMode) return;
    if (mode === 'deg') {
      this.scope.sin = (x: number) => math.sin(x * DEG_FACTOR);
      this.scope.cos = (x: number) => math.cos(x * DEG_FACTOR);
      this.scope.tan = (x: number) => math.tan(x * DEG_FACTOR);
      this.scope.sec = (x: number) => 1 / math.cos(x * DEG_FACTOR);
      this.scope.csc = (x: number) => 1 / math.sin(x * DEG_FACTOR);
      this.scope.cot = (x: number) => 1 / math.tan(x * DEG_FACTOR);
      this.scope.asin = (x: number) => math.asin(x) / DEG_FACTOR;
      this.scope.acos = (x: number) => math.acos(x) / DEG_FACTOR;
      this.scope.atan = (x: number) => math.atan(x) / DEG_FACTOR;
      this.scope.atan2 = (y: number, x: number) => math.atan2(y, x) / DEG_FACTOR;
    } else {
      for (const key of TRIG_KEYS) {
        if (typeof this.scope[key] === 'function') delete this.scope[key];
      }
    }
    this.angleMode = mode;
  }

  getAnsPlain(): any {
    return toPlain(this.scope.ans) ?? 0;
  }

  setAns(value: any): void {
    this.scope.ans = value === undefined ? 0 : value;
  }

  getPlainScope(): Record<string, any> {
    const result: Record<string, any> = {};
    let count = 0;
    for (const key of Object.keys(this.scope)) {
      if (key === 'ans') continue;
      if (TRIG_KEYS.includes(key) && typeof this.scope[key] === 'function') continue;
      const value = this.scope[key];
      if (typeof value === 'function' || value === undefined) continue;
      const plain = toPlain(value);
      if (plain === null && value !== null) continue;
      result[key] = plain;
      count++;
      if (count >= 40) break;
    }
    return result;
  }

  private variableNames(): string[] {
    return Object.keys(this.scope)
      .filter(key => key !== 'ans' && typeof this.scope[key] !== 'function')
      .slice(0, 50);
  }

  private tryFraction(expression: string): string | undefined {
    try {
      const fScope: Record<string, any> = { ...this.scope };
      const fValueRaw = fractionMath.evaluate(expression, fScope);
      const fValue = unwrapResult(fValueRaw, expression);
      if (fractionMath.isFraction && fractionMath.isFraction(fValue)) {
        const ratio = fractionMath.format(fValue, { fraction: 'ratio' });
        if (typeof ratio === 'string' && ratio.includes('/') && !/\/1$/.test(ratio)) return ratio;
      }
    } catch (e) {}
    return undefined;
  }

  evaluate(input: CalculatorEvaluateInput): CalculatorEvaluateResult {
    const rawExpression = String(input?.expression ?? '').trim();
    if (!rawExpression) {
      return { ok: false, error: 'No expression was provided.' };
    }
    const requestedAngle = normalizeAngleMode(input?.angle_mode);
    if (input?.angle_mode !== undefined && requestedAngle === undefined) {
      return { ok: false, error: `Invalid angle_mode "${input.angle_mode}". Use "rad" or "deg".` };
    }
    this.setAngleMode(requestedAngle ?? 'rad');

    const expression = normalizeExpression(rawExpression);
    try {
      let value = math.evaluate(expression, this.scope);
      value = unwrapResult(value, expression);
      if (value === undefined) {
        return { ok: false, expression, error: 'Expression produced no result.' };
      }

      let resultText: string;
      let numeric: number | undefined;
      if (typeof value === 'number') {
        resultText = formatNumberText(value);
        if (Number.isFinite(value)) numeric = value;
      } else if (typeof value === 'bigint') {
        resultText = value.toString();
        numeric = Number(value);
      } else {
        resultText = math.format(value, { precision: 12 });
      }

      const fraction = input?.exact === false ? undefined : this.tryFraction(expression);

      let ans: any;
      if (isAnsValue(value)) {
        this.scope.ans = value;
        ans = toPlain(value);
      } else {
        ans = this.getAnsPlain();
      }

      return {
        ok: true,
        expression,
        result: resultText,
        numeric,
        fraction,
        ans,
        angle_mode: this.angleMode,
        variables: this.variableNames()
      };
    } catch (error: any) {
      return {
        ok: false,
        expression,
        error: cleanMathError(error?.message || error)
      };
    }
  }

  graph(input: GraphInput): GraphResult {
    const rawExpression = String(input?.expression ?? '').trim();
    if (!rawExpression) {
      return { ok: false, error: 'No expression was provided.' };
    }
    const requestedAngle = normalizeAngleMode(input?.angle_mode);
    if (input?.angle_mode !== undefined && requestedAngle === undefined) {
      return { ok: false, error: `Invalid angle_mode "${input.angle_mode}". Use "rad" or "deg".` };
    }
    this.setAngleMode(requestedAngle ?? 'rad');

    let variable = String(input?.variable || 'x').trim() || 'x';
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(variable) || variable === 'ans' || variable === 'pi' || variable === 'e') {
      return { ok: false, error: `Invalid variable name "${variable}".` };
    }

    const xMinRaw = input?.x_min === undefined ? -10 : Number(input.x_min);
    const xMaxRaw = input?.x_max === undefined ? 10 : Number(input.x_max);
    if (!Number.isFinite(xMinRaw) || !Number.isFinite(xMaxRaw)) {
      return { ok: false, error: 'x_min and x_max must be numbers.' };
    }
    if (xMinRaw >= xMaxRaw) {
      return { ok: false, error: 'x_min must be less than x_max.' };
    }
    const xMin = xMinRaw;
    const xMax = xMaxRaw;
    const sampleCount = clampInt(input?.samples, 81, 5, 501);
    const columns = clampInt(input?.width, 61, 21, 121);
    const rows = clampInt(input?.height, 21, 11, 41);

    let expression = normalizeExpression(rawExpression);
    const escapedVar = variable.replace(/\$/g, '\\$');
    const prefix = new RegExp(`^\\s*(?:y|f\\s*\\(\\s*${escapedVar}\\s*\\)|g\\s*\\(\\s*${escapedVar}\\s*\\)|${escapedVar})\\s*=\\s*`);
    expression = expression.replace(prefix, '');
    if (!expression.trim()) {
      return { ok: false, error: 'Expression is empty.' };
    }
    if (/[\n;]/.test(expression)) {
      return { ok: false, error: 'Graph expression must be a single expression.' };
    }

    const evalAt = (x: number): number | null => {
      try {
        const scope: Record<string, any> = { ...this.scope, [variable]: x };
        const raw = math.evaluate(expression, scope);
        const value = unwrapResult(raw, expression);
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value === 'bigint') return Number(value);
        if (isComplexLike(value)) return Math.abs(value.im) < 1e-12 ? value.re : null;
        if (typeof value?.toNumber === 'function') {
          const n = value.toNumber();
          return typeof n === 'number' && Number.isFinite(n) ? n : null;
        }
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
      } catch (e) {
        return null;
      }
    };

    const points: GraphPoint[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const x = i === sampleCount - 1 ? xMax : xMin + ((xMax - xMin) * i) / (sampleCount - 1);
      const y = evalAt(x);
      points.push({ x: roundSig(x, 12), y: y === null ? null : roundSig(y, 12) });
    }
    const finiteYs = points.map(point => point.y).filter((y): y is number => y !== null && Number.isFinite(y));
    if (!finiteYs.length) {
      return { ok: false, expression, variable, error: 'The expression did not produce any real values in this range.' };
    }
    const maxAbsY = Math.max(...finiteYs.map(y => Math.abs(y)), 1);
    const rootTolerance = Math.max(1e-6, 1e-4 * maxAbsY);

    const bisect = (left: number, right: number, fLeft: number): number | null => {
      let a = left;
      let b = right;
      let fa = fLeft;
      for (let i = 0; i < 80; i++) {
        const mid = (a + b) / 2;
        const fm = evalAt(mid);
        if (fm === null) return null;
        if (fm === 0 || Math.abs(b - a) < 1e-13 * Math.max(1, Math.abs(mid))) return mid;
        if ((fa < 0 && fm < 0) || (fa > 0 && fm > 0)) {
          a = mid;
          fa = fm;
        } else {
          b = mid;
        }
      }
      return (a + b) / 2;
    };

    const roots: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (point.y === null) continue;
      if (Math.abs(point.y) <= 1e-12 * maxAbsY) {
        roots.push(roundSig(point.x, 12));
        continue;
      }
      if (i === points.length - 1) break;
      const next = points[i + 1];
      if (next.y === null) continue;
      if (Math.abs(next.y) <= 1e-12 * maxAbsY) {
        roots.push(roundSig(next.x, 12));
        continue;
      }
      if ((point.y < 0 && next.y > 0) || (point.y > 0 && next.y < 0)) {
        const root = bisect(point.x, next.x, point.y);
        if (root !== null) {
          const fRoot = evalAt(root);
          if (fRoot !== null && Math.abs(fRoot) <= rootTolerance) {
            roots.push(roundSig(root, 12));
          }
        }
      }
    }
    const dedupedRoots: number[] = [];
    for (const root of roots.sort((a, b) => a - b)) {
      if (!dedupedRoots.length || Math.abs(root - dedupedRoots[dedupedRoots.length - 1]) > 1e-7 * Math.max(1, Math.abs(root))) {
        dedupedRoots.push(root);
      }
    }

    const golden = (a: number, b: number, wantMax: boolean): { x: number; y: number } | null => {
      const ratio = (Math.sqrt(5) - 1) / 2;
      let left = a;
      let right = b;
      let c = right - ratio * (right - left);
      let d = left + ratio * (right - left);
      let fc = evalAt(c);
      let fd = evalAt(d);
      if (fc === null || fd === null) return null;
      for (let i = 0; i < 70; i++) {
        if (Math.abs(right - left) < 1e-12 * Math.max(1, Math.abs(left), Math.abs(right))) break;
        const takeLeft = wantMax ? fc > fd : fc < fd;
        if (takeLeft) {
          right = d;
          d = c;
          fd = fc;
          c = right - ratio * (right - left);
          fc = evalAt(c);
          if (fc === null) return null;
        } else {
          left = c;
          c = d;
          fc = fd;
          d = left + ratio * (right - left);
          fd = evalAt(d);
          if (fd === null) return null;
        }
      }
      const x = (left + right) / 2;
      const y = evalAt(x);
      return y === null ? null : { x: roundSig(x, 12), y: roundSig(y, 12) };
    };

    const turningPoints: { x: number; y: number; type: 'min' | 'max' }[] = [];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const current = points[i];
      const next = points[i + 1];
      if (prev.y === null || current.y === null || next.y === null) continue;
      const isMin = current.y <= prev.y && current.y <= next.y && (current.y < prev.y || current.y < next.y);
      const isMax = current.y >= prev.y && current.y >= next.y && (current.y > prev.y || current.y > next.y);
      if (!isMin && !isMax) continue;
      const refined = golden(prev.x, next.x, isMax);
      // A refined extreme far beyond the sampled values usually means the
      // interval crosses a vertical asymptote (e.g. tan near pi/2), not a real turning point.
      if (refined && Math.abs(refined.y) > maxAbsY * 2) continue;
      const chosen = refined || { x: current.x, y: current.y };
      if (turningPoints.length && Math.abs(chosen.x - turningPoints[turningPoints.length - 1].x) < 1e-7 * Math.max(1, Math.abs(chosen.x))) continue;
      turningPoints.push({ x: roundSig(chosen.x, 7), y: roundSig(chosen.y, 8), type: isMax ? 'max' : 'min' });
    }

    let minPoint = points[0].y === null ? null : { x: points[0].x, y: points[0].y };
    let maxPoint = minPoint;
    for (const point of points) {
      if (point.y === null) continue;
      if (!minPoint || point.y < minPoint.y) minPoint = { x: point.x, y: point.y };
      if (!maxPoint || point.y > maxPoint.y) maxPoint = { x: point.x, y: point.y };
    }
    for (const tp of turningPoints) {
      if (tp.type === 'min' && (!minPoint || tp.y < minPoint.y)) minPoint = { x: tp.x, y: tp.y };
      if (tp.type === 'max' && (!maxPoint || tp.y > maxPoint.y)) maxPoint = { x: tp.x, y: tp.y };
    }

    let yIntercept: { x: number; y: number } | null = null;
    if (xMin <= 0 && xMax >= 0) {
      const y0 = evalAt(0);
      if (y0 !== null) yIntercept = { x: 0, y: roundSig(y0, 12) };
    }

    const plotValues: (number | null)[] = [];
    for (let c = 0; c < columns; c++) {
      const x = c === columns - 1 ? xMax : xMin + ((xMax - xMin) * c) / (columns - 1);
      plotValues.push(evalAt(x));
    }
    const finitePlot = plotValues.filter((y): y is number => y !== null && Number.isFinite(y));
    let plotMin = Math.min(...finitePlot);
    let plotMax = Math.max(...finitePlot);
    if (!Number.isFinite(plotMin) || !Number.isFinite(plotMax)) {
      plotMin = -1;
      plotMax = 1;
    }
    if (plotMin === plotMax) {
      plotMin -= 1;
      plotMax += 1;
    } else {
      const pad = (plotMax - plotMin) * 0.06;
      plotMin -= pad;
      plotMax += pad;
    }
    const grid: string[][] = Array.from({ length: rows }, () => Array.from({ length: columns }, () => ' '));
    const zeroRow = plotMin <= 0 && plotMax >= 0
      ? Math.round(((plotMax - 0) / (plotMax - plotMin)) * (rows - 1))
      : null;
    const zeroCol = xMin <= 0 && xMax >= 0
      ? Math.round(((0 - xMin) / (xMax - xMin)) * (columns - 1))
      : null;
    if (zeroRow !== null) {
      for (let c = 0; c < columns; c++) grid[zeroRow][c] = '-';
    }
    if (zeroCol !== null) {
      for (let r = 0; r < rows; r++) grid[r][zeroCol] = '|';
    }
    if (zeroRow !== null && zeroCol !== null) grid[zeroRow][zeroCol] = '+';
    for (let c = 0; c < columns; c++) {
      const y = plotValues[c];
      if (y === null || !Number.isFinite(y)) continue;
      const r = Math.round(((plotMax - y) / (plotMax - plotMin)) * (rows - 1));
      if (r < 0 || r >= rows) continue;
      grid[r][c] = '*';
    }
    const asciiPlot = grid.map(row => row.join('').replace(/\s+$/, '')).join('\n');

    return {
      ok: true,
      expression,
      variable,
      range: { x_min: xMin, x_max: xMax },
      points,
      roots: dedupedRoots,
      y_intercept: yIntercept,
      min: minPoint || undefined,
      max: maxPoint || undefined,
      turning_points: turningPoints,
      ascii_plot: asciiPlot
    };
  }
}
