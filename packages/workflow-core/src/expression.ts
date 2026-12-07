import type { WorkflowFunctionDefinition, WorkflowVariableType } from './types';

export type ExpressionValue = string | number | boolean | null;
export type ExpressionScope = Readonly<Record<string, ExpressionValue>>;

type TokenType = 'number' | 'string' | 'identifier' | 'operator' | 'eof';
interface Token { type: TokenType; value: string; position: number; }

export const EXPRESSION_FUNCTIONS = [
  { name: 'upper', signature: 'upper(text)', category: 'String', description: 'Convert text to uppercase.' },
  { name: 'lower', signature: 'lower(text)', category: 'String', description: 'Convert text to lowercase.' },
  { name: 'trim', signature: 'trim(text)', category: 'String', description: 'Remove leading and trailing whitespace.' },
  { name: 'len', signature: 'len(text)', category: 'String', description: 'Return the text length.' },
  { name: 'contains', signature: 'contains(text, search)', category: 'String', description: 'Check whether text contains a substring.' },
  { name: 'startsWith', signature: 'startsWith(text, prefix)', category: 'String', description: 'Check a text prefix.' },
  { name: 'endsWith', signature: 'endsWith(text, suffix)', category: 'String', description: 'Check a text suffix.' },
  { name: 'replace', signature: 'replace(text, search, replacement)', category: 'String', description: 'Replace all matching text fragments.' },
  { name: 'substring', signature: 'substring(text, start, length?)', category: 'String', description: 'Extract a text segment using zero-based indexes.' },
  { name: 'concat', signature: 'concat(value, ...values)', category: 'String', description: 'Join values into one string.' },
  { name: 'split', signature: 'split(text, delimiter)', category: 'Array / JSON', description: 'Split text and return a JSON array string.' },
  { name: 'join', signature: 'join(jsonArray, delimiter)', category: 'Array / JSON', description: 'Join a JSON array of primitive values.' },
  { name: 'jsonLength', signature: 'jsonLength(json)', category: 'Array / JSON', description: 'Return the length of a JSON array, object or string.' },
  { name: 'jsonItem', signature: 'jsonItem(jsonArray, index)', category: 'Array / JSON', description: 'Read an item from a JSON array.' },
  { name: 'jsonContains', signature: 'jsonContains(jsonArray, value)', category: 'Array / JSON', description: 'Check for a primitive value in a JSON array.' },
  { name: 'jsonStringify', signature: 'jsonStringify(value)', category: 'Array / JSON', description: 'Return the JSON representation of a value.' },
  { name: 'toString', signature: 'toString(value)', category: 'Conversion', description: 'Convert a value to text.' },
  { name: 'toNumber', signature: 'toNumber(value)', category: 'Conversion', description: 'Convert numeric text to a finite number.' },
  { name: 'toBoolean', signature: 'toBoolean(value)', category: 'Conversion', description: 'Convert true/false text or a number to a Boolean.' },
  { name: 'isEmpty', signature: 'isEmpty(value)', category: 'Conversion', description: 'Check for null or empty text.' },
  { name: 'abs', signature: 'abs(number)', category: 'Number', description: 'Return the absolute value.' },
  { name: 'round', signature: 'round(number, precision?)', category: 'Number', description: 'Round to a chosen decimal precision.' },
  { name: 'floor', signature: 'floor(number)', category: 'Number', description: 'Round down to an integer.' },
  { name: 'ceil', signature: 'ceil(number)', category: 'Number', description: 'Round up to an integer.' },
  { name: 'sqrt', signature: 'sqrt(number)', category: 'Number', description: 'Return the square root.' },
  { name: 'pow', signature: 'pow(base, exponent)', category: 'Number', description: 'Raise a number to a power.' },
  { name: 'min', signature: 'min(number, ...numbers)', category: 'Number', description: 'Return the smallest number.' },
  { name: 'max', signature: 'max(number, ...numbers)', category: 'Number', description: 'Return the largest number.' },
  { name: 'sum', signature: 'sum(number, ...numbers)', category: 'Number', description: 'Add numbers together.' },
  { name: 'clamp', signature: 'clamp(value, minimum, maximum)', category: 'Number', description: 'Keep a number within a range.' },
  { name: 'now', signature: 'now()', category: 'Date', description: 'Return the current time as an ISO date string.' },
  { name: 'isValidDate', signature: 'isValidDate(dateText)', category: 'Date', description: 'Check whether a date string is valid.' },
  { name: 'dateAdd', signature: 'dateAdd(dateText, amount, unit)', category: 'Date', description: 'Add time to a date (ms, seconds, minutes, hours, days, weeks, months or years).' },
  { name: 'dateDiff', signature: 'dateDiff(start, end, unit)', category: 'Date', description: 'Return the difference between dates in a fixed time unit.' },
  { name: 'datePart', signature: 'datePart(dateText, part)', category: 'Date', description: 'Read year, month, day, hour, minute, second or weekday.' },
  { name: 'formatDate', signature: 'formatDate(dateText, pattern)', category: 'Date', description: 'Format a date using YYYY, MM, DD, HH, mm, ss and SSS tokens.' }
] as const;

