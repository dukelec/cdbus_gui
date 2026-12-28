// Run with: node tests/test_regressions.mjs
// Evaluate project modules with simulated DOM and transport; no vendor code is loaded.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
function source(file) {
    return fs.readFileSync(`${root}/${file}`, 'utf8')
        .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
        .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
}
const silent = { log() {}, info() {}, warn() {}, error() {} };
function context(extra = {}) {
    return vm.createContext({ console: silent, L: x => x, Uint8Array, DataView,
        TextEncoder, TextDecoder, setTimeout: () => 1, clearTimeout() {}, ...extra });
}
const constants = { R_ADDR: 0, R_LEN: 1, R_FMT: 2, R_SHOW: 3, R_ID: 4, R_DESC: 5 };
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('disabling a register clears Enter without breaking the remaining group', async () => {
    const elm = {};
    for (const id of ['a', 'b']) {
        elm[`reg.${id}`] = { style: {} };
        elm[`reg_btn_w.${id}`] = { style: {} };
    }
    const csa = { cfg: { reg: { list: [[0,1,'B',0,'a'], [1,1,'B',0,'b']] } },
        reg: { elm, reg_w: [[0,1], [1,1]] } };
    const writes = [];
    const ctx = context({ ...constants, csa, write_reg_val: async i => writes.push(csa.reg.reg_w[i][0]) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    vm.runInContext("update_reg_rw_btn('w')", ctx);
    csa.reg.reg_w = [[1,1]];
    vm.runInContext("update_reg_rw_btn('w')", ctx);
    assert.equal(elm['reg_btn_w.a'].onclick, null);
    assert.equal(elm['reg.a'].onkeydown, null);
    await elm['reg.b'].onkeydown({ keyCode: 13 });
    assert.deepEqual(writes, [1]);
});

test('toggling periodic reads during a pending round keeps one timer', async () => {
    const timers = new Map();
    let seq = 0;
    const pending = [];
    const nodes = { keep_read: { checked: true }, read_period: { value: '200' },
        dev_read_all: { onclick: () => new Promise(r => pending.push(r)) } };
    const ctx = context({ csa: {}, document: { getElementById: id => nodes[id] },
        setTimeout: fn => { timers.set(++seq, fn); return seq; }, clearTimeout: id => timers.delete(id) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const first = vm.runInContext('period_read()', ctx);
    nodes.keep_read.checked = false;
    await vm.runInContext('period_read()', ctx);
    nodes.keep_read.checked = true;
    const second = vm.runInContext('period_read()', ctx);
    pending.forEach(r => r());
    await Promise.all([first, second]);
    assert.equal(pending.length, 1);
    assert.equal(timers.size, 1);
    nodes.keep_read.checked = false;
    await vm.runInContext('period_read()', ctx);
    assert.equal(timers.size, 0);
});

test('write uses the validated snapshot when the input changes during read-before-write', async () => {
    let release;
    let recvCount = 0;
    const sent = [];
    const elem = { value: '5', style: {} };
    const sock = { flush() {}, async sendto(msg) { sent.push([...msg.dat]); },
        recvfrom() { return ++recvCount === 1 ? new Promise(r => release = r) : Promise.resolve([{ dat: new Uint8Array([0]) }]); } };
    const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: [[0,1,'B',0,'x','',[0,10]]] } },
        reg: { reg_w: [[0,1]], reg_rbw: [], elm: { 'reg.x': elem }, xfer_socks: [sock, sock] } };
    const ctx = context({ csa, document: { getElementById: () => ({ checked: false }) } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
    const done = vm.runInContext('write_reg_val(0, false)', ctx);
    await tick();
    elem.value = '250';
    release([{ dat: new Uint8Array([0,0]) }]);
    assert.equal(await done, 0);
    assert.deepEqual(sent[1], [0x20,0,0,5]);
});

test('both plots refresh and respect buffer limits when packets arrive together', async () => {
    const timers = [];
    const messages = [];
    let receiver;
    const counts = [0,0];
    const csa = { cfg: { plot: { plots: [{},{}] } }, plot: {
        fmt: ['B.B','B.B'], dat: [[[],[]],[[],[]]], x_ofs: [0,0], cal_fn: [[],[]], brk: [[],[]], raw: [[],[]],
        parse_dat_len_bk: [[],[]], plot_max_len: [1,1], plot_less_en: [], plot_fft_en: [],
        plots: [0,1].map(i => ({ setData() { counts[i]++; } })),
        dbg_raw_sock: { recvfrom: () => messages.length ? Promise.resolve(messages.shift()) : new Promise(r => receiver = r) }
    } };
    const ctx = context({ ...constants, csa, setTimeout: fn => { timers.push(fn); return timers.length; } });
    vm.runInContext(source('html/plugins/reg_rw.js') + source('html/plugins/plot.js'), ctx);
    vm.runInContext('dbg_raw_service()', ctx);
    for (let t = 1; t <= 3; t++) {
        receiver([{ dat: new Uint8Array([t,7]), src: ['dev',0] }]);
        await tick();
        receiver([{ dat: new Uint8Array([t,8]), src: ['dev',1] }]);
        await tick();
        while (timers.length)
            await timers.shift()();
    }
    assert.deepEqual(counts, [3,3]);
    assert.equal(csa.plot.dat[1][0].length, 1);
});

function writer(regs, values, groups, initial) {
    const sent = [];
    const sock = { flush() {}, async sendto(msg) { sent.push([...msg.dat]); },
        async recvfrom() { return [{ dat: new Uint8Array([0]) }]; } };
    const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: regs } },
        reg: { reg_w: groups, reg_rbw: [new Uint8Array(initial)],
            elm: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, style: {} }])),
            xfer_socks: [sock, sock] } };
    const ctx = context({ csa, document: { getElementById: () => ({ checked: false }) } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
    return { csa, sent, ctx };
}

test('short raw-byte arrays report an input error without sending a request', async () => {
    const { csa, sent, ctx } = writer([[0,2,'[B]',2,'x']], { 'reg.x': 'aa' }, [[0,2]], [0,0]);
    csa.reg.reg_rbw = []; // invalid input must not even start read-before-write
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), -1);
    assert.match(csa.reg.last_err, /expected 2 values, got 1/);
    assert.equal(sent.length, 0);
});

test('valid raw bytes accept repeated whitespace and encode every byte', async () => {
    const { sent, ctx } = writer([[0,2,'[B]',2,'x']], { 'reg.x': ' aa \t bb ' }, [[0,2]], [0,0]);
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), 0);
    assert.deepEqual(sent, [[0x20,0,0,0xaa,0xbb]]);
});

test('snapshot packing preserves gaps, struct padding, numeric arrays and UTF-8 strings', async () => {
    const regs = [[0,8,'{H,B2}',0,'s'], [10,4,'[H]',0,'a'], [14,4,'[c]',0,'text']];
    const values = { 'reg.s.0': '258 3', 'reg.s.1': '1029 6', 'reg.a': '7 8', 'reg.text': '中' };
    const initial = Array(18).fill(0xee);
    const { sent, ctx } = writer(regs, values, [[0,18]], initial);
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), 0);
    assert.deepEqual(sent[0], [0x20,0,0, 2,1,3,0xee, 5,4,6,0xee, 0xee,0xee, 7,0,8,0, 0xe4,0xb8,0xad,0]);
});

test('empty text arrays can still be cleared', async () => {
    const { sent, ctx } = writer([[0,2,'[c]',0,'text']], { 'reg.text': '' }, [[0,2]], [65,66]);
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), 0);
    assert.deepEqual(sent[0], [0x20,0,0,0,0]);
});

test('out-of-range values are rejected before sending', async () => {
    const { csa, sent, ctx } = writer([[0,1,'B',0,'x','',[0,10]]], { 'reg.x': '250' }, [[0,1]], [0]);
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), -1);
    assert.match(csa.reg.last_err, /outside/);
    assert.equal(sent.length, 0);
});

