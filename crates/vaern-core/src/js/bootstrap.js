// The globals every run starts with: timers, console and process. The web
// APIs (TextEncoder, URL, streams, Headers, Request, Response,
// AbortController), fetch, vaern:fs and serve() are in web.js. Each is the
// JavaScript half of a native bridge registered before this file runs.
// Compiled to bytecode at build time and evaluated once per runtime from
// QuickJsRuntime::new, as the module vaern:bootstrap, so it runs in strict
// mode and its declarations are its own.

const __timers = new Map();
let __nextTimerId = 1;

globalThis.setTimeout = (cb, delay = 0, ...args) => {
    const id = __nextTimerId++;
    __timers.set(id, { cb, args, interval: false });
    __vaern_timer_register(id, Number(delay) || 0, false);
    return id;
};

globalThis.setInterval = (cb, delay = 0, ...args) => {
    const id = __nextTimerId++;
    __timers.set(id, { cb, args, interval: true });
    __vaern_timer_register(id, Number(delay) || 0, true);
    return id;
};

globalThis.clearTimeout = (id) => {
    __timers.delete(id);
    __vaern_timer_clear(id);
};

globalThis.clearInterval = (id) => {
    __timers.delete(id);
    __vaern_timer_clear(id);
};

globalThis.__vaern_trigger_timer = (id) => {
    const t = __timers.get(id);
    if (!t) return;
    if (!t.interval) {
        __timers.delete(id);
    }
    try {
        t.cb(...t.args);
    } catch (e) {
        __vaern_report_uncaught(e);
    }
};

globalThis.queueMicrotask = (cb) => {
    Promise.resolve().then(cb);
};

// Resolves after one pass of the event loop, through the timer
// captured here so a script that replaces setTimeout does not
// change it.
const __setTimeoutOwn = globalThis.setTimeout;
const __yieldToEventLoop = () => new Promise((resolve) => __setTimeoutOwn(resolve, 0));

// QuickJS keeps only the frames in `stack`, so the name and
// message line is added here, as other runtimes print it.
function __formatError(err, depth) {
    const head = err.message ? `${err.name || 'Error'}: ${err.message}` : String(err.name || 'Error');
    const frames = typeof err.stack === 'string' ? err.stack.replace(/\n+$/, '') : '';
    let out = frames ? (frames.startsWith(head) ? frames : `${head}\n${frames}`) : head;
    if (err.cause !== undefined && depth < 8) {
        const cause = err.cause instanceof Error ? __formatError(err.cause, depth + 1) : __formatArg(err.cause);
        out += `\nCaused by: ${cause}`;
    }
    return out;
}

function __jsonReplacer(_key, value) {
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (typeof value === 'bigint') return `${value}n`;
    return value;
}

function __formatArg(arg) {
    if (typeof arg === 'string') return arg;
    if (typeof arg === 'undefined') return 'undefined';
    if (arg === null) return 'null';
    if (typeof arg === 'symbol') return arg.toString();
    if (typeof arg === 'bigint') return arg.toString() + 'n';
    if (arg instanceof Error) return __formatError(arg, 0);
    if (typeof arg === 'object') {
        try {
            return JSON.stringify(arg, __jsonReplacer);
        } catch (_) {
            return String(arg);
        }
    }
    return String(arg);
}

globalThis.console = {
    log: (...args) => __vaern_print(0, args.map(__formatArg).join(' ')),
    info: (...args) => __vaern_print(0, args.map(__formatArg).join(' ')),
    warn: (...args) => __vaern_print(1, args.map(__formatArg).join(' ')),
    error: (...args) => __vaern_print(1, args.map(__formatArg).join(' ')),
};

globalThis.process = {
    exitCode: 0,
    argv: [],
    env: {},
    exit(code) {
        const c = code === undefined ? process.exitCode : code;
        __vaern_exit((Number(c) || 0) | 0);
    },
};

// web.js yields to the event loop through the timer captured above, so a
// script that replaces setTimeout does not change it; web.js takes it from
// here and deletes the property.
globalThis.__vaern_web_init = { yieldToEventLoop: __yieldToEventLoop };

// As a classic script this file made its function declarations reachable by
// name from every later script and module. A module does not, so exactly
// those names are put back on globalThis; the rest of the file's state is no
// longer reachable from user code.
Object.assign(globalThis, { __formatError, __jsonReplacer, __formatArg });