const binaryPrecedence: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3, '!=': 3, '===': 3, '!==': 3,
  '>': 4, '>=': 4, '<': 4, '<=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6
};
const operators = ['===', '!==', '>=', '<=', '==', '!=', '&&', '||', '+', '-', '*', '/', '%', '>', '<', '!', '(', ')', ','];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? '';
    if (/\\s/.test(char)) { index += 1; continue; }
    const position = index;
    const remainder = source.slice(index);
    const numberMatch = remainder.match(/^(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?/);
    if (numberMatch) {
      tokens.push({ type: 'number', value: numberMatch[0], position });
      index += numberMatch[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const identifierMatch = remainder.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      const value = identifierMatch?.[0] ?? char;
      tokens.push({ type: 'identifier', value, position });
      index += value.length;
      continue;
    }
    if (char === '"' || char === "'") {
      const quote = char;
      index += 1;
      let value = '';
      let closed = false;
      while (index < source.length) {
        const next = source[index] ?? '';
        if (next === quote) { index += 1; closed = true; break; }
        if (next === '\\\\') {
          index += 1;
          const escaped = source[index];
          if (escaped === undefined) break;
          const escapes: Record<string, string> = { n: '\\n', r: '\\r', t: '\\t', '\\\\': '\\\\', '"': '"', "'": "'" };
          value += escapes[escaped] ?? escaped;
          index += 1;
        } else {
          value += next;
          index += 1;
        }
      }
      if (!closed) throw new Error('Unterminated string literal at position ' + position + '.');
      tokens.push({ type: 'string', value, position });
      continue;
    }
    const operator = operators.find((candidate) => source.startsWith(candidate, index));
    if (operator) {
      tokens.push({ type: 'operator', value: operator, position });
      index += operator.length;
      continue;
    }
    throw new Error('Unsupported character "' + char + '" at position ' + position + '.');
  }
  tokens.push({ type: 'eof', value: '', position: source.length });
  return tokens;
}

function requireNumber(value: ExpressionValue, functionName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(functionName + ' requires numeric arguments.');
  }
  return value;
}

function requireString(value: ExpressionValue, functionName: string): string {
  if (typeof value !== 'string') throw new Error(functionName + ' requires text arguments.');
  return value;
}

function assertArity(name: string, args: ExpressionValue[], minimum: number, maximum = minimum): void {
  if (args.length < minimum || args.length > maximum) {
    const expected = minimum === maximum ? String(minimum) : minimum + ' to ' + maximum;
    throw new Error(name + ' expects ' + expected + ' argument(s).');
  }
}

function stringify(value: ExpressionValue): string {
  return value === null ? '' : String(value);
}

