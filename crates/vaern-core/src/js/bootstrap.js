// The globals every run starts with: timers, console, the web APIs
// (TextEncoder, URL, streams, Headers, Request, Response, AbortController),
// fetch, vaern:fs and serve(), each the JavaScript half of a native bridge
// registered before this file runs. Compiled to bytecode at build time and
// evaluated once per runtime from QuickJsRuntime::new, as the module
// vaern:bootstrap, so it runs in strict mode and its declarations are its own.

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

// WHATWG TextEncoder & TextDecoder (UTF-8 only)
function __toBytes(input) {
    if (input === undefined || input === null) return new Uint8Array(0);
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    throw new TypeError("TextDecoder.decode: expected an ArrayBuffer or a view of one");
}

function __latin1(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 8192) {
        out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return out;
}

class TextEncoder {
    get encoding() { return "utf-8"; }
    encode(str = "") {
        return __vaern_utf8_encode(String(str).toWellFormed());
    }
}
globalThis.TextEncoder = TextEncoder;

// WebIDL dictionary conversion: undefined and null mean "all
// defaults", any other non-object is a TypeError.
function __options(where, value) {
    if (value === undefined || value === null) return {};
    if (typeof value === 'object' || typeof value === 'function') return value;
    throw new TypeError(`${where}: options must be an object, got ${typeof value}`);
}

class TextDecoder {
    constructor(label = "utf-8", options) {
        options = __options("TextDecoder", options);
        const name = String(label).trim().toLowerCase();
        if (name !== "utf-8" && name !== "utf8" && name !== "unicode-1-1-utf-8") {
            throw new RangeError(`TextDecoder: unsupported encoding '${label}'; only utf-8 is available`);
        }
        this._fatal = Boolean(options.fatal);
        this._ignoreBOM = Boolean(options.ignoreBOM);
        this._pending = new Uint8Array(0);
        this._started = false;
    }
    get encoding() { return "utf-8"; }
    get fatal() { return this._fatal; }
    get ignoreBOM() { return this._ignoreBOM; }

    decode(input, options) {
        options = __options("TextDecoder.decode", options);
        // Only an omitted input means "no bytes"; null is not a buffer.
        if (input === null) {
            throw new TypeError("TextDecoder.decode: expected an ArrayBuffer or a view of one, got null");
        }
        const incoming = __toBytes(input);
        let bytes = incoming;
        if (this._pending.length) {
            bytes = new Uint8Array(this._pending.length + incoming.length);
            bytes.set(this._pending);
            bytes.set(incoming, this._pending.length);
        }
        let end = bytes.length;
        if (options.stream) {
            // Hold back a sequence the next chunk may complete.
            for (let back = 1; back <= 3 && back <= bytes.length; back++) {
                const b = bytes[bytes.length - back];
                if ((b & 0xc0) === 0x80) continue;
                const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
                if (need > back) end = bytes.length - back;
                break;
            }
        }
        this._pending = options.stream ? bytes.slice(end) : new Uint8Array(0);
        let head = bytes.subarray(0, end);
        if (!this._started && head.length) {
            this._started = true;
            if (!this._ignoreBOM && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) {
                head = head.subarray(3);
            }
        }
        const text = __vaern_utf8_decode(__latin1(head), this._fatal);
        if (!options.stream) this._started = false;
        return text;
    }
}
globalThis.TextDecoder = TextDecoder;

