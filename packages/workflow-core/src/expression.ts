export type ExpressionValue = string | number | boolean | null;
export type ExpressionScope = Readonly<Record<string, ExpressionValue>>;

type TokenType = 'number' | 'string' | 'identifier' | 'operator' | 'eof';
interface Token { type: TokenType; value: string; position: number; }

const binaryPrecedence: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3, '!=': 3, '===': 3, '!==': 3,
  '>': 4, '>=': 4, '<': 4, '<=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6
};
const operators = ['===', '!==', '>=', '<=', '==', '!=', '&&', '||', '+', '-', '*', '/', '%', '>', '<', '!', '(', ')'];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? '';
    if (/\s/.test(char)) { index += 1; continue; }
    const position = index;
    const remainder = source.slice(index);
    const numberMatch = remainder.match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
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
        if (next === '\\') {
          index += 1;
          const escaped = source[index];
          if (escaped === undefined) break;
          const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', '"': '"', "'": "'" };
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

function requireNumber(value: ExpressionValue, operator: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('Operator "' + operator + '" requires numeric operands.');
  }
  return value;
}

function stringify(value: ExpressionValue): string {
  return value === null ? '' : String(value);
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
 * Evaluates a deliberately small expression language. It does not use eval,
 * Function constructors, property access, function calls or browser globals.
 */
export function evaluateExpression(expression: string, scope: ExpressionScope = {}): ExpressionValue {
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
export function interpolateTemplate(template: string, scope: ExpressionScope): string {
  if (template.length > 10_000) throw new Error('Template exceeds the 10,000-character limit.');
  return template.replace(/\{\{([\s\S]*?)\}\}/g, (_match, expression: string) =>
    formatExpressionValue(evaluateExpression(expression.trim(), scope))
  );
}