function parseJson(value: ExpressionValue, name: string): unknown {
  const source = requireString(value, name);
  if (source.length > 10_000) throw new Error(name + ' JSON input exceeds the 10,000-character limit.');
  try { return JSON.parse(source) as unknown; } catch { throw new Error(name + ' requires valid JSON text.'); }
}

function parsePrimitiveArray(value: ExpressionValue, name: string): ExpressionValue[] {
  const parsed = parseJson(value, name);
  if (!Array.isArray(parsed) || parsed.length > 10_000
    || parsed.some((item) => item !== null && (!['string', 'number', 'boolean'].includes(typeof item)
      || (typeof item === 'number' && !Number.isFinite(item))))) {
    throw new Error(name + ' requires a JSON array containing up to 10,000 primitive values.');
  }
  return parsed as ExpressionValue[];
}

function parseDate(value: ExpressionValue, name: string): Date {
  const source = requireString(value, name);
  const date = new Date(source);
  if (!Number.isFinite(date.getTime())) throw new Error(name + ' requires a valid date string.');
  return date;
}

function checkedString(value: string, name: string): string {
  if (value.length > 10_000) throw new Error(name + ' result exceeds the 10,000-character limit.');
  return value;
}

function evaluateBuiltinFunction(name: string, args: ExpressionValue[]): ExpressionValue {
  switch (name) {
    case 'upper':
      assertArity(name, args, 1);
      return checkedString(requireString(args[0] ?? null, name).toUpperCase(), name);
    case 'lower':
      assertArity(name, args, 1);
      return checkedString(requireString(args[0] ?? null, name).toLowerCase(), name);
    case 'trim':
      assertArity(name, args, 1);
      return requireString(args[0] ?? null, name).trim();
    case 'len':
      assertArity(name, args, 1);
      return requireString(args[0] ?? null, name).length;
    case 'contains':
    case 'startsWith':
    case 'endsWith': {
      assertArity(name, args, 2);
      const source = requireString(args[0] ?? null, name);
      const search = requireString(args[1] ?? null, name);
      if (name === 'contains') return source.includes(search);
      if (name === 'startsWith') return source.startsWith(search);
      return source.endsWith(search);
    }
    case 'replace': {
      assertArity(name, args, 3);
      const source = requireString(args[0] ?? null, name);
      const search = requireString(args[1] ?? null, name);
      const replacement = requireString(args[2] ?? null, name);
      if (!search) throw new Error('replace search text cannot be empty.');
      return checkedString(source.split(search).join(replacement), name);
    }
    case 'substring': {
      assertArity(name, args, 2, 3);
      const source = requireString(args[0] ?? null, name);
      const start = requireNumber(args[1] ?? null, name);
      const length = args[2] === undefined ? undefined : requireNumber(args[2], name);
      if (!Number.isInteger(start) || start < 0 || (length !== undefined && (!Number.isInteger(length) || length < 0))) {
        throw new Error('substring indexes must be non-negative integers.');
      }
      return source.slice(start, length === undefined ? undefined : start + length);
    }
    case 'concat':
      assertArity(name, args, 0, 50);
      return checkedString(args.map(stringify).join(''), name);
    case 'toString':
      assertArity(name, args, 1);
      return stringify(args[0] ?? null);
    case 'toNumber': {
      assertArity(name, args, 1);
      const value = args[0] ?? null;
      const numberValue = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
      if (!Number.isFinite(numberValue)) throw new Error('toNumber requires numeric text or a finite number.');
      return numberValue;
    }
    case 'toBoolean': {
      assertArity(name, args, 1);
      const value = args[0] ?? null;
      if (typeof value === 'boolean') return value;
      if (typeof value === 'number') return value !== 0;
      if (typeof value === 'string') {
        if (value.trim().toLowerCase() === 'true') return true;
        if (value.trim().toLowerCase() === 'false') return false;
      }
      throw new Error('toBoolean accepts true/false text, a Boolean or a number.');
    }
    case 'isEmpty':
      assertArity(name, args, 1);
      return args[0] === null || args[0] === '';
    case 'abs':
      assertArity(name, args, 1);
      return Math.abs(requireNumber(args[0] ?? null, name));
    case 'round': {
      assertArity(name, args, 1, 2);
      const value = requireNumber(args[0] ?? null, name);
      const precision = args[1] === undefined ? 0 : requireNumber(args[1], name);
      if (!Number.isInteger(precision) || precision < -8 || precision > 8) throw new Error('round precision must be an integer from -8 to 8.');
      const factor = 10 ** precision;
      return Math.round(value * factor) / factor;
    }
    case 'floor':
      assertArity(name, args, 1);
      return Math.floor(requireNumber(args[0] ?? null, name));
    case 'ceil':
      assertArity(name, args, 1);
      return Math.ceil(requireNumber(args[0] ?? null, name));
    case 'sqrt': {
      assertArity(name, args, 1);
      const value = requireNumber(args[0] ?? null, name);
      if (value < 0) throw new Error('sqrt requires a non-negative number.');
      return Math.sqrt(value);
    }
    case 'pow': {
      assertArity(name, args, 2);
      return requireNumber(args[0] ?? null, name) ** requireNumber(args[1] ?? null, name);
    }
    case 'min':
    case 'max':
    case 'sum': {
      assertArity(name, args, 1, 50);
      const values = args.map((value) => requireNumber(value, name));
      if (name === 'min') return Math.min(...values);
      if (name === 'max') return Math.max(...values);
      return values.reduce((total, value) => total + value, 0);
    }
    case 'clamp': {
      assertArity(name, args, 3);
      const value = requireNumber(args[0] ?? null, name);
      const minimum = requireNumber(args[1] ?? null, name);
      const maximum = requireNumber(args[2] ?? null, name);
      if (minimum > maximum) throw new Error('clamp minimum cannot exceed maximum.');
      return Math.min(maximum, Math.max(minimum, value));
    }
    case 'split': {
      assertArity(name, args, 2);
      const source = requireString(args[0] ?? null, name);
      const delimiter = requireString(args[1] ?? null, name);
      if (!delimiter) throw new Error('split delimiter cannot be empty.');
      return checkedString(JSON.stringify(source.split(delimiter)), name);
    }
    case 'join': {
      assertArity(name, args, 2);
      const values = parsePrimitiveArray(args[0] ?? null, name);
      const delimiter = requireString(args[1] ?? null, name);
      return checkedString(values.map(stringify).join(delimiter), name);
    }
    case 'jsonLength': {
      assertArity(name, args, 1);
      const value = parseJson(args[0] ?? null, name);
      if (Array.isArray(value)) return value.length;
      if (typeof value === 'string') return value.length;
      if (value && typeof value === 'object') return Object.keys(value).length;
      throw new Error('jsonLength supports JSON arrays, objects and strings.');
    }
    case 'jsonItem': {
      assertArity(name, args, 2);
      const values = parsePrimitiveArray(args[0] ?? null, name);
      const index = requireNumber(args[1] ?? null, name);
      if (!Number.isInteger(index) || index < 0 || index >= values.length) throw new Error('jsonItem index is outside the array bounds.');
      return values[index] ?? null;
    }
    case 'jsonContains': {
      assertArity(name, args, 2);
      const values = parsePrimitiveArray(args[0] ?? null, name);
      return values.includes(args[1] ?? null);
    }
    case 'jsonStringify':
      assertArity(name, args, 1);
      return checkedString(JSON.stringify(args[0] ?? null), name);
    case 'now':
      assertArity(name, args, 0);
      return new Date().toISOString();
    case 'isValidDate': {
      assertArity(name, args, 1);
      const source = requireString(args[0] ?? null, name);
      return Number.isFinite(new Date(source).getTime());
    }
    case 'dateAdd': {
      assertArity(name, args, 3);
      const date = parseDate(args[0] ?? null, name);
      const amount = requireNumber(args[1] ?? null, name);
      const unit = requireString(args[2] ?? null, name).toLowerCase();
      switch (unit) {
        case 'ms':
        case 'milliseconds': date.setTime(date.getTime() + amount); break;
        case 's':
        case 'seconds': date.setTime(date.getTime() + amount * 1_000); break;
        case 'm':
        case 'minutes': date.setTime(date.getTime() + amount * 60_000); break;
        case 'h':
        case 'hours': date.setTime(date.getTime() + amount * 3_600_000); break;
        case 'd':
        case 'days': date.setTime(date.getTime() + amount * 86_400_000); break;
        case 'w':
        case 'weeks': date.setTime(date.getTime() + amount * 604_800_000); break;
        case 'months': {
          if (!Number.isInteger(amount)) throw new Error('dateAdd months requires an integer amount.');
          const day = date.getUTCDate();
          date.setUTCDate(1);
          date.setUTCMonth(date.getUTCMonth() + amount);
          const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
          date.setUTCDate(Math.min(day, lastDay));
          break;
        }
        case 'years': {
          if (!Number.isInteger(amount)) throw new Error('dateAdd years requires an integer amount.');
          const month = date.getUTCMonth();
          const day = date.getUTCDate();
          date.setUTCDate(1);
          date.setUTCFullYear(date.getUTCFullYear() + amount);
          date.setUTCMonth(month);
          const lastDay = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
          date.setUTCDate(Math.min(day, lastDay));
          break;
        }
        default: throw new Error('dateAdd unit must be ms, seconds, minutes, hours, days, weeks, months or years.');
      }
      if (!Number.isFinite(date.getTime())) throw new Error('dateAdd result is outside the supported date range.');
      return date.toISOString();
    }
    case 'dateDiff': {
      assertArity(name, args, 3);
      const start = parseDate(args[0] ?? null, name).getTime();
      const end = parseDate(args[1] ?? null, name).getTime();
      const unit = requireString(args[2] ?? null, name).toLowerCase();
      const divisors: Record<string, number> = {
        ms: 1, milliseconds: 1, s: 1_000, seconds: 1_000, m: 60_000, minutes: 60_000,
        h: 3_600_000, hours: 3_600_000, d: 86_400_000, days: 86_400_000,
        w: 604_800_000, weeks: 604_800_000
      };
      if (!Object.prototype.hasOwnProperty.call(divisors, unit)) throw new Error('dateDiff unit must be milliseconds, seconds, minutes, hours, days or weeks.');
      const divisor = divisors[unit]!;
      return (end - start) / divisor;
    }
    case 'datePart': {
      assertArity(name, args, 2);
      const date = parseDate(args[0] ?? null, name);
      const part = requireString(args[1] ?? null, name).toLowerCase();
      const parts: Record<string, number> = {
        year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
        hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
        weekday: date.getUTCDay()
      };
      if (!Object.prototype.hasOwnProperty.call(parts, part)) throw new Error('datePart must be year, month, day, hour, minute, second or weekday.');
      return parts[part]!;
    }
    case 'formatDate': {
      assertArity(name, args, 2);
      const date = parseDate(args[0] ?? null, name);
      const pattern = requireString(args[1] ?? null, name);
      if (pattern.length > 100) throw new Error('formatDate pattern cannot exceed 100 characters.');
      const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
      const parts: Record<string, string> = {
        YYYY: String(date.getUTCFullYear()), MM: pad(date.getUTCMonth() + 1), DD: pad(date.getUTCDate()),
        HH: pad(date.getUTCHours()), mm: pad(date.getUTCMinutes()), ss: pad(date.getUTCSeconds()),
        SSS: pad(date.getUTCMilliseconds(), 3)
      };
      return pattern.replace(/YYYY|SSS|MM|DD|HH|mm|ss/g, (token) => parts[token] ?? token);
    }
    default:
      throw new Error('Unknown expression function "' + name + '".');
  }
}