// Reads a body stream to the end as one byte array, so text
// decoding never sees a code point split across chunks.
async function __readAllBytes(stream) {
    const reader = stream.getReader();
    const parts = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const part = typeof value === 'string' ? __vaern_utf8_encode(value.toWellFormed()) : __toBytes(value);
        parts.push(part);
        total += part.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

// WHATWG URL & URLSearchParams, parsed by the `url` crate
class URLSearchParams {
    constructor(init = "") {
        this._list = [];
        this._url = null;
        if (init instanceof URLSearchParams) {
            this._list = init._list.map(([k, v]) => [k, v]);
        } else if (init !== null && typeof init === 'object') {
            if (typeof init[Symbol.iterator] === 'function') {
                for (const pair of init) {
                    const entry = Array.from(pair);
                    if (entry.length !== 2) {
                        throw new TypeError("URLSearchParams: each pair needs exactly a name and a value");
                    }
                    this._list.push([String(entry[0]), String(entry[1])]);
                }
            } else {
                for (const key of Object.keys(init)) this._list.push([key, String(init[key])]);
            }
        } else {
            const str = String(init);
            this._list = __vaern_form_parse(str.startsWith('?') ? str.slice(1) : str);
        }
    }
    _reset(search) {
        this._list = __vaern_form_parse(search.startsWith('?') ? search.slice(1) : search);
    }
    _update() {
        if (this._url) this._url._apply('search', this.toString(), false);
    }
    get size() { return this._list.length; }
    append(name, value) {
        this._list.push([String(name), String(value)]);
        this._update();
    }
    delete(name, value) {
        const n = String(name);
        this._list = this._list.filter(([k, v]) => k !== n || (value !== undefined && v !== String(value)));
        this._update();
    }
    get(name) {
        const hit = this._list.find(([k]) => k === String(name));
        return hit ? hit[1] : null;
    }
    getAll(name) {
        return this._list.filter(([k]) => k === String(name)).map(([, v]) => v);
    }
    has(name, value) {
        const n = String(name);
        return this._list.some(([k, v]) => k === n && (value === undefined || v === String(value)));
    }
    set(name, value) {
        const n = String(name);
        const at = this._list.findIndex(([k]) => k === n);
        if (at === -1) {
            this._list.push([n, String(value)]);
        } else {
            this._list[at] = [n, String(value)];
            this._list = this._list.filter(([k], i) => k !== n || i <= at);
        }
        this._update();
    }
    sort() {
        this._list = this._list
            .map((pair, i) => [pair, i])
            .sort(([a, i], [b, j]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : i - j))
            .map(([pair]) => pair);
        this._update();
    }
    forEach(callback, thisArg) {
        for (const [k, v] of this._list) callback.call(thisArg, v, k, this);
    }
    *entries() { for (const [k, v] of this._list) yield [k, v]; }
    *keys() { for (const [k] of this._list) yield k; }
    *values() { for (const [, v] of this._list) yield v; }
    [Symbol.iterator]() { return this.entries(); }
    toString() { return __vaern_form_serialize(this._list); }
}
globalThis.URLSearchParams = URLSearchParams;

function __parseUrl(input, base) {
    return base === undefined ? __vaern_url_parse(String(input)) : __vaern_url_parse(String(input), String(base));
}

class URL {
    constructor(input, base) {
        const parts = __parseUrl(input, base);
        if (!parts) {
            throw new TypeError(`Invalid URL: ${input}`);
        }
        this._parts = parts;
        this._params = new URLSearchParams(parts.search);
        this._params._url = this;
    }
    static canParse(input, base) {
        return Boolean(__parseUrl(input, base));
    }
    static parse(input, base) {
        try {
            return new URL(input, base);
        } catch (_) {
            return null;
        }
    }
    _apply(part, value, resetParams) {
        const parts = __vaern_url_set(this._parts.href, part, String(value));
        if (!parts) {
            if (part === 'href') throw new TypeError(`Invalid URL: ${value}`);
            return;
        }
        this._parts = parts;
        if (resetParams) this._params._reset(parts.search);
    }
    get href() { return this._parts.href; }
    set href(v) { this._apply('href', v, true); }
    get origin() { return this._parts.origin; }
    get protocol() { return this._parts.protocol; }
    set protocol(v) { this._apply('protocol', v, false); }
    get username() { return this._parts.username; }
    set username(v) { this._apply('username', v, false); }
    get password() { return this._parts.password; }
    set password(v) { this._apply('password', v, false); }
    get host() { return this._parts.host; }
    set host(v) { this._apply('host', v, false); }
    get hostname() { return this._parts.hostname; }
    set hostname(v) { this._apply('hostname', v, false); }
    get port() { return this._parts.port; }
    set port(v) { this._apply('port', v, false); }
    get pathname() { return this._parts.pathname; }
    set pathname(v) { this._apply('pathname', v, false); }
    get search() { return this._parts.search; }
    set search(v) { this._apply('search', v, true); }
    get hash() { return this._parts.hash; }
    set hash(v) { this._apply('hash', v, false); }
    get searchParams() { return this._params; }
    toString() { return this._parts.href; }
    toJSON() { return this._parts.href; }
}
globalThis.URL = URL;

// WHATWG ReadableStream
class ReadableStreamDefaultReader {
    constructor(stream) {
        this._stream = stream;
    }
    async read() {
        return this._stream._readNext();
    }
    async cancel(reason) {
        return this._stream._cancel(reason);
    }
}

class ReadableStreamDefaultController {
    constructor(stream) {
        this._stream = stream;
    }
    enqueue(chunk) {
        this._stream._enqueue(chunk);
    }
    close() {
        this._stream._close();
    }
    error(err) {
        this._stream._error(err);
    }
}

class ReadableStream {
    constructor(underlyingSource = {}) {
        this._queue = [];
        this._waiters = [];
        this._closed = false;
        this._error = null;
        this.locked = false;

        this._controller = new ReadableStreamDefaultController(this);
        if (typeof underlyingSource.start === 'function') {
            try {
                const res = underlyingSource.start(this._controller);
                if (res && typeof res.catch === 'function') {
                    res.catch(err => this._error(err));
                }
            } catch (err) {
                this._error(err);
            }
        }
    }

    _enqueue(chunk) {
        if (this._closed) throw new TypeError("Stream is closed");
        if (this._waiters.length > 0) {
            const waiter = this._waiters.shift();
            waiter.resolve({ done: false, value: chunk });
        } else {
            this._queue.push(chunk);
        }
    }

    _close() {
        if (this._closed) return;
        this._closed = true;
        while (this._waiters.length > 0) {
            const waiter = this._waiters.shift();
            waiter.resolve({ done: true, value: undefined });
        }
    }

    _error(err) {
        this._error = err;
        this._closed = true;
        while (this._waiters.length > 0) {
            const waiter = this._waiters.shift();
            waiter.reject(err);
        }
    }

    _readNext() {
        if (this._queue.length > 0) {
            const val = this._queue.shift();
            return Promise.resolve({ done: false, value: val });
        }
        if (this._closed) {
            if (this._error) return Promise.reject(this._error);
            return Promise.resolve({ done: true, value: undefined });
        }
        return new Promise((resolve, reject) => {
            this._waiters.push({ resolve, reject });
        });
    }

    _cancel(_reason) {
        this._close();
        return Promise.resolve();
    }

    getReader() {
        if (this.locked) {
            throw new TypeError("ReadableStream is locked");
        }
        this.locked = true;
        return new ReadableStreamDefaultReader(this);
    }
}
globalThis.ReadableStream = ReadableStream;

// WHATWG Headers
class Headers {
    constructor(init) {
        this._map = new Map();
        if (init) {
            if (init instanceof Headers) {
                init.forEach((v, k) => this.set(k, v));
            } else if (Array.isArray(init)) {
                for (const item of init) {
                    if (Array.isArray(item) && item.length >= 2) {
                        this.set(item[0], item[1]);
                    }
                }
            } else if (typeof init === 'object') {
                for (const [k, v] of Object.entries(init)) {
                    this.set(k, v);
                }
            }
        }
    }

    get(name) {
        const lower = String(name).toLowerCase();
        return this._map.has(lower) ? this._map.get(lower) : null;
    }

    set(name, value) {
        const lower = String(name).toLowerCase();
        this._map.set(lower, String(value));
    }

    append(name, value) {
        const lower = String(name).toLowerCase();
        const existing = this._map.get(lower);
        if (existing !== undefined) {
            this._map.set(lower, existing + ', ' + String(value));
        } else {
            this._map.set(lower, String(value));
        }
    }

    has(name) {
        return this._map.has(String(name).toLowerCase());
    }

    delete(name) {
        this._map.delete(String(name).toLowerCase());
    }

    forEach(callback, thisArg) {
        for (const [k, v] of this._map.entries()) {
            callback.call(thisArg, v, k, this);
        }
    }

    *entries() {
        for (const [k, v] of this._map.entries()) {
            yield [k, v];
        }
    }

    *keys() {
        for (const k of this._map.keys()) {
            yield k;
        }
    }

    *values() {
        for (const v of this._map.values()) {
            yield v;
        }
    }

    [Symbol.iterator]() {
        return this.entries();
    }
}
globalThis.Headers = Headers;

// WHATWG Request
class Request {
    constructor(input, init = {}) {
        if (input instanceof Request) {
            this.url = input.url;
            this.method = init.method ? String(init.method).toUpperCase() : input.method;
            this.headers = new Headers(init.headers || input.headers);
            this._body = init.body !== undefined ? init.body : input._body;
        } else {
            this.url = String(input);
            this.method = String(init.method || "GET").toUpperCase();
            this.headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers);
            this._body = init.body;
        }
        this.bodyUsed = false;

        if (this._body !== undefined && this._body !== null) {
            if (this._body instanceof ReadableStream || (this._body && typeof this._body.getReader === 'function')) {
                this.body = this._body;
                this._bodyBytes = null;
            } else {
                let u8;
                if (typeof this._body === 'string') {
                    u8 = new TextEncoder().encode(this._body);
                } else if (this._body instanceof Uint8Array) {
                    u8 = this._body;
                } else if (this._body instanceof ArrayBuffer) {
                    u8 = new Uint8Array(this._body);
                } else if (Array.isArray(this._body)) {
                    u8 = new Uint8Array(this._body);
                } else {
                    u8 = new TextEncoder().encode(String(this._body));
                }
                this._bodyBytes = u8;
                this.body = new ReadableStream({
                    start(c) {
                        c.enqueue(u8);
                        c.close();
                    }
                });
            }
        } else {
            this.body = null;
            this._bodyBytes = new Uint8Array(0);
        }
    }

    async text() {
        if (this.bodyUsed) {
            throw new TypeError("Body has already been consumed");
        }
        this.bodyUsed = true;
        if (this._bodyBytes) {
            return new TextDecoder().decode(this._bodyBytes);
        }
        if (this.body) {
            return new TextDecoder().decode(await __readAllBytes(this.body));
        }
        return "";
    }

    async json() {
        const txt = await this.text();
        return JSON.parse(txt);
    }

    async arrayBuffer() {
        if (this.bodyUsed) {
            throw new TypeError("Body has already been consumed");
        }
        this.bodyUsed = true;
        if (this._bodyBytes) {
            return this._bodyBytes.buffer.slice(
                this._bodyBytes.byteOffset,
                this._bodyBytes.byteOffset + this._bodyBytes.byteLength
            );
        }
        if (this.body) {
            const bytes = await __readAllBytes(this.body);
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
        return new ArrayBuffer(0);
    }
}
globalThis.Request = Request;

// WHATWG Response
class Response {
    constructor(bodyBuffer, init = {}) {
        this.status = Number(init.status) || 200;
        this.statusText = String(init.statusText || "OK");
        this.headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers);
        this.url = String(init.url || "");
        this.ok = this.status >= 200 && this.status < 300;
        this.bodyUsed = false;
        this._isStream = false;

        if (bodyBuffer instanceof ReadableStream || (bodyBuffer && typeof bodyBuffer.getReader === 'function')) {
            this.body = bodyBuffer;
            this._isStream = true;
            this._bodyBuffer = null;
            this._bodyBytes = null;
        } else if (typeof bodyBuffer === 'string') {
            const u8 = new TextEncoder().encode(bodyBuffer);
            this._bodyBytes = u8;
            this._bodyBuffer = u8.buffer;
            this.body = new ReadableStream({
                start(c) {
                    c.enqueue(u8);
                    c.close();
                }
            });
        } else if (bodyBuffer instanceof Uint8Array) {
            this._bodyBytes = bodyBuffer;
            this._bodyBuffer = bodyBuffer.buffer;
            this.body = new ReadableStream({
                start(c) {
                    c.enqueue(bodyBuffer);
                    c.close();
                }
            });
        } else if (bodyBuffer instanceof ArrayBuffer) {
            this._bodyBytes = new Uint8Array(bodyBuffer);
            this._bodyBuffer = bodyBuffer;
            this.body = new ReadableStream({
                start(c) {
                    c.enqueue(new Uint8Array(bodyBuffer));
                    c.close();
                }
            });
        } else {
            this._bodyBytes = new Uint8Array(0);
            this._bodyBuffer = new ArrayBuffer(0);
            this.body = null;
        }
    }

    async text() {
        if (this.bodyUsed) {
            throw new TypeError("Body has already been consumed");
        }
        this.bodyUsed = true;
        if (this._isStream && this.body) {
            return new TextDecoder().decode(await __readAllBytes(this.body));
        }
        if (this._bodyBytes) {
            return new TextDecoder().decode(this._bodyBytes);
        }
        return "";
    }

    async json() {
        const txt = await this.text();
        return JSON.parse(txt);
    }

    async arrayBuffer() {
        if (this.bodyUsed) {
            throw new TypeError("Body has already been consumed");
        }
        this.bodyUsed = true;
        if (this._isStream && this.body) {
            const bytes = await __readAllBytes(this.body);
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
        if (this._bodyBuffer instanceof ArrayBuffer) {
            return this._bodyBuffer;
        }
        if (this._bodyBytes) {
            return this._bodyBytes.buffer.slice(
                this._bodyBytes.byteOffset,
                this._bodyBytes.byteOffset + this._bodyBytes.byteLength
            );
        }
        return new ArrayBuffer(0);
    }
}
globalThis.Response = Response;

// AbortSignal & AbortController
let __nextAbortId = 1;
class AbortSignal {
    constructor(id) {
        this._id = id;
        this.aborted = false;
        this.reason = undefined;
        this._listeners = [];
    }

    addEventListener(type, listener) {
        if (type === "abort") {
            if (this.aborted) {
                listener();
            } else {
                this._listeners.push(listener);
            }
        }
    }

    removeEventListener(type, listener) {
        if (type === "abort") {
            this._listeners = this._listeners.filter(l => l !== listener);
        }
    }

    _trigger(reason) {
        if (this.aborted) return;
        this.aborted = true;
        this.reason = reason;
        for (const l of this._listeners) {
            try { l(); } catch (_) {}
        }
    }

    static abort(reason) {
        const sig = new AbortSignal(__nextAbortId++);
        const err = reason || new Error("The operation was aborted");
        err.name = "AbortError";
        sig._trigger(err);
        return sig;
    }

    static timeout(ms) {
        const controller = new AbortController();
        setTimeout(() => {
            const err = new Error("The operation timed out");
            err.name = "TimeoutError";
            controller.abort(err);
        }, ms);
        return controller.signal;
    }
}
globalThis.AbortSignal = AbortSignal;

class AbortController {
    constructor() {
        this.signal = new AbortSignal(__nextAbortId++);
    }

    abort(reason) {
        const err = reason || new Error("The operation was aborted");
        err.name = "AbortError";
        this.signal._trigger(err);
        __vaern_abort_signal(this.signal._id);
    }
}
globalThis.AbortController = AbortController;

// Framing and routing headers the runtime sets itself; the
// list comes from fetch::RUNTIME_MANAGED_HEADERS.
const __runtimeHeaders = new Set(__vaern_runtime_headers);
const __checkHeaders = (where, list) => {
    for (const [key] of list) {
        if (__runtimeHeaders.has(key)) {
            throw new TypeError(`${where}: header '${key}' is set by the runtime and cannot be supplied; remove it`);
        }
    }
};

// WHATWG fetch
const __fetchCallbacks = new Map();
let __nextFetchId = 1;

globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : String(input);
    const method = String(init.method || "GET").toUpperCase();
    if (init.redirect !== undefined && init.redirect !== 'follow') {
        throw new TypeError(`fetch: redirect '${init.redirect}' is not supported; redirects are always followed (up to 20 hops)`);
    }

    const headersList = [];
    if (init.headers) {
        const h = init.headers instanceof Headers ? init.headers : new Headers(init.headers);
        h.forEach((val, key) => {
            headersList.push([key, val]);
        });
    }
    __checkHeaders("fetch", headersList);

    let bodyBytes = null;
    if (init.body !== undefined && init.body !== null) {
        if (typeof init.body === 'string') {
            bodyBytes = init.body;
        } else if (init.body instanceof Uint8Array) {
            bodyBytes = Array.from(init.body);
        } else if (typeof init.body.getReader === 'function') {
            const reader = init.body.getReader();
            const chunks = [];
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value instanceof Uint8Array) {
                    for (let i = 0; i < value.length; i++) chunks.push(value[i]);
                }
            }
            bodyBytes = chunks;
        } else {
            throw new TypeError("Unsupported request body type");
        }
    }

    const timeoutMs = typeof init.timeout === 'number' ? init.timeout : 30000;
    const signal = init.signal;
    if (signal && signal.aborted) {
        const err = signal.reason || new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
    }

    const abortId = signal ? signal._id : 0;

    return new Promise((resolve, reject) => {
        const reqId = __nextFetchId++;
        __fetchCallbacks.set(reqId, { resolve, reject, signal });

        if (signal) {
            signal.addEventListener("abort", () => {
                const cb = __fetchCallbacks.get(reqId);
                if (cb) {
                    __fetchCallbacks.delete(reqId);
                    const err = signal.reason || new Error("The operation was aborted");
                    err.name = "AbortError";
                    cb.reject(err);
                }
            });
        }

        __vaern_fetch_start(reqId, url, method, headersList, bodyBytes, timeoutMs, abortId);
    });
};