test('stopping during a pending periodic read prevents rescheduling', async () => {
    let release;
    const timers = [];
    const nodes = { keep_read: { checked: true }, read_period: { value: '200' },
        dev_read_all: { onclick: () => new Promise(r => release = r) } };
    const ctx = context({ csa: {}, document: { getElementById: id => nodes[id] }, setTimeout: fn => timers.push(fn) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const pending = vm.runInContext('period_read()', ctx);
    nodes.keep_read.checked = false;
    await vm.runInContext('period_read()', ctx);
    release();
    await pending;
    assert.equal(timers.length, 0);
});

test('an upgrade stops periodic reads after the round in flight and keeps them off', async () => {
    let release;
    let reads = 0;
    const timers = [];
    const csa = { iap: { stop: true } };
    const nodes = { keep_read: { checked: true }, read_period: { value: '200' },
        dev_read_all: { onclick: () => ++reads > 1 ? Promise.resolve() : new Promise(r => release = r) } };
    const ctx = context({ csa, document: { getElementById: id => nodes[id] },
        setTimeout: fn => timers.push(fn), sleep: ms => new Promise(r => setTimeout(r, ms)) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const pending = vm.runInContext('period_read()', ctx);
    csa.iap.stop = false;
    let stopped = false;
    const stop = vm.runInContext('stop_period_read()', ctx).then(() => stopped = true);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(stopped, false);
    release();
    await Promise.all([pending, stop]);
    nodes.keep_read.checked = true;     // ticked again while upgrading
    await vm.runInContext('period_read()', ctx);
    assert.equal(nodes.keep_read.checked, false);
    assert.equal(reads, 1);
    assert.equal(timers.length, 0);
});

test('periodic reads recover after read or saved-period lookup errors', async () => {
    for (const readFails of [true, false]) {
        const timers = [];
        const nodes = { keep_read: { checked: true }, read_period: { value: '' },
            dev_read_all: { async onclick() { if (readFails) throw Error('read failed'); } } };
        const ctx = context({ document: { getElementById: id => nodes[id] },
            csa: { arg: { name: 'test' }, db: { async get() { throw Error('storage failed'); } } },
            setTimeout: (fn, ms) => timers.push({ fn, ms }) });
        vm.runInContext(source('html/plugins/reg.js'), ctx);
        await vm.runInContext('period_read()', ctx);
        assert.equal(timers.length, 1);
        assert.equal(timers[0].ms, 200);
        assert.equal(vm.runInContext('read_running', ctx), false);
    }
});

test('device initialization displays config errors without initializing plugins', async () => {
    let ws;
    const banners = [];
    const csa = { arg: { tgt: '80:00:01', cfg: 'bad.json' }, ws_ns: { connections: {} },
        cmd_sock: { flush() {}, async sendto() {}, async recvfrom() { return ['err: <bad config>']; } } };
    const ctx = context({ csa,
        document: { getElementById: () => ({}) },
        window: { location: { hostname: 'localhost', port: '8910' }, addEventListener() {} },
        WebSocket: class { constructor() { ws = this; } },
        show_banner: (id, message) => banners.push(message),
        init_sys: () => assert.fail('initialization must stop on error') });
    vm.runInContext(source('html/utils/helper.js') + source('html/ctrl.js'), ctx);
    vm.runInContext('init_ws()', ctx);
    await ws.onopen();
    assert.deepEqual(banners, ['<b>err: &lt;bad config&gt;</b>']);
    assert.equal(csa.cfg, undefined);
});

test('Re-Calc displays config errors and retains the current plot config', async () => {
    const errors = [];
    const cfg = { cal: { derived: '1' } };
    const csa = { arg: { cfg: 'bad.json' }, cfg: { plot: { plots: [cfg] } },
        plot: { proxy_sock: { flush() {}, async sendto() {}, async recvfrom() { return ['err: invalid json']; } } } };
    const ctx = context({ csa, show_cfg_error: message => errors.push(message) });
    vm.runInContext(source('html/plugins/plot.js'), ctx);
    await vm.runInContext('plot_cal_update(0)', ctx);
    assert.deepEqual(errors, ['err: invalid json']);
    assert.equal(csa.cfg.plot.plots[0], cfg);
});

test('a reg_overlay on a register missing from the list is reported when the plot config loads', () => {
    const list = [[0x26,16,'{H,H}',1,'dbg_raw[0]',''], [0x78,4,'f',0,'pid_pos_kp',''], [0x2cc,4,'i',0,'cur_pos','']];
    const plot = overlay => ({ reg_overlay: overlay,
        plots: [{ cfg_reg: 'dbg_raw[0]', x_fmt: 'H1', label: ['N', 'pid target', 'i_term', 'cur_pos'] }] });
    const csa = { cfg: { reg: { list } }, plot: { fmt: [], label: [[]], reg_val: [] } };
    const ctx = context({ ...constants, csa });
    vm.runInContext(source('html/plugins/reg_rw.js') + source('html/plugins/plot_reg_w.js'), ctx);
    csa.cfg.plot = plot([['pid_pos_ki',20,4,'i','pid target'], ['pid_pos_ki',24,4,'f','i_term']]);
    assert.equal(vm.runInContext('plot_reg_w_init(0)', ctx), 'data register not found: pid target (reg_overlay: pid_pos_ki)');
    assert.equal(csa.plot.fmt[0], '');
    assert.equal(csa.plot.reg_val[0], null);
    csa.cfg.plot = plot([['pid_pos_kp',24,4,'i','pid target'], ['pid_pos_kp',28,4,'f','i_term']]);
    csa.plot.label = [[]];
    assert.equal(vm.runInContext('plot_reg_w_init(0)', ctx), null);
    assert.equal(csa.plot.fmt[0], 'H1.ifi');
    assert.deepEqual(Array.from(csa.plot.reg_val[0], r => r[0]), [0x90, 0x2cc]);
});

test('a plot whose channels did not resolve still gets an empty chart', () => {
    const csa = { cfg: { plot: { plots: [{ label: ['N', 'pid target'] }] } },
        plot: { fmt: [''], label: [[]], cal_fn: [], dat: [] } };
    const ctx = context({ ...constants, csa });
    vm.runInContext(source('html/plugins/reg_rw.js') + source('html/plugins/plot.js'), ctx);
    assert.equal(vm.runInContext('plot_init_series(0)', ctx).length, 1);
    assert.equal(csa.plot.dat[0].length, 1);
});

test('the legend names NaN and ±Infinity behind a gap, and formula NaN is kept for it', () => {
    const csa = { plot: { raw: [[[0,1,2,3,4], [1.5, NaN, Infinity, -Infinity, null]]], cal_fn: [[
        _d => NaN, _d => _d[9].at(-1), _d => 2 ]], cal_error_reported: [false] } };
    const ctx = context({ ...constants, csa });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js') + source('html/plugins/plot.js'), ctx);
    const legend = i => vm.runInContext(`plot_legend_val(0, ${i == 0 ? 1.5 : 'null'}, 1, ${i})`, ctx);
    assert.deepEqual([0, 1, 2, 3, 4].map(legend), ['1.500', 'NaN', 'Infinity', '-Infinity', null]);
    assert.equal(vm.runInContext('plot_legend_val(0, null, 1, null)', ctx), null); // cursor off the plot
    csa.plot.dat = [[[0], [], [], [], [], []]];
    csa.plot.dat[0][9] = [];
    vm.runInContext('append_cal_val(0, 1)', ctx);
    assert.ok(Number.isNaN(csa.plot.dat[0][1][0]));
    assert.equal(csa.plot.dat[0][2][0], null);   // undefined from an empty series
    assert.equal(csa.plot.dat[0][3][0], 2);
});

test('button groups sent through the api are checked, and come back in address order', () => {
    const csa = { cfg: { reg: { list: [[0,1,'B',0,'a'], [1,2,'H',0,'b'], [4,4,'{BBBB}',0,'c'], [8,1,'B',0,'d']] } } };
    const ctx = context({ ...constants, csa });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const parse = list => JSON.parse(vm.runInContext(`JSON.stringify(groups_parse(${JSON.stringify(list)}, 'w'))`, ctx));
    assert.deepEqual(parse([['d'], ['a', 'b']]), [[0, 3], [8, 1]]);
    assert.deepEqual(parse([['b', 'd']]), [[1, 8]]);    // over the gap at 3, as the page allows
    assert.deepEqual(parse([]), []);
    assert.throws(() => parse([['b', 'a']]), /a comes before b/);
    assert.throws(() => parse([['a', 'b'], ['b']]), /overlap/);
    assert.throws(() => parse([['x']]), /unknown reg: x$/);
    assert.throws(() => parse([['c.1']]), /whole register: c/);
    for (const bad of [[['a', 'b', 'd']], [[]], ['a'], [[1]], 'a'])
        assert.throws(() => parse(bad), /group/);
});

test('a value that is no number of its type is refused before anything goes out', async () => {
    for (const [value, why] of [['abc', /not an integer/], ['300', /does not fit in 8 bits/], ['1.5', /not an integer/]]) {
        const { csa, sent, ctx } = writer([[0,1,'B',0,'x']], { 'reg.x': value }, [[0,1]], [0]);
        assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), -1);
        assert.match(csa.reg.last_err, why);
        assert.equal(sent.length, 0);
    }
    const { sent, ctx } = writer([[0,1,'B',0,'x']], { 'reg.x': '0xff' }, [[0,1]], [0]);
    assert.equal(await vm.runInContext('write_reg_val(0, false)', ctx), 0);
    assert.deepEqual(sent[0], [0x20,0,0,0xff]);
});

test('a refused default read gives the defaults of the group up and keeps Read All going', async () => {
    const sent = [];
    const sock = { flush() {}, async sendto(msg) { sent.push([...msg.dat]); },
        async recvfrom() { return [{ dat: new Uint8Array(sent.at(-1)[0] == 0x01 ? [1] : [0, 42]) }]; } };
    const elem = { value: '', style: {} };
    const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: [[0,1,'B',0,'x']] } },
        reg: { reg_r: [[0,1]], reg_w: [], reg_rbw: [], reg_dft_r: [], xfer_socks: [sock, sock],
               elm: { 'reg.x': elem, 'reg_dft.x': { setAttribute() {} } } } };
    const ctx = context({ csa, document: { getElementById: () => ({ checked: false }) } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);
    assert.equal(elem.value, '42');
    assert.deepEqual(sent.map(d => d[0]), [0x00, 0x01]);
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);
    assert.deepEqual(sent.map(d => d[0]), [0x00, 0x01, 0x00]); // the defaults are not asked for again
});