function assertFunctionValueType(value: ExpressionValue, type: WorkflowVariableType, label: string): void {
  const valid = type === 'string'
    ? typeof value === 'string'
    : type === 'number'
      ? typeof value === 'number' && Number.isFinite(value)
      : typeof value === 'boolean';
  if (!valid) throw new Error(label + ' must return a ' + type + ' value.');
}

function evaluateWorkflowFunction(
  definition: WorkflowFunctionDefinition,
  args: ExpressionValue[],
  functions: readonly WorkflowFunctionDefinition[],
  callStack: readonly string[]
): ExpressionValue {
  if (callStack.includes(definition.name)) {
    throw new Error('Recursive workflow function calls are not supported: ' + [...callStack, definition.name].join(' → ') + '.');
  }
  if (callStack.length >= 16) throw new Error('Workflow function call depth cannot exceed 16.');
  if (args.length !== definition.parameters.length) {
    throw new Error(definition.name + ' expects ' + definition.parameters.length + ' argument(s), received ' + args.length + '.');
  }

  // Deliberately create a fresh scope for every invocation. Workflow/global
  // variables are not captured; only typed parameters and declared locals exist.
  const localScope = Object.create(null) as Record<string, ExpressionValue>;
  definition.parameters.forEach((parameter, index) => {
    const value = args[index] ?? null;
    assertFunctionValueType(value, parameter.type, definition.name + ' parameter "' + parameter.name + '"');
    localScope[parameter.name] = value;
  });

  const nestedCallStack = [...callStack, definition.name];
  for (const local of definition.localVariables ?? []) {
    const value = evaluateExpression(local.expression, localScope, functions, nestedCallStack);
    assertFunctionValueType(value, local.type, definition.name + ' local variable "' + local.name + '"');
    localScope[local.name] = value;
  }

  const result = evaluateExpression(definition.returnExpression, localScope, functions, nestedCallStack);
  assertFunctionValueType(result, definition.returnType, definition.name + ' return value');
  return result;
}