globalThis.__vaern_dispatch_fetch = (info) => {
    const cb = __fetchCallbacks.get(info.reqId);
    if (!cb) return;

    if (info.success) {
        // Built before the callback is removed, so a throw
        // here leaves it for __vaern_reject_fetch.
        const headers = new Headers(info.headers);
        const res = new Response(info.body, {
            status: info.status,
            statusText: info.statusText,
            headers,
            url: info.url
        });
        __fetchCallbacks.delete(info.reqId);
        cb.resolve(res);
    } else {
        __fetchCallbacks.delete(info.reqId);
        if (info.message && info.message.includes("aborted by AbortSignal")) {
            const err = (cb.signal && cb.signal.reason) || new Error("The operation was aborted");
            err.name = "AbortError";
            cb.reject(err);
        } else {
            const err = new TypeError(info.message || "Fetch failed");
            err.stage = info.stage;
            err.url = info.url;
            err.action = info.action;
            cb.reject(err);
        }
    }
};

globalThis.__vaern_reject_fetch = (reqId, err) => {
    const cb = __fetchCallbacks.get(reqId);
    if (!cb) return false;
    __fetchCallbacks.delete(reqId);
    cb.reject(err);
    return true;
};

// vaern:fs: whole-file reads and writes
const __fsCallbacks = new Map();
let __nextFsId = 1;