test('a value box is marked while it differs from the default the device gave, in the list and in the bar', () => {
    const box = () => {
        const cls = new Set();
        return { value: '', style: {}, setAttribute() {}, getAttribute: () => '',
                 classList: { toggle: (c, on) => on ? cls.add(c) : cls.delete(c) },
                 get className() { return [...cls].join(' '); },
                 set className(v) { cls.clear(); v.split(' ').filter(Boolean).forEach(c => cls.add(c)); } };
    };
    const list = [[0,2,'H',0,'a'], [2,4,'f',0,'f'], [6,4,'[c]',0,'t'], [10,2,'{B}',1,'s']];
    const ids = ['a', 'f', 't', 's.0', 's.1'];
    const elm = {}, bar = {};
    for (const id of ids)
        [elm[`reg.${id}`], elm[`reg_dft.${id}`], bar[`pin_reg.${id}`], bar[`pin_reg_dft.${id}`]] = [box(), box(), box(), box()];
    for (const r of list)
        for (const b of ['r', 'w', 'pin'])
            elm[`reg_btn_${b}.${r[4]}`] = bar[`pin_reg_btn_${b}.${r[4]}`] = box();
    const csa = { cfg: { reg: { list } }, reg: { elm: {}, pin: { ids: [], elm: bar } } };
    const cols = { insertAdjacentHTML() {} };
    const ctx = context({ csa, LANG: 'en', PIN_SVG: '', document: { getElementById: id =>
            id.startsWith('reg_list') ? cols : id == 'keep_read' ? { checked: false } : elm[id] ?? null } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js') + source('html/plugins/reg.js'), ctx);
    vm.runInContext('init_reg_list(); for (let i = 0; i < 4; i++) bind_pin_row(i, false, false)', ctx);
    const marked = (cls='reg_not_dft') => {
        const on = ids.filter(id => elm[`reg.${id}`].className.split(' ').includes(cls));
        assert.deepEqual(ids.filter(id => bar[`pin_reg.${id}`].className.split(' ').includes(cls)), on);
        return on.join(' ');
    };
    const fill = (dat, dft) => {
        ctx.dat = new Uint8Array(dat);
        vm.runInContext(`csa.cfg.reg.list.forEach(r => reg_fill_one(r, dat, r[0], ${dft}))`, ctx);
    };
    const type = (e, v) => { e.value = v; e.oninput(); return marked(); };
    fill([17,0, 0,0,0x80,0x3e, 0x61,0,0,0, 1,2], false);
    assert.equal(marked(), '');             // no default known yet
    assert.equal(marked('reg_no_dft'), ids.join(' '));
    vm.runInContext(`reg_set_dft(csa.cfg.reg.list[1], 'f', '0.250')`, ctx);
    assert.equal(marked('reg_no_dft'), 'a t s.0 s.1');
    fill([16,0, 0,0,0x80,0x3e, 0x61,0,9,9, 1,3], true);
    assert.equal(marked('reg_no_dft'), '');
    assert.equal(marked(), 'a s.1');        // what follows the \0 of a text does not count
    assert.equal(type(elm['reg.a'], '0x10'), 's.1');
    assert.equal(type(bar['pin_reg.f'], '0.26'), 'f s.1');
    assert.equal(type(bar['pin_reg.f'], '.25'), 's.1');
    assert.equal(type(elm['reg.a'], ''), 'a s.1');
    assert.equal(type(elm['reg.a'], 'x'), 'a s.1');
    assert.equal(type(elm['reg.a'], '16 5'), 'a s.1');
    fill([16,0, 0,0,0x80,0x3e, 0,0,0,0, 1,3], false);
    assert.equal(marked(), 't');            // an empty text the device has is a value as well
});

test('the defaults of the config fill the tooltips, a device is not asked for them then, though it would answer', async () => {
    const list = [[0,1,'B',1,'a'], [2,4,'f',0,'f'], [6,3,'[B]',2,'m'], [10,4,'[c]',0,'t'], [14,6,'{H,B}',1,'s'],
                  [20,1,'B',0,'big'], [21,1,'B',0,'none'], [22,2,'{B}',0,'short']];
    const run = async dft => {
        const elm = {}, errs = [], sent = [];
        for (const id of ['a', 'f', 'm', 't', 's.0', 's.1', 'big', 'none', 'short.0', 'short.1']) {
            elm[`reg.${id}`] = { value: '', style: {} };
            elm[`reg_dft.${id}`] = { setAttribute(k, v) { this.tip = v.split('\n')[0]; } };
        }
        const sock = { flush() {}, async sendto(msg) { sent.push(msg.dat[0]); },
            async recvfrom() { return [{ dat: new Uint8Array(1 + 24) }]; } };
        const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list, dft, sets: { other: { list: [[30,1,'B',0,'sx']] }, none: null } } },
            reg: { elm, reg_r: [[0,24]], reg_w: [], reg_rbw: [], reg_dft_r: [], xfer_socks: [sock, sock] } };
        const ctx = context({ csa, show_cfg_error: e => errs.push(e), document: { getElementById: () => ({ checked: false }) } });
        vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js') + source('html/plugins/reg.js'), ctx);
        vm.runInContext('load_cfg_dft()', ctx);
        const before = vm.runInContext(`reg_not_dft(csa.cfg.reg.list[0], 'a')`, ctx);
        assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);
        assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);
        const after = vm.runInContext(`reg_not_dft(csa.cfg.reg.list[0], 'a')`, ctx);
        const tips = Object.fromEntries(Object.entries(elm).filter(([k, e]) => e.tip).map(([k, e]) => [k.slice(8), e.tip.slice(9)]));
        return { tips, errs, sent, before, after };
    };
    let r = await run({ a: 0xfe, f: 0.1, m: [0x80, 0, 0xfe], t: 'hi', s: [[0x100, 4], '0x0222 2'], big: 300, short: [1] });
    assert.deepEqual(r.tips, { a: '0xfe', f: '0.100', m: '80 00 fe', t: 'hi', 's.0': '0x0100 0x04', 's.1': '0x0222 0x02' });
    assert.deepEqual(r.errs.map(e => e.split(':')[0]), ['reg.dft.big', 'reg.dft.short']);
    assert.deepEqual(r.sent, [0x00, 0x00]);
    assert.deepEqual([r.before, r.after], [false, true]);   // a box not read yet is not marked
    r = await run({ m: '80 00 fe' });
    assert.deepEqual(r.tips, { m: '80 00 fe' });
    r = await run({});
    assert.deepEqual([r.tips, r.sent], [{}, [0x00, 0x00]]);
    r = await run(undefined);
    assert.deepEqual(r.sent, [0x00, 0x01, 0x00]);           // no dft in the config: asked once
    assert.equal(r.tips.a, '0x00');
    r = await run({ a: 1, mac_typo: 5, sx: 2 });            // sx is a register of a set not in use
    assert.deepEqual(r.errs, ['reg.dft names registers the list does not have: mac_typo']);
    assert.equal(r.tips.a, '0x01');
    for (const bad of [[1, 2], 5, false]) {                 // not an object: reported, and still not asked
        r = await run(bad);
        assert.deepEqual([r.errs.length, r.sent], [1, [0x00, 0x00]]);
    }
});

test('a default read without an answer is repeated with the next read, three in a row end the asking', async () => {
    const run = async lost => {     // lost: which of the default reads get no answer
        const sent = [], tips = {}, errs = [];
        let n = 0;
        const sock = { flush() {}, async sendto(msg) { sent.push(msg.dat[0]); },
            async recvfrom() { return sent.at(-1) == 0x01 && lost(n++) ? null : [{ dat: new Uint8Array([0, 42]) }]; } };
        const elm = {};
        for (const id of ['x', 'y']) {
            elm[`reg.${id}`] = { value: '', style: {} };
            elm[`reg_dft.${id}`] = { setAttribute(k, v) { tips[id] = v.split('\n')[0]; } };
        }
        const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: [[0,1,'B',0,'x'], [1,1,'B',0,'y']] } },
            reg: { reg_r: [[0,1], [1,1]], reg_w: [], reg_rbw: [], reg_dft_r: [], xfer_socks: [sock, sock], elm } };
        const ctx = context({ csa, show_cfg_error: e => errs.push(e), document: { getElementById: () => ({ checked: false }) } });
        vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
        const rounds = [];
        for (let i = 0; i < 4; i++) {   // Read All, four times
            sent.length = 0;
            assert.deepEqual([await vm.runInContext('read_reg_val(0)', ctx), await vm.runInContext('read_reg_val(1)', ctx)], [0, 0]);
            rounds.push(sent.join(' '));
        }
        return { rounds, tips, errs, x: elm['reg.x'].value };
    };
    let r = await run(n => n == 0);     // one frame lost: asked again, the other group is not held up
    assert.deepEqual(r.rounds, ['0 1 0 1', '0 1 0', '0 0', '0 0']);
    assert.deepEqual([r.tips, r.errs], [{ y: 'Default: 42', x: 'Default: 42' }, []]);
    r = await run(n => n != 1 && n < 4);    // three lost, but not in a row: an answer starts the count over
    assert.deepEqual(r.rounds, ['0 1 0 1', '0 1 0', '0 1 0', '0 1 0']);
    assert.deepEqual([r.tips, r.errs], [{ y: 'Default: 42', x: 'Default: 42' }, []]);
    r = await run(() => true);          // a device that never answers: three timeouts, not one per group and round
    assert.deepEqual(r.rounds, ['0 1 0 1', '0 1 0', '0 0', '0 0']);
    assert.deepEqual([r.tips, r.x], [{}, '42']);
    assert.equal(r.errs.length, 1);     // and the banner says the config should name it
    assert.match(r.errs[0], /"dft": \{\}/);
});