function applyBinary(operator: string, left: ExpressionValue, right: ExpressionValue): ExpressionValue {
  switch (operator) {
    case '||': return Boolean(left) || Boolean(right);
    case '&&': return Boolean(left) && Boolean(right);
    case '==':
    case '===': return left === right;
    case '!=':
    case '!==': return left !== right;
    case '>':
    case '>=':
    case '<':
    case '<=': {
      if (typeof left === 'number' && typeof right === 'number') {
        if (operator === '>') return left > right;
        if (operator === '>=') return left >= right;
        if (operator === '<') return left < right;
        return left <= right;
      }
      if (typeof left === 'string' && typeof right === 'string') {
        if (operator === '>') return left > right;
        if (operator === '>=') return left >= right;
        if (operator === '<') return left < right;
        return left <= right;
      }
      throw new Error('Comparison operators require two numbers or two strings of the same type.');
    }
    case '+':
      if (typeof left === 'number' && typeof right === 'number') return left + right;
      if (typeof left === 'string' || typeof right === 'string') return stringify(left) + stringify(right);
      throw new Error('The + operator requires two numbers or at least one string.');
    case '-': return requireNumber(left, operator) - requireNumber(right, operator);
    case '*': return requireNumber(left, operator) * requireNumber(right, operator);
    case '/': {
      const divisor = requireNumber(right, operator);
      if (divisor === 0) throw new Error('Division by zero is not allowed.');
      return requireNumber(left, operator) / divisor;
    }
    case '%': {
      const divisor = requireNumber(right, operator);
      if (divisor === 0) throw new Error('Modulo by zero is not allowed.');
      return requireNumber(left, operator) % divisor;
    }
    default: throw new Error('Unsupported operator: ' + operator);
  }
}