class FsError extends Error {
    constructor(info) {
        super(info.message);
        this.name = "FsError";
        this.stage = info.stage;
        this.code = info.code;
        this.path = info.path;
        this.action = info.action;
    }
}

function __fsPath(fn, path) {
    if (typeof path !== "string") {
        throw new TypeError(`${fn}: path must be a string`);
    }
    if (path.length === 0 || path.includes("\0")) {
        throw new TypeError(`${fn}: path must be non-empty and free of NUL characters`);
    }
}

function __fsEncoding(fn, options) {
    const encoding = typeof options === "string"
        ? options
        : (options !== null && typeof options === "object" ? options.encoding : undefined);
    if (encoding === undefined || encoding === null) return null;
    if (encoding === "utf8" || encoding === "utf-8") return "utf8";
    throw new TypeError(`${fn}: unsupported encoding ${JSON.stringify(String(encoding))}; use "utf8", or omit it for bytes`);
}

function __fsData(fn, data) {
    if (typeof data === "string") return ["text", data.toWellFormed()];
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        return ["bytes", __latin1(__toBytes(data))];
    }
    throw new TypeError(`${fn}: data must be a string, ArrayBuffer or ArrayBuffer view`);
}

function __fsStart(op, path, kind, payload) {
    return new Promise((resolve, reject) => {
        const reqId = __nextFsId++;
        __fsCallbacks.set(reqId, { resolve, reject });
        __vaern_fs_start(reqId, op, path, kind, payload);
    });
}