test('a read that spans a write group renews its read-before-write bytes, a short answer is refused', async () => {
    let reply = [0, 1, 2, 3, 4];
    const sock = { flush() {}, async sendto() {}, async recvfrom() { return [{ dat: new Uint8Array(reply) }]; } };
    const elm = { 'reg.a': { value: '', style: {} }, 'reg.b': { value: '', style: {} },
                  'reg_dft.a': { setAttribute() {} }, 'reg_dft.b': { setAttribute() {} } };
    const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: [[0,1,'B',0,'a'], [2,1,'B',0,'b']] } },
        reg: { reg_r: [[0,4]], reg_w: [[0,2], [2,2]], reg_rbw: [new Uint8Array([9,9])], reg_dft_r: [true],
               xfer_socks: [sock, sock], elm } };
    const ctx = context({ csa, document: { getElementById: () => ({ checked: false }) } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);
    assert.deepEqual(Array.from(csa.reg.reg_rbw[0]), [1, 2]);
    assert.deepEqual(Array.from(csa.reg.reg_rbw[1]), [3, 4]);
    assert.equal(elm['reg.b'].value, '3');
    reply = [0, 1]; // two bytes short of the group
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), -1);
    assert.equal(elm['reg.a'].style.background, '#F5B7B180');
});

test('importing a file with fewer series gives each missing one an array of its own', async () => {
    const csa = { arg: {}, db: { get: async () => null }, cfg: { plot: {} }, plot: { fmt: ['B.B'], brk: [[]], raw: [[]], plots: [{ setData() {} }], dat: [[[], [], [], []]],
        plot_fft_en: [false], cursors: [{ load() {} }] } };
    const ctx = context({ ...constants, csa });
    vm.runInContext(source('html/plugins/reg_rw.js') + source('html/plugins/plot.js'), ctx);
    await vm.runInContext('plot_import_dat([[[1, 2], [3, 4]]])', ctx);
    csa.plot.dat[0][2].push(9);
    assert.equal(JSON.stringify(csa.plot.dat[0]), '[[1,2],[3,4],[9],[]]'); // (vm arrays are of another realm)
});

test('a timed out register transfer moves to the other port, a late answer lands on the idle one', async () => {
    const sent = [];
    const port = (name, reply) => ({ port: name, q: [], flush() { this.q = []; },
        async sendto(msg) { sent.push(name); if (reply) this.q.push([{ dat: new Uint8Array(reply) }]); },
        async recvfrom() { return this.q.shift() ?? null; } });
    const A = port('A', null), B = port('B', [0, 42]);
    const elem = { value: '', style: {} };
    const csa = { arg: { tgt: '80:00:01' }, cfg: { reg: { list: [[0,1,'B',0,'x']] } },
        reg: { reg_r: [[0,1]], reg_w: [], reg_rbw: [], reg_dft_r: [true], xfer_socks: [A, B],
               elm: { 'reg.x': elem, 'reg_dft.x': { setAttribute() {} } } } };
    const ctx = context({ csa, document: { getElementById: () => ({ checked: false }) } });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/reg_rw.js'), ctx);
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), -1);   // no answer on A
    A.q.push([{ dat: new Uint8Array([0, 7]) }]);                         // the late one, on A
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);    // asked on B, B answers
    assert.equal(elem.value, '42');
    assert.equal(A.q.length, 1);                                        // and nobody took the late one
    assert.equal(await vm.runInContext('read_reg_val(0)', ctx), 0);    // B stays in use, no timeout
    assert.deepEqual(sent, ['A', 'B', 'B']);
});

test('the edit bar transforms the groups as data and the list is drawn from them', () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b'], [2,2,'H',0,'c'], [8,1,'B',0,'d']];
    const elm = {};
    for (const reg of list) {
        for (const k of ['reg', 'reg_btn_r', 'reg_btn_w'])
            elm[`${k}.${reg[4]}`] = { style: {} };
        elm[`reg_row.${reg[4]}`] = { style: {}, classList: { toggle() {} } };
    }
    const show_hidden = { checked: false };
    const document = { getElementById: id => id == 'show_hidden' ? show_hidden : { appendChild() {} } };
    const csa = { cfg: { reg: { list } },
        reg: { elm, reg_r: [[0,2]], reg_w: [], vis: new Set(['a', 'b', 'c', 'd']), editing: true,
               sel: { r: new Set(), w: new Set() } } };
    const ctx = context({ ...constants, csa, document });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const groups = () => JSON.stringify(csa.reg.reg_r);
    vm.runInContext("update_reg_rw_btn('r')", ctx);
    elm['reg_btn_r.c'].onclick(); elm['reg_btn_r.d'].onclick();          // a click picks, while editing
    assert.equal(elm['reg_btn_r.c'].style.color, 'yellow');
    vm.runInContext("edit_apply(['enable', 'group'])", ctx);              // Enable & Group
    assert.equal(groups(), '[[0,2],[2,7]]');
    assert.equal(csa.reg.sel.r.size, 0);
    assert.equal(elm['reg_btn_r.c'].style.color, '');
    assert.notEqual(elm['reg_btn_r.d'].style.background, '');
    elm['reg_btn_r.b'].onclick();
    vm.runInContext("edit_apply(['disable'])", ctx);                      // Disable b: a is on its own now
    assert.equal(groups(), '[[0,1],[2,7]]');
    assert.equal(elm['reg_btn_r.b'].style.background, '');
    elm['reg_btn_r.c'].onclick(); elm['reg_btn_r.d'].onclick();
    vm.runInContext("edit_apply(['ungroup'])", ctx);
    assert.equal(groups(), '[[0,1],[2,2],[8,1]]');
    vm.runInContext("edit_select(true)", ctx);
    assert.equal(csa.reg.sel.w.size, 4);
    vm.runInContext("edit_apply(['enable', 'group'])", ctx);              // one group over the whole list, both sides
    assert.equal(JSON.stringify(csa.reg.reg_w), '[[0,9]]');
    assert.equal(groups(), '[[0,9]]');
    elm['reg_btn_r.b'].onclick();
    vm.runInContext("edit_apply(['disable'])", ctx);                      // taking b out splits the group
    assert.equal(groups(), '[[0,1],[2,7]]');
    elm['reg_btn_w.c'].onclick();
    vm.runInContext("edit_apply(['hide'])", ctx);                         // Hide takes c out of both sides
    assert.equal(groups(), '[[0,1],[8,1]]');
    assert.equal(JSON.stringify(csa.reg.reg_w), '[[0,2],[8,1]]');
    assert.equal(csa.reg.vis.has('c'), false);
    assert.equal(csa.reg.vis.has('b'), true);                             // b is only disabled, still shown
    vm.runInContext("edit_select(true)", ctx);                            // Select All leaves hidden c out
    assert.equal(csa.reg.sel.r.size, 3);
    show_hidden.checked = true;
    vm.runInContext("edit_select(true)", ctx);                            // unless Show Hidden lists it
    assert.equal(csa.reg.sel.r.size, 4);
    vm.runInContext("edit_select(false)", ctx);
    elm['reg_btn_r.c'].onclick();
    vm.runInContext("edit_apply(['show'])", ctx);                         // Show brings it back, groups as they are
    assert.equal(csa.reg.vis.has('c'), true);
    assert.equal(groups(), '[[0,1],[8,1]]');
    csa.reg.editing = false;                                              // back to reading and writing
    vm.runInContext("update_reg_rw_btn('r')", ctx);
    assert.equal(typeof elm['reg_btn_r.a'].onclick, 'function');
    assert.equal(elm['reg_btn_r.b'].onclick, null);
});

test('a show list split or in another order is no local edit, a run is saved as one range, and a null set does not break the checks', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b'], [2,1,'B',0,'c']];
    const store = {};
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { less: { show: [['c'], ['a']], r: [['a']] }, x: null } } },
        reg: { reg_r: [[0,1]], reg_w: [] },
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const errs = [];
    const ctx = context({ ...constants, csa, show_cfg_error: e => errs.push(e) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    vm.runInContext('check_sets()', ctx);
    assert.equal(errs.length, 0);
    assert.equal(vm.runInContext("JSON.stringify([...vis_from_list('less', [['b', 'c']])])", ctx), '["b","c"]');
    const save = "(async () => { for (let [k, v] of mode_vals('less')) await save_reg_db('less', k, v); })()";
    csa.reg.vis = vm.runInContext("vis_from_list('less', cfg_val('less', 'show'))", ctx);
    await vm.runInContext(save, ctx);
    assert.equal(JSON.stringify(store['n/reg.sets']), '{}');
    csa.reg.vis.add('b');                                                 // a real change is kept
    await vm.runInContext(save, ctx);
    assert.equal(JSON.stringify(store['n/reg.sets']), '{"less":{"show":[["a","c"]]}}');
});