/**
 * Evaluates a deliberately small expression language. Function calls are
 * limited to a documented built-in allowlist; no eval, property access,
 * constructors, arbitrary code or browser globals are available.
 */
export function evaluateExpression(
  expression: string,
  scope: ExpressionScope = {},
  functions: readonly WorkflowFunctionDefinition[] = [],
  callStack: readonly string[] = []
): ExpressionValue {
  if (typeof expression !== 'string' || expression.trim().length === 0) {
    throw new Error('Expression cannot be empty.');
  }
  if (expression.length > 2048) throw new Error('Expression exceeds the 2,048-character limit.');
  const tokens = tokenize(expression);
  let index = 0;
  const current = (): Token => tokens[index] ?? tokens[tokens.length - 1]!;
  const consume = (): Token => {
    const token = current();
    index += 1;
    return token;
  };

  const parseExpression = (minimumPrecedence: number): ExpressionValue => {
    let left = parseUnary();
    while (true) {
      const operator = current().value;
      const precedence = binaryPrecedence[operator] ?? 0;
      if (precedence < minimumPrecedence || precedence === 0) break;
      consume();
      const right = parseExpression(precedence + 1);
      left = applyBinary(operator, left, right);
    }
    return left;
  };

  const parseArguments = (): ExpressionValue[] => {
    const args: ExpressionValue[] = [];
    if (current().value === ')') return args;
    while (true) {
      args.push(parseExpression(0));
      if (current().value !== ',') break;
      consume();
      if (current().value === ')') throw new Error('Expected an expression after the comma at position ' + current().position + '.');
    }
    return args;
  };

  const parsePrimary = (): ExpressionValue => {
    const token = consume();
    if (token.type === 'number') {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new Error('Numeric literal is outside the supported range.');
      return value;
    }
    if (token.type === 'string') return token.value;
    if (token.type === 'identifier') {
      if (token.value === 'true') return true;
      if (token.value === 'false') return false;
      if (token.value === 'null') return null;
      if (current().value === '(') {
        consume();
        const args = parseArguments();
        if (current().value !== ')') throw new Error('Expected closing parenthesis after function arguments at position ' + current().position + '.');
        consume();
        const workflowFunction = functions.find((candidate) => candidate.name === token.value);
        return workflowFunction
          ? evaluateWorkflowFunction(workflowFunction, args, functions, callStack)
          : evaluateBuiltinFunction(token.value, args);
      }
      if (!Object.prototype.hasOwnProperty.call(scope, token.value)) {
        throw new Error('Unknown variable "' + token.value + '" in expression.');
      }
      return scope[token.value] ?? null;
    }
    if (token.value === '(') {
      const value = parseExpression(0);
      if (current().value !== ')') throw new Error('Expected closing parenthesis at position ' + current().position + '.');
      consume();
      return value;
    }
    throw new Error('Expected a value at position ' + token.position + '.');
  };

  const parseUnary = (): ExpressionValue => {
    const token = current();
    if (token.value === '!') { consume(); return !Boolean(parseUnary()); }
    if (token.value === '-') { consume(); return -requireNumber(parseUnary(), '-'); }
    if (token.value === '+') { consume(); return requireNumber(parseUnary(), '+'); }
    return parsePrimary();
  };

  const result = parseExpression(0);
  if (current().type !== 'eof') {
    throw new Error('Unexpected token "' + current().value + '" at position ' + current().position + '.');
  }
  if (typeof result === 'number' && !Number.isFinite(result)) throw new Error('Expression result is not a finite number.');
  return result;
}

export function formatExpressionValue(value: ExpressionValue): string {
  return stringify(value);
}

/** Replaces {{ expression }} placeholders in action fields and log messages. */
export function interpolateTemplate(template: string, scope: ExpressionScope, functions: readonly WorkflowFunctionDefinition[] = []): string {
  if (template.length > 10_000) throw new Error('Template exceeds the 10,000-character limit.');
  return template.replace(/\\{\\{([\\s\\S]*?)\\}\\}/g, (_match, expression: string) =>
    formatExpressionValue(evaluateExpression(expression.trim(), scope, functions))
  );
}