globalThis.__vaern_dispatch_fs = (info) => {
    const cb = __fsCallbacks.get(info.reqId);
    if (!cb) return;
    // Built before the callback is removed, so a throw here
    // leaves it for __vaern_reject_fs.
    const value = info.success
        ? (info.body instanceof ArrayBuffer ? new Uint8Array(info.body) : info.body)
        : new FsError(info);
    __fsCallbacks.delete(info.reqId);
    if (info.success) cb.resolve(value); else cb.reject(value);
};

globalThis.__vaern_reject_fs = (reqId, err) => {
    const cb = __fsCallbacks.get(reqId);
    if (!cb) return false;
    __fsCallbacks.delete(reqId);
    cb.reject(err);
    return true;
};

globalThis.__vaern_fs = Object.freeze({
    async readFile(path, options) {
        __fsPath("readFile", path);
        const utf8 = __fsEncoding("readFile", options) === "utf8";
        return __fsStart(utf8 ? "read_utf8" : "read", path, "text", "");
    },
    async writeFile(path, data, options) {
        __fsPath("writeFile", path);
        __fsEncoding("writeFile", options);
        const flag = options !== null && typeof options === "object" && options.flag !== undefined
            ? options.flag
            : "w";
        if (flag !== "w" && flag !== "wx") {
            throw new TypeError(`writeFile: unsupported flag ${JSON.stringify(String(flag))}; use "w" or "wx"`);
        }
        const [kind, payload] = __fsData("writeFile", data);
        await __fsStart(flag === "wx" ? "write_new" : "write", path, kind, payload);
    },
    async appendFile(path, data, options) {
        __fsPath("appendFile", path);
        __fsEncoding("appendFile", options);
        const [kind, payload] = __fsData("appendFile", data);
        await __fsStart("append", path, kind, payload);
    },
});