test('the checks name unknown registers in groups too, and saving a set drops a list of the other kind', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b']];
    const store = { 'n/reg.sets': { less: { hide: [['a']] } } };  // from when the file used hide for less
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { default: { r: [['a', 'nope']], w: [['b']] }, less: { show: [['a']], w: [['typo']] } } } },
        reg: { reg_r: [], reg_w: [] },
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const errs = [];
    const ctx = context({ ...constants, csa, show_cfg_error: e => errs.push(e) });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    vm.runInContext('check_sets()', ctx);
    assert.deepEqual(errs, ['reg.sets.default.r names registers the list does not have: nope',
                            'reg.sets.less.w names registers the list does not have: typo']);
    await vm.runInContext("save_reg_db('less', 'r', [['a']])", ctx);
    assert.equal(JSON.stringify(store['n/reg.sets']), '{"less":{"r":[["a"]]}}');
});

test('the first set is the default whatever its name, a file without sets gets one', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b']];
    const sel = {};
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { main: { show: [] }, empty: { show: [] }, less: { r: [['a']] } } } },
        reg: { mode: 'reg' },   // remembered from before the rename, the file has no such set now
        db: { get: async () => undefined } };
    const ctx = context({ ...constants, csa, escape_html: x => x, document: { getElementById: () => sel } });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    await vm.runInContext('update_mode_select()', ctx);
    assert.equal(sel.value, 'main');
    assert.equal(sel.innerHTML, '<option value="main">main</option><option value="less">less</option>');
    delete csa.cfg.reg.sets;
    assert.equal(JSON.stringify(vm.runInContext('mode_names()', ctx)), '["default"]');
});

test('a set brings registers of its own: merged in by address while in use, a switch to or from it reloads', async () => {
    const list = [[0,1,'B',0,'a'], [4,1,'B',0,'b']];
    const store = { 'n/reg.set': 'z' };
    const sel = {};
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { default: { r: [['a', 'b']] },
                                    z: { list: [[2,2,'H',0,'z1']], r: [['a'], ['z1']] },
                                    r: { list: [[2,1,'B',0,'r1'], [3,1,'B',0,'r2']], show: [['r1', 'r2']] } } } },
        reg: {},
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const errs = [];
    const ctx = context({ ...constants, csa, escape_html: x => x, val2hex: x => x.toString(16), reg_range_err: () => null,
                          show_cfg_error: e => errs.push(e), document: { getElementById: () => sel } });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    await vm.runInContext('use_set_regs()', ctx);
    assert.equal(JSON.stringify(csa.cfg.reg.list.map(r => r[4])), '["a","z1","b"]');
    assert.equal(vm.runInContext('check_reg_list()', ctx), true);
    vm.runInContext('check_sets()', ctx);
    assert.deepEqual(errs, []);                                     // r1 / r2 belong to set r
    await vm.runInContext('update_mode_select()', ctx);
    assert.equal(sel.value, 'z');                                   // r is offered, none of it is in the list now
    assert.equal(sel.innerHTML, '<option value="default">default</option><option value="z">z</option><option value="r">r</option>');
    assert.equal(vm.runInContext("needs_reload('default')", ctx), true);
    assert.equal(vm.runInContext("needs_reload('z')", ctx), false);
    await assert.rejects(vm.runInContext("groups_set({ set: 'default' })", ctx), /reloads the page/);
    await assert.rejects(vm.runInContext("groups_get('r')", ctx), /registers of its own/);

    csa.cfg.reg.list = list;                                        // one on top of the file's list is an overlap
    csa.cfg.reg.sets.r.list = [[4,1,'B',0,'r1']];
    store['n/reg.set'] = 'r';
    await vm.runInContext('use_set_regs()', ctx);
    vm.runInContext('check_reg_list()', ctx);
    assert.match(errs.at(-1), /out of order.*b 0x4\+1 -> r1 0x4/);
});

test('a set that is gone hands over to the default with a reload when the list changes, and no reload drops an edit or an upgrade', async () => {
    const list = [[0,1,'B',0,'a'], [4,1,'B',0,'b']];
    // less was emptied in this browser, the default brings a register of its own
    const store = { 'n/reg.set': 'less', 'n/reg.sets': { less: { r: [], show: [] } } };
    const sel = {}, alerts = [];
    let reloads = 0;
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { default: { list: [[2,1,'B',0,'d1']], r: [['a', 'b']] }, less: { show: [['a']], r: [['a']] } } } },
        reg: {},
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const ctx = context({ ...constants, csa, escape_html: x => x, alert: m => alerts.push(m), location: { reload: () => reloads++ },
                          document: { getElementById: () => sel } });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    await vm.runInContext('use_set_regs()', ctx);
    assert.equal(csa.cfg.reg.list.length, 2);                       // started as less, without d1
    await vm.runInContext('update_mode_select()', ctx);
    assert.deepEqual([sel.value, store['n/reg.set'], reloads], ['default', 'default', 1]);

    csa.reg.mode = 'default';                                       // the page after that reload
    for (const [state, msg] of [[{ editing: true }, /Button Edit/], [{ iap: { stop: false } }, /upgrade/]]) {
        csa.reg.editing = !!state.editing;
        csa.iap = state.iap;
        sel.value = 'less';
        await vm.runInContext('mode_change()', ctx);
        assert.match(alerts.at(-1), msg);
        assert.deepEqual([sel.value, store['n/reg.set'], reloads], ['default', 'default', 1]);
    }
});

test('the translation files parse', () => {
    for (const f of fs.readdirSync(`${root}/html/utils/trans`))
        new vm.Script(source(`html/utils/trans/${f}`), { filename: f });
});

test('no set switch while the groups are edited, not even one that keeps the reg list', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b']];
    const store = { 'n/reg.set': 'default' };
    const sel = {}, alerts = [];
    let reloads = 0;
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, sets: { default: { r: [['a', 'b']] }, less: { r: [['a']] } } } },
        reg: {},
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const ctx = context({ ...constants, csa, escape_html: x => x, alert: m => alerts.push(m), location: { reload: () => reloads++ },
                          document: { getElementById: () => sel } });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    await vm.runInContext('use_set_regs()', ctx);
    await vm.runInContext('update_mode_select()', ctx);
    assert.equal(vm.runInContext("needs_reload('less')", ctx), false);
    csa.reg.editing = true;
    sel.value = 'less';
    await vm.runInContext('mode_change()', ctx);
    assert.match(alerts.at(-1), /Button Edit/);
    assert.deepEqual([sel.value, csa.reg.mode, store['n/reg.set'], reloads], ['default', 'default', 'default', 0]);
});

test('a section title shows while a register under it is listed, and goes to the column of the row under it', () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b'], [2,1,'B',0,'c'], [3,1,'B',0,'d']];
    const cols = [[], []];
    const elm = {};
    for (const id of ['reg_row.a', 'reg_row.b', 'reg_row.c', 'reg_row.d', 'reg_sep.a', 'reg_sep.c'])
        elm[id] = { style: {}, classList: { toggle(c, v) { elm[id].hidden = v; } } };
    const column = n => ({ appendChild(e) { for (const c of cols) c.includes(e) && c.splice(c.indexOf(e), 1); cols[n].push(e); } });
    const show_hidden = { checked: false };
    const document = { getElementById: id => id == 'show_hidden' ? show_hidden : column(id == 'reg_list0' ? 0 : 1) };
    const csa = { cfg: { reg: { list, seps: { a: 'A', c: 'C' } } },
        reg: { elm, reg_r: [], reg_w: [], vis: new Set(['a', 'b', 'c', 'd']) } };
    const ctx = context({ ...constants, csa, document });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    const names = n => cols[n].map(e => Object.keys(elm).find(k => elm[k] === e));
    vm.runInContext('layout_reg_rows()', ctx);
    assert.deepEqual(names(0), ['reg_sep.a', 'reg_row.a', 'reg_row.b']);     // not C alone at the bottom
    assert.deepEqual(names(1), ['reg_sep.c', 'reg_row.c', 'reg_row.d']);
    csa.reg.vis = new Set(['a', 'b', 'd']);                                    // d keeps C
    vm.runInContext('layout_reg_rows()', ctx);
    assert.equal(elm['reg_sep.c'].style.display, '');
    csa.reg.vis = new Set(['a', 'b']);                                         // nothing under C is listed
    vm.runInContext('layout_reg_rows()', ctx);
    assert.equal(elm['reg_sep.c'].style.display, 'none');
    csa.reg.editing = true;                                                    // Show Hidden lists it greyed
    show_hidden.checked = true;
    vm.runInContext('layout_reg_rows()', ctx);
    assert.deepEqual([elm['reg_sep.c'].style.display, elm['reg_sep.c'].hidden, elm['reg_sep.a'].hidden], ['', true, false]);
});

