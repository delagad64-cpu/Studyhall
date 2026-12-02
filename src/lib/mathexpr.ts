export type Fn = (x: number) => number;

const FUNCS: Record<string, (v: number) => number> = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    ln: Math.log,
    log: Math.log10,
    exp: Math.exp,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function clean(src: string): string {
    return src
        .replace(/^\s*[a-zA-Z]\w*\s*(\(\s*x\s*\))?\s*=/, '')
        .replace(/[−–]/g, '-')
        .replace(/[×·]/g, '*')
        .replace(/÷/g, '/')
        .replace(/π/g, 'pi')
        .replace(/²/g, '^2')
        .replace(/³/g, '^3')
        .replace(/\*\*/g, '^')
        .replace(/√\s*\(/g, 'sqrt(')
        .trim();
}

function tokenize(s: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if (/\s/.test(c)) {
            i++;
        } else if (/[0-9.]/.test(c)) {
            let j = i;
            while (j < s.length && /[0-9.]/.test(s[j])) j++;
            const v = parseFloat(s.slice(i, j));
            if (!Number.isFinite(v)) throw new Error('number');
            out.push({ t: 'num', v });
            i = j;
        } else if (/[a-zA-Z]/.test(c)) {
            let j = i;
            while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
            out.push({ t: 'id', v: s.slice(i, j).toLowerCase() });
            i = j;
        } else if ('+-*/^(),|'.includes(c)) {
            out.push({ t: 'op', v: c });
            i++;
        } else {
            throw new Error('character');
        }
    }
    return out;
}

/** Safe maths parser (no eval). Returns a function of x, or null if the text cannot be read. */
export function compileExpr(src: string): Fn | null {
    try {
        const toks = tokenize(clean(src));
        let p = 0;
        const isOp = (v: string) => {
            const t = toks[p];
            return !!t && t.t === 'op' && t.v === v;
        };
        const startsPrimary = () => {
            const t = toks[p];
            return !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '('));
        };

        const primary = (): Fn => {
            const t = toks[p++];
            if (!t) throw new Error('end');
            if (t.t === 'num') {
                const v = t.v;
                return () => v;
            }
            if (t.t === 'id') {
                if (t.v === 'x') return (x) => x;
                if (has(CONSTS, t.v)) {
                    const v = CONSTS[t.v];
                    return () => v;
                }
                if (!has(FUNCS, t.v)) throw new Error('name');
                const f = FUNCS[t.v];
                if (!isOp('(')) {
                    const arg = power();
                    return (x) => f(arg(x));
                }
                p++;
                const a = expr();
                if (!isOp(')')) throw new Error('paren');
                p++;
                return (x) => f(a(x));
            }
            if (t.v === '(') {
                const e = expr();
                if (!isOp(')')) throw new Error('paren');
                p++;
                return e;
            }
            if (t.v === '|') {
                const e = expr();
                if (!isOp('|')) throw new Error('bar');
                p++;
                return (x) => Math.abs(e(x));
            }
            throw new Error('token');
        };
        const power = (): Fn => {
            const b = primary();
            if (isOp('^')) {
                p++;
                const e = unary();
                return (x) => Math.pow(b(x), e(x));
            }
            return b;
        };
        const unary = (): Fn => {
            if (isOp('-')) {
                p++;
                const u = unary();
                return (x) => -u(x);
            }
            if (isOp('+')) {
                p++;
                return unary();
            }
            return power();
        };
        const term = (): Fn => {
            let l = unary();
            for (;;) {
                if (isOp('*') || isOp('/')) {
                    const op = (toks[p++] as { v: string }).v;
                    const r = unary();
                    const a = l;
                    l = op === '*' ? (x) => a(x) * r(x) : (x) => a(x) / r(x);
                } else if (startsPrimary()) {
                    const r = power();
                    const a = l;
                    l = (x) => a(x) * r(x);
                } else break;
            }
            return l;
        };
        const expr = (): Fn => {
            let l = term();
            while (isOp('+') || isOp('-')) {
                const op = (toks[p++] as { v: string }).v;
                const r = term();
                const a = l;
                l = op === '+' ? (x) => a(x) + r(x) : (x) => a(x) - r(x);
            }
            return l;
        };

        const root = expr();
        if (p < toks.length) throw new Error('trailing');
        return root;
    } catch {
        return null;
    }
}