// vaern:http serve implementation
const __serverHandlers = new Map();
const __serverCloseCallbacks = new Map();
let __nextServerId = 1;

globalThis.__vaern_trigger_server_close = (serverId) => {
    const cb = __serverCloseCallbacks.get(serverId);
    if (cb) {
        __serverCloseCallbacks.delete(serverId);
        cb();
    }
};

globalThis.__vaern_serve = (handler, options = {}) => {
    if (typeof handler !== 'function') {
        throw new TypeError("Handler must be a function");
    }
    const serverId = __nextServerId++;
    const hostname = options.hostname !== undefined ? String(options.hostname) : "127.0.0.1";
    const port = options.port !== undefined ? Number(options.port) : 8000;
    const infoRaw = __vaern_server_start(serverId, hostname, port);
    const info = JSON.parse(infoRaw);
    if (!info.ok) {
        throw new Error(info.error);
    }
    __serverHandlers.set(serverId, handler);

    return {
        addr: {
            hostname: info.hostname,
            port: info.port,
        },
        close: async () => {
            __serverHandlers.delete(serverId);
            return new Promise((resolve) => {
                __serverCloseCallbacks.set(serverId, resolve);
                __vaern_server_close(serverId);
            });
        }
    };
};

// Streamed responses waiting for the client to make buffer room,
// keyed by request id; settled by __vaern_dispatch_stream_sent.
const __streamWaits = new Map();
globalThis.__vaern_dispatch_stream_sent = (reqId, message) => {
    const wait = __streamWaits.get(reqId);
    if (!wait) return false;
    __streamWaits.delete(reqId);
    if (message === undefined) wait.resolve();
    else wait.reject(new Error(message));
    return true;
};