test('Update Config File writes only the set in use and drops its local copy, the other sets keep their edits', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b']];
    const store = { 'n/reg.sets': { default: { r: [['a']] }, less: { w: [['b']] } } };
    const saved = [], alerts = [];
    const sel = { value: 'default' }, btn = {};
    const csa = { arg: { name: 'n', cfg: 'x.json' },
        cfg: { reg: { list, sets: { default: { r: [['a', 'b']] }, less: { r: [['a']] } } } },
        reg: { reg_r: [[0,1]], reg_w: [], vis: new Set(['a', 'b']) },
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const ctx = context({ ...constants, csa, alert: m => alerts.push(m), confirm: () => true,
        save_cfg_file: async v => saved.push(...v), document: { getElementById: id => id == 'reg_mode' ? sel : btn } });
    vm.runInContext(source('html/plugins/reg.js'), ctx);
    await vm.runInContext('reg_save_file()', ctx);
    assert.equal(JSON.stringify(saved), '[{"path":["reg","sets","default","r"],"val":[["a"]]}]');
    assert.equal(JSON.stringify(store['n/reg.sets']), '{"less":{"w":[["b"]]}}');
    assert.equal(JSON.stringify(csa.cfg.reg.sets.default.r), '[["a"]]');
});

test('Load Default in Button Edit puts the pins back to the config file as well', async () => {
    const list = [[0,1,'B',0,'a'], [1,1,'B',0,'b']];
    const store = { 'n/reg.pin': ['b'], 'n/reg.sets': { default: { r: [['a']] } } };
    const pinned = {}, elm = {};
    for (const id of ['a', 'b'])
        elm[`reg_btn_pin.${id}`] = { classList: { toggle: (c, on) => { pinned[id] = on; } } };
    const csa = { arg: { name: 'n' },
        cfg: { reg: { list, pin: ['a', 'gone'], sets: { default: { r: [['a', 'b']] } } } },
        reg: { elm, editing: true, sel: { r: new Set(), w: new Set() }, pin: { ids: ['b'], elm: {}, slot: null } },
        db: { get: async (s, k) => store[k], set: async (s, k, v) => { store[k] = v; } } };
    const ctx = context({ ...constants, csa, alert() {}, document: { getElementById: () => ({ value: 'default' }) } });
    vm.runInContext(source('html/plugins/reg.js') +
                    '\nlayout_reg_rows = edit_select = () => {};', ctx);
    await vm.runInContext('button_def()', ctx);
    assert.equal(JSON.stringify(csa.reg.pin.ids), '["a"]');
    assert.deepEqual(pinned, { a: true, b: false });
    assert.equal(store['n/reg.pin'], null);
    assert.equal(JSON.stringify(csa.reg.reg_r), '[[0,2]]');
});

// The cursor bar on a DOM and a chart just big enough for it: 100 x 100 px, one unit per px,
// the plot 10 px from the left, a sample every 25 px.
function cursor_bar(rate = 11718.75) {
    const doc = {};
    class Node {
        dataset = {}; events = {}; fields = {}; children = []; hidden = false; textContent = '';
        style = { setProperty(key, value) { this[key] = value; } };
        clientWidth = 100; clientHeight = 100;
        get rows() { return this.children; }
        get cells() { return this.children; }
        querySelector(selector) { return this.fields[selector] ||= new Node(); }
        setAttribute(key, value) { this[key] = String(value); }
        addEventListener(type, callback) { this.events[type] = callback; }
        append(...nodes) { nodes.forEach(node => { node.remove(); node.parent = this; this.children.push(node); }); }
        before(node) { this.siblings = [...(this.siblings || []).filter(other => other !== node), node]; }
        remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); }
        replaceChildren(...nodes) { this.children = nodes; }
        contains(node) { return this.children.includes(node); }
        getBoundingClientRect() { return { left: 10, top: 0, width: 100, height: 100 }; }
        setPointerCapture() {}
        focus() { doc.activeElement = this; }
        blur() { doc.activeElement = null; }
    }
    doc.createElement = () => new Node();
    const box = new Node(), tools = box.querySelector('[data-cursor-tools]');
    const bar = key => tools.querySelector(`[data-${key}]`);
    for (const key of ['details', 'stats'])
        bar(key).hidden = true;
    bar('snap').checked = bar('shade').checked = true;
    Object.assign(bar('channel'), { value: '1', selectedOptions: [] });
    const chart = {
        data: [[0, 25, 50, 75, 100], [10, null, 30, 40, 50], [0, 1, 3, 7, 9]],
        series: [{ label: 'N' }, { label: 'position' }, { label: 'current' }],
        scales: { x: { min: 0, max: 100 }, y: { min: 0, max: 100 } },
        valToPos: (value, axis) => axis === 'y' ? 100 - value : value,
        posToVal: (pos, axis) => axis === 'y' ? 100 - pos : pos,
        posToIdx: pos => Math.max(0, Math.min(chart.data[0].length - 1, Math.round((pos - (chart.data[0][0] || 0)) / 25))),
        setScale(axis, { min, max }) { this.scales[axis] = { min, max }; },
        setCursor(at) { this.cursor = at; },
        batch: fn => fn(), over: new Node()
    };
    const ctx = context({ box, chart, spectrum: false, rate, document: doc,
        Option: function (text, value) { Object.assign(this, { text, value }); } });
    vm.runInContext(source('html/plugins/plot_cursor.js') +
        '; const cursors = plot_cursor_plugin(box, () => spectrum, () => rate); cursors.hooks.ready(chart); cursors', ctx);
    const event = (x, y = 0) => ({ button: 0, pointerId: 1, isPrimary: true, clientX: x + 10, clientY: y, stopPropagation() {} });
    const overlay = chart.over.children[0];
    box.querySelector('[data-cursor-toggle]').onclick();
    return {
        ctx, chart, bar, overlay, doc, box,
        run: code => vm.runInContext(code, ctx),
        draw: () => vm.runInContext('cursors.hooks.draw()', ctx),
        add: (axis, count = 2) => bar(`add="${axis}${count}"`).onclick(),
        nodes: name => overlay.children.filter(node => node.className === name),
        line: name => overlay.children.find(node => node.dataset.name === name),
        value: name => Number(overlay.children.find(node => node.dataset.name === name)['aria-valuenow']),
        button: (name, i) => bar('guide').siblings.find(panel => panel.children[0].textContent === name).children[i],
        reading: name => overlay.children.find(node => node.dataset.axis && node.children[0]?.textContent.startsWith(name + ' '))
            .children[0].textContent,
        click(x, y) { chart.over.events.pointerdown(event(x, y)); chart.over.events.pointerup(event(x, y)); },
        drag(name, from, to) {
            const line = this.line(name);
            line.onpointerdown(event(...from));
            line.onpointermove(event(...to));
            line.onpointerup(event(...to));
        },
        key: (line, key, shiftKey = false) => line.onkeydown({ key, shiftKey, preventDefault() {}, stopPropagation() {} }),
        table: key => bar(key).rows.map(row => row.cells.map(cell => cell.textContent).join(' ').trim()),
        event
    };
}

test('cursor pairs are added in view, dragged, moved by keys and removed', () => {
    const t = cursor_bar();
    assert.match(t.bar('guide').textContent, /^Add cursors/);
    t.add('x');
    assert.deepEqual([t.value('X1A'), t.value('X1B')], [25, 75]);
    assert.equal(t.bar('guide').textContent, '');
    t.drag('X1A', [27, 5], [54, 5]);        // grabbed 2 px off the line, snaps to the sample at 50
    assert.equal(t.value('X1A'), 50);
    assert.deepEqual({ ...t.chart.cursor }, { left: 54, top: 5 });  // the legend and the wheel follow
    t.line('X1A').onpointermove({ ...t.event(130, -20), pointerId: 2 });
    assert.deepEqual([{ ...t.chart.cursor }, t.value('X1A')], [{ left: 100, top: 0 }, 50]);
    t.key(t.line('X1A'), 'ArrowLeft');
    assert.equal(t.value('X1A'), 25);
    t.key(t.line('X1A'), 'ArrowRight', true);
    assert.equal(t.value('X1A'), 100);
    t.drag('X1A', [100, 5], [0, 5]);

    t.add('y');
    assert.deepEqual([t.value('Y1A'), t.value('Y1B')], [25, 75]);
    assert.equal(t.reading('Y1'), 'Y1 Δ50');
    assert.equal(t.bar('guide').siblings[1].children.at(-1).textContent, '25, 75, Δ50');
    t.key(t.line('Y1B'), 'ArrowDown', true);
    assert.equal(t.value('Y1B'), 65);
    assert.deepEqual(t.nodes('cursor-band').map(({ style: s }) => [s.left, s.width, s.top, s.height]),
                     [['0px', '75px', undefined, undefined], [undefined, undefined, '35px', '40px']]);

    // a second pair is not right on the first, the lowest free number is taken again
    t.add('y');
    assert.deepEqual([t.value('Y2A'), t.value('Y2B')].map(Math.round), [29, 79]);
    assert.deepEqual(['Y1A', 'Y2A'].map(name => t.line(name).style['--at']).sort(), ['39px', '3px']);   // the flags side by side
    const moving = t.line('Y1A');
    moving.onpointerdown(t.event(5, 75));
    t.key(moving, 'Delete');
    moving.onpointermove(t.event(5, 50));   // removed while it was dragged, it stays removed
    assert.equal(t.line('Y1A'), undefined);
    assert.ok(t.line('Y2A') && t.line('X1A'));
    t.add('y');
    assert.ok(t.line('Y1A'));
    assert.deepEqual(t.bar('guide').siblings.map(panel => panel.children[0].textContent).slice(-3), ['X1', 'Y1', 'Y2']);
    t.bar('clear').onclick();
    assert.deepEqual(t.overlay.children, []);
});

test('a click on the plot places the armed cursor, or lets go of the focused one', () => {
    const t = cursor_bar();
    t.add('x');
    const b = t.button('X1', 2);
    b.onclick();
    assert.equal(b['aria-pressed'], 'true');
    assert.equal(t.bar('guide').textContent, 'Click to place X1B');
    t.chart.over.events.pointerdown(t.event(90));
    t.chart.over.events.pointermove(t.event(40));   // a pan
    t.chart.over.events.pointerup(t.event(90));
    assert.equal(t.value('X1B'), 75);
    t.click(98, 5);
    assert.equal(t.value('X1B'), 100);
    assert.equal(b['aria-pressed'], 'false');
    assert.equal(t.doc.activeElement, t.line('X1B'));
    t.click(52, 5);
    assert.equal(t.doc.activeElement, null);
    assert.equal(t.value('X1B'), 100);
    b.onclick();
    t.box.querySelector('[data-cursor-tools]').onkeydown({ key: 'Escape' });
    t.click(52, 5);
    assert.equal(t.value('X1B'), 100);
    t.button('X1', 3).onclick();
    assert.deepEqual(t.overlay.children, []);
});

test('Y cursors stick to samples of the selected channel, free without Snap', () => {
    const t = cursor_bar();
    t.add('y');
    t.drag('Y1B', [75, 25], [75, 55]);
    assert.equal(t.value('Y1B'), 40);       // the sample at 75, 5 px away
    t.drag('Y1B', [75, 60], [75, 45]);
    assert.equal(t.value('Y1B'), 55);       // none within 8 px
    t.bar('snap').checked = false;
    t.drag('Y1B', [75, 45], [75, 55]);
    assert.equal(t.value('Y1B'), 45);
    // X is free as well then and reads the sample nearest to it
    t.add('x');
    t.bar('expand').onclick();
    t.drag('X1A', [25, 5], [10, 5]);
    t.drag('X1B', [75, 5], [80, 5]);
    assert.deepEqual(t.table('x-table').slice(0, 4), ['X1', 'A B B−A', 'X 10 80 70', 'position 10 40 30']);
    t.key(t.line('X1A'), 'ArrowRight');
    assert.equal(t.value('X1A'), 11);
});

test('X cursors are free where the plot has no samples, Snap or not', () => {
    const t = cursor_bar(), data = t.chart.data;
    t.chart.data = [[], [], []];
    t.add('x');
    t.add('y');
    assert.deepEqual(['X1A', 'X1B', 'Y1A', 'Y1B'].map(name => t.value(name)), [25, 75, 25, 75]);
    assert.equal(t.bar('guide').textContent, '');
    t.drag('X1A', [25, 5], [33, 5]);
    t.key(t.line('X1A'), 'ArrowRight');         // by pixels, there are no samples to go along
    assert.equal(t.value('X1A'), 34);
    t.bar('expand').onclick();
    assert.deepEqual(t.table('x-table').slice(0, 4), ['X1', 'A B B−A', 'X 34 75 41', 'position — — —']);
    t.chart.data = data;                        // data came in
    t.draw();
    assert.equal(t.table('x-table')[3], 'position — 40 —');
    t.drag('X1A', [34, 5], [40, 5]);
    assert.equal(t.value('X1A'), 50);
    t.chart.data = [[50, 75, 100], [1, 2, 3], [4, 5, 6]];
    t.drag('X1A', [50, 5], [45, 5]);
    assert.equal(t.value('X1A'), 50);           // 5 px off the first sample
    t.drag('X1A', [50, 5], [20, 5]);
    assert.equal(t.value('X1A'), 20);
    assert.match(t.bar('guide').textContent, /^X1: .* not in the data shown/);
});

test('single cursors read where they are, next to pairs', () => {
    const t = cursor_bar();
    t.add('x', 1);
    t.add('y', 1);
    t.add('x');
    const reading = i => t.bar('guide').siblings[i].children.at(-1).textContent;
    assert.deepEqual([t.value('X1'), t.value('Y1'), t.value('X2A'), t.value('X2B')], [50, 50, 25, 75]);
    assert.deepEqual([reading(0), reading(2)], ['50, position 30', '50']);
    assert.deepEqual(t.nodes('cursor-band').map(band => band.hidden), [true, true, false]);
    t.drag('X2A', [25, 5], [0, 5]);
    assert.equal(reading(1), '6.4 ms, position Δ30');   // the change, where a single one has the value
    t.bar('expand').onclick();
    assert.deepEqual(t.table('x-table').slice(0, 4), ['X1 X2', 'A A B B−A', 'X 50 0 75 75', 'position 30 10 40 30']);
    assert.deepEqual(t.bar('x-table').rows[0].cells.map(cell => cell.dataset.column), ['', 'A', 'A', 'B', 'diff']);
    assert.deepEqual(t.table('y-table'), ['A', 'Y1 50']);
    t.add('y');                             // B and the difference come with a pair
    assert.deepEqual(t.table('y-table'), ['A B B−A', 'Y1 50', 'Y2 29 79 50']);
    t.button('Y2', 3).onclick();
    assert.deepEqual(t.table('y-table'), ['A', 'Y1 50']);
    t.bar('scan').onclick();
    assert.deepEqual(t.table('stats-table').slice(1).map(row => row.split(' ')[0]), ['X2']);
    t.key(t.line('X2A'), 'Delete');         // the pair goes, the statistics have nothing left
    assert.equal(t.line('X2B'), undefined);
    assert.equal(t.bar('stats').hidden, true);
    assert.deepEqual(t.table('x-table').at(-1), 'current 3');
    assert.deepEqual(Array.from(t.run('cursors.y_range(60, 70)')), [50, 70]);
});

test('details and statistics have every X pair side by side and follow the data', () => {
    const t = cursor_bar();
    t.add('x');
    t.drag('X1A', [25, 5], [0, 5]);
    assert.equal(t.reading('X1'), 'X1 6.4 ms');
    t.add('x');
    t.drag('X2A', [25, 5], [50, 5]);
    t.drag('X2B', [75, 5], [100, 5]);
    t.bar('expand').onclick();
    assert.deepEqual(t.table('x-table'), ['X1   X2', 'A B B−A A B B−A', 'X 0 75 75 50 100 50',
        'position 10 40 30 30 50 20', 'current 0 7 7 3 9 6',
        'Time difference   6.4 ms   4.26666667 ms', 'Interval reciprocal   156.25 Hz   234.375 Hz']);
    assert.deepEqual(t.bar('x-table').rows.map(row => row.dataset.marked), [false, false, false, true, false, false, false]);
    t.chart.series[2].show = false;
    t.draw();
    assert.equal(t.table('x-table')[4], 'current 0 7 7 3 9 6');    // hidden in the plot, dimmed here
    assert.deepEqual(t.bar('x-table').rows.map(row => row.dataset.off), [false, false, false, false, true, false, false]);
    delete t.chart.series[2].show;

    t.bar('scan').onclick();
    assert.deepEqual(t.table('stats-table').slice(1), ['X1 3 10 40 30 26.6666667 29.4392029', 'X2 3 30 50 20 40 40.824829']);
    t.chart.data[1] = [10, null, 300, 40, 50];
    t.draw();
    assert.match(t.table('stats-table')[1], /^X1 3 10 300 290 /);
    t.bar('channel').value = '2';
    t.bar('channel').onchange();
    assert.match(t.table('stats-table')[1], /^X1 4 0 7 7 /);

    // counts without a sample rate; a frequency with the fft on
    t.ctx.rate = undefined;
    t.draw();
    assert.equal(t.reading('X1'), 'X1 Δ75');
    assert.match(t.bar('guide').textContent, /^No sample rate/);
    t.ctx.spectrum = true;
    t.draw();
    assert.equal(t.reading('X1'), 'X1 Δ75');  // no sample rate, no Hz
    t.ctx.rate = 11718.75;
    t.draw();
    assert.equal(t.reading('X1'), 'X1 75 Hz');
});

test('the Y range has the Y cursors in it, the zoom goes to what the cursors span', () => {
    const t = cursor_bar();
    const range = (min, max) => Array.from(t.run(`cursors.y_range(${min}, ${max})`));
    assert.deepEqual(range(-1, 1), [-1, 1]);
    t.add('y');                             // 25 and 75
    assert.deepEqual(range(-1, 1), [-1, 75]);
    assert.deepEqual(range(40, 50), [25, 75]);
    assert.deepEqual(range(-200, 300), [-200, 300]);
    t.bar('zoom').onclick();
    assert.deepEqual(t.chart.scales, { x: { min: 0, max: 100 }, y: { min: 22, max: 78 } });
    t.add('x');
    t.bar('zoom').onclick();
    assert.deepEqual(t.chart.scales, { x: { min: 22, max: 78 }, y: { min: 22, max: 78 } });
    t.box.querySelector('[data-cursor-toggle]').onclick();
    assert.deepEqual(range(40, 50), [40, 50]);  // not by cursors that are not shown
});