globalThis.__vaern_dispatch_server_request = (reqInfo) => {
    const handler = __serverHandlers.get(reqInfo.serverId);
    if (!handler) {
        __vaern_server_respond(reqInfo.reqId, 404, "Not Found", [["Content-Type", "text/plain"]], "Not Found\n");
        return;
    }

    const fullUrl = `http://${reqInfo.hostname}:${reqInfo.port}${reqInfo.uri}`;
    const req = new Request(fullUrl, {
        method: reqInfo.method,
        headers: reqInfo.headers,
        body: reqInfo.body && reqInfo.body.length > 0 ? new Uint8Array(reqInfo.body) : null,
    });

    Promise.resolve()
        .then(() => handler(req))
        .then(async (response) => {
            if (!(response instanceof Response)) {
                response = new Response(String(response || ""));
            }

            const status = response.status;
            const statusText = response.statusText;
            const headersList = [];
            response.headers.forEach((val, key) => {
                headersList.push([key, val]);
            });
            __checkHeaders("serve: handler response", headersList);

            if (response._isStream || (response.body && typeof response.body.getReader === 'function')) {
                __vaern_server_respond_stream_start(reqInfo.reqId, status, statusText, headersList);
                const reader = response.body.getReader();
                // Reads of an already-filled stream settle as
                // microtasks, so a fast client would let the
                // pump hold the thread for the whole body;
                // every 16 chunks it lets timers and other
                // events run.
                let sinceYield = 0;
                try {
                    while (true) {
                        if (++sinceYield > 16) {
                            sinceYield = 0;
                            await __yieldToEventLoop();
                        }
                        const { done, value } = await reader.read();
                        if (done) {
                            __vaern_server_respond_stream_chunk(reqInfo.reqId, "", true);
                            break;
                        }
                        let chunkBytes;
                        if (typeof value === 'string') {
                            chunkBytes = new TextEncoder().encode(value);
                        } else if (value instanceof Uint8Array) {
                            chunkBytes = value;
                        } else {
                            chunkBytes = new TextEncoder().encode(String(value));
                        }
                        if (!__vaern_server_respond_stream_chunk(reqInfo.reqId, __latin1(chunkBytes), false)) {
                            await new Promise((resolve, reject) => {
                                __streamWaits.set(reqInfo.reqId, { resolve, reject });
                            });
                        }
                    }
                } catch (streamErr) {
                    __vaern_print(1, `[ERROR] Stream read error: ${streamErr}`);
                    __vaern_server_respond_stream_chunk(reqInfo.reqId, "", true);
                }
            } else {
                let bodyBytes = [];
                if (response._bodyBytes) {
                    bodyBytes = Array.from(response._bodyBytes);
                } else if (response._bodyBuffer) {
                    bodyBytes = Array.from(new Uint8Array(response._bodyBuffer));
                }
                __vaern_server_respond(reqInfo.reqId, status, statusText, headersList, bodyBytes);
            }
        })
        .catch((err) => {
            __vaern_print(1, `[ERROR] ${reqInfo.method} ${reqInfo.uri}: ${__formatArg(err)}`);
            const bodyBytes = Array.from(new TextEncoder().encode("Internal Server Error\n"));
            __vaern_server_respond(
                reqInfo.reqId,
                500,
                "Internal Server Error",
                [["Content-Type", "text/plain"]],
                bodyBytes
            );
        });
};

// As a classic script this file made its function declarations, and these
// three classes, reachable by name from every later script and module. A
// module does not, so exactly those names are put back on globalThis; the
// rest of the file's state is no longer reachable from user code.
Object.assign(globalThis, {
    __formatError, __jsonReplacer, __formatArg, __toBytes, __latin1, __options,
    __readAllBytes, __parseUrl, __fsPath, __fsEncoding, __fsData, __fsStart,
    ReadableStreamDefaultReader, ReadableStreamDefaultController, FsError,
});