test('the Y cursors are in the range of new data and a double click, not in a zoom', () => {
    const cursors = { y_range: (min, max) => [Math.min(min, -500), Math.max(max, 500)] };
    const elm = { querySelector: () => null };
    class uPlot { constructor(opts) { this.opts = opts; } static paths = { linear: () => () => {} }; }
    const ctx = context({ uPlot, csa: { cfg: { plot: { plots: [{}] } }, plot: { cursors: [cursors], plot_fft_en: [false] } },
        document: { getElementById: () => elm }, wheelZoomPlugin() {}, touchZoomPlugin() {} });
    vm.runInContext(source('html/plugins/plot.js'), ctx);
    const { y } = vm.runInContext("make_chart(0, 'Plot0', [{}, {}])", ctx).opts.scales;
    const range = (reset, length, min, max) => {
        assert.equal(y.auto({}, reset), true);
        return Array.from(y.range({ data: [Array(length)] }, min, max), v => Number(v.toFixed(2)));
    };
    // 4 % above and below, whether the data or a cursor is the outermost
    assert.deepEqual(range(true, 9, -1, 1), [-540, 540]);
    assert.deepEqual(range(true, 9, -1000, 1000), [-1080, 1080]);
    assert.deepEqual(range(false, 9, -1, 1), [-1.08, 1.08]);    // y fits the data after a zoom in x
    assert.deepEqual(range(false, 9, 3, 3), [-51, 57]);
    assert.deepEqual(range(true, 0, null, null), [-540, 540]);
    assert.deepEqual(range(true, 0, 20, 30), [20, 30]);     // a zoom on an empty plot
});

test('a rebuilt chart keeps the cursors', () => {
    const t = cursor_bar();
    t.add('x');
    t.run('cursors.hooks.destroy(); cursors.hooks.draw(); cursors.hooks.ready(chart)');
    assert.deepEqual([t.value('X1A'), t.value('X1B')], [25, 75]);
    assert.equal(t.overlay.hidden, false);
});

test('cursors are exported beside the samples and come back with them, in the view they were in', async () => {
    const t = cursor_bar();
    assert.equal(t.run('cursors.save()'), null);
    t.add('x', 1);
    t.add('x');
    t.add('y');
    t.button('X1', 1).onclick();            // X2 and Y1 are left, the numbers are kept
    t.bar('channel').value = '2';
    const saved = JSON.stringify(t.run('cursors.save()'));
    assert.equal(saved, '{"fft":false,"channel":2,"groups":[{"axis":"x","number":2,"values":[25,75]},{"axis":"y","number":1,"values":[25,75]}]}');

    const other = cursor_bar();
    other.box.querySelector('[data-cursor-toggle]').onclick();  // closed
    other.add('x');
    other.run(`cursors.load(${saved})`);
    assert.deepEqual([other.line('X1A'), other.value('X2B'), other.value('Y1A')], [undefined, 75, 25]);
    assert.deepEqual([other.overlay.hidden, Number(other.bar('channel').value)], [false, 2]);
    assert.equal(JSON.stringify(other.run('cursors.save()')), saved);
    other.run('cursors.load(undefined)');   // a file without any
    assert.equal(other.run('cursors.save()'), null);

    const calls = [], fft = [{ checked: false }, { checked: true }];
    const store = { 'n/plot.rate': 16000 }, cfg = { plot: { sample_rate: 16000 } };
    const csa = { arg: { name: 'n' }, db: { get: async (_, key) => store[key] }, cfg, plot: { dat: [[[]], [[]]], brk: [], raw: [], fmt: ['H1.B', 'H1.B'], plot_fft_en: [false, true],
        plots: [0, 1].map(i => ({ setData: () => calls.push(`data ${i}`) })),
        cursors: [0, 1].map(i => ({ load: saved => calls.push(`load ${i} ${saved?.fft}`) })) } };
    const ctx = context({ csa, calls, document: { getElementById: id => fft[id[4]] } });
    vm.runInContext(source('html/plugins/plot.js') + '; plot_update = async i => { calls.push(`fft ${i}`); };', ctx);
    await ctx.plot_import_dat([[[1]], [[2]]], { plot_cursors: [{ fft: true }, { fft: false }], plot_rate: 5000 });
    assert.deepEqual(calls.splice(0), ['load 0 true', 'fft 0', 'load 1 false', 'data 1']);
    assert.deepEqual(fft.map(box => box.checked), [true, false]);
    assert.deepEqual([cfg.plot.sample_rate, store['n/plot.rate']], [5000, 16000]);  // for this page only
    await ctx.plot_import_dat([[[1]], [[2]]]);      // from an earlier version, the view stays
    assert.deepEqual(calls, ['load 0 undefined', 'fft 0', 'load 1 undefined', 'data 1']);
    assert.equal(cfg.plot.sample_rate, 16000);      // not the one of the file before
});

test('the sample rate counts x: a grouped packet has a lower one for its fft', () => {
    const plot = { sample_rate: 20000, plots: [{ x_fmt: 'H1' }, { x_fmt: 'H5' }, { x_fmt: 'H' }] };
    const ctx = context({ csa: { cfg: { plot } } });
    vm.runInContext(source('html/plugins/plot_fft.js'), ctx);
    assert.deepEqual([0, 1, 2].map(i => ctx.plot_fft_rate(i)), [20000, 4000, 20000]);
    delete plot.sample_rate;
    assert.equal(ctx.plot_fft_rate(1), 1);
});

test('the channel dialog knows when nothing but the sample rate was changed', () => {
    const boxes = {};
    const plot = { reg_overlay: [[0x1234, 8, 4, 'f', 'name']],
                   plots: [{ label: ['N', 'a'], cal: { avg: '    let a = 0;    return a;', c: '// x\nreturn 1;' } }, {}] };
    const ctx = context({ csa: { cfg: { plot } }, document: { getElementById: id => boxes[id] ||= {} } });
    vm.runInContext(source('html/plugins/plot.js'), ctx);
    const open = idx => Object.entries(ctx.plot_cfg_texts(idx)).forEach(([k, v]) => { boxes[`plot_cfg_${k}`].value = v; });
    ['label', 'cal', 'ovl'].forEach(k => { boxes[`plot_cfg_${k}`] = {}; });
    for (const idx of [0, 1]) {
        open(idx);
        assert.equal(ctx.plot_cfg_same(idx), true);
    }
    for (const k of ['label', 'cal', 'ovl']) {
        open(0);
        boxes[`plot_cfg_${k}`].value += ' ';
        assert.equal(ctx.plot_cfg_same(0), false);
    }
    open(0);
    plot.plots[0].label = ['N', 'b'];   // taken while the dialog stays open
    assert.equal(ctx.plot_cfg_same(0), false);
});

test('a formula that was not touched is not written back along with a label', () => {
    const cal = { err: '_d[1].at(-1)', avg: '        let a = 0;      return a / 5; ' }; // continued lines in the file
    const plots = [{ label: ['N', 'a'], cal }];
    const ctx = context({ csa: { cfg: { plot: { plots } } }, dft: [{ label: ['N', 'a'], cal }] });
    vm.runInContext(source('html/utils/helper.js') + source('html/plugins/plot.js') + '; plot_dft = dft;', ctx);
    const read = txt => ctx.txt2cal(txt), txt = ctx.cal2txt(cal);
    plots[0] = { label: ['N', 'a'], cal: read(txt) };
    assert.equal(ctx.same_as_dft(0), true);
    plots[0] = { label: ['N', 'b'], cal: read(txt) };
    assert.deepEqual(Array.from(ctx.plot_cfg_diff(), v => v.path.at(-1)), ['label']);
    plots[0] = { label: ['N', 'a'], cal: read(txt.replace('/ 5', '/ 6')) };
    assert.deepEqual(Array.from(ctx.plot_cfg_diff(), v => v.path.at(-1)), ['cal']);
});

test('a sample rate set on the page is kept for the device, an empty box is the one of the file', async () => {
    const store = {}, updated = [], reset = [], redrawn = [];
    const csa = { arg: { name: 'n' }, db: { set: async (_, key, val) => { store[key] = val; } },
        cfg: { plot: { sample_rate: 5000, plots: [{}, {}] } },
        plot: { plot_fft_en: [false, true], cursors: [0, 1].map(i => ({ reset: () => reset.push(i) })),
                plots: [0, 1].map(i => ({ redraw: paths => redrawn.push([i, paths]) })) } };
    const ctx = context({ csa, updated });
    vm.runInContext(source('html/plugins/plot.js') + '; rate_dft = 5000; plot_update = async i => { updated.push(i); };', ctx);
    assert.equal(ctx.txt2rate(' 16000 '), 16000);
    assert.equal(ctx.txt2rate(' '), 5000);
    for (const bad of ['0', '-1', 'abc', 'Infinity'])
        assert.throws(() => ctx.txt2rate(bad), /positive number/);
    await ctx.plot_set_rate(5000);
    assert.deepEqual([store, updated], [{}, []]);
    await ctx.plot_set_rate(16000);
    assert.equal(csa.cfg.plot.sample_rate, 16000);
    // only a spectrum is worked out anew, the other plots keep their view
    assert.deepEqual([store['n/plot.rate'], updated, reset, redrawn], [16000, [1], [1], [[0, false]]]);
    await ctx.plot_set_rate(5000);
    assert.equal(store['n/plot.rate'], null);
});
