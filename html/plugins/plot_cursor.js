/*
 * Software License Agreement (MIT License)
 */

import { L } from '../utils/lang.js?v=__V__';

// the sample nearest to x, -1 outside of the data
function cursor_index(xs, x) {
    if (!Number.isFinite(x) || !xs.length || x < xs[0] || x > xs.at(-1))
        return -1;
    let low = 0, high = xs.length - 1;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (xs[mid] < x)
            low = mid + 1;
        else
            high = mid;
    }
    return low > 0 && x - xs[low - 1] < xs[low] - x ? low - 1 : low;
}

function cursor_stats(series, a, b) {
    let count = 0, sum = 0, squareSum = 0, min = Infinity, max = -Infinity;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
        const value = series[i];
        if (!Number.isFinite(value))
            continue;
        count++;
        sum += value;
        squareSum += value ** 2;
        min = Math.min(min, value);
        max = Math.max(max, value);
    }
    return {count, min, max, span: max - min, mean: sum / count, rms: Math.sqrt(squareSum / count)};
}

function plot_cursor_controls() {
    const add = axis => `
                <span class="cursor-add">${axis.toUpperCase()} ${L('Cursors')}
                    <button type="button" class="button is-small" data-add="${axis}1"
                            title="${L('Add a cursor within the view')}">+ ${L('Single')}</button>
                    <button type="button" class="button is-small" data-add="${axis}2"
                            title="${L('Add a pair of cursors within the view')}">+ ${L('Pair')}</button></span>`;
    return `
        <div class="plot-cursor-tools" data-cursor-tools hidden>
            <div class="plot-cursor-controls">${add('x')}${add('y')}
                <div class="select is-small"><select data-channel aria-label="${L('Measurement channel')}" title="${L('Measurement channel')}"></select></div>
                <label title="${L('X cursors snap to samples, Y cursors to the selected channel')}">
                    ${L('Snap')} <input type="checkbox" data-snap checked></label>
                <label>${L('Shade')} <input type="checkbox" data-shade checked></label>
                <label>${L('Line')} <span class="select is-small"><select data-line-style>
                    <option value="dashed" selected>${L('Dashed')}</option>
                    <option value="solid">${L('Solid')}</option>
                    <option value="dotted">${L('Dotted')}</option>
                </select></span></label>
                <button type="button" class="button is-small" data-zoom title="${L('Double-click the plot to reset.')}">${L('Zoom to Cursors')}</button>
                <button type="button" class="button is-small" data-scan aria-expanded="false">${L('Interval stats')}</button>
                <button type="button" class="button is-small" data-clear>${L('Clear all cursors')}</button>
            </div>
            <div class="cursor-groups">
                <span data-guide></span>
                <button type="button" class="button is-small" data-expand aria-expanded="false" hidden>${L('Details')}</button>
            </div>
            <div class="cursor-tables" data-details hidden><table data-x-table></table><table data-y-table></table></div>
            <div class="cursor-tables" data-stats hidden><table data-stats-table></table></div>
        </div>`;
}

// Signed time is B minus A. Only its reciprocal uses the absolute value.
function cursor_hz(hz) {
    if (!Number.isFinite(hz) || hz <= 0)
        return '';
    const [scale, unit] = hz >= 1e6 ? [1e6, ' MHz'] : hz >= 1e3 ? [1e3, ' kHz'] : [1, ' Hz'];
    return Number((hz / scale).toPrecision(7)) + unit;
}

function set_text(node, value) {
    if (node.textContent !== value)
        node.textContent = value;
}

// rows of {cells, color, marked, off}, columns tells what is in each (A, B or diff);
// the first row and those without a name are heads.
// The nodes stay while the shape does, a drag fills it all the time
function fill_table(table, rows, columns = []) {
    if (table.rows.length !== rows.length || table.rows[0]?.cells.length !== rows[0]?.cells.length)
        table.replaceChildren(...rows.map(({cells}, r) => {
            const row = document.createElement('tr');
            row.append(...cells.map((_, c) => document.createElement(r && c && cells[0] ? 'td' : 'th')));
            return row;
        }));
    rows.forEach(({cells, color, marked, off}, r) => {
        const row = table.rows[r];
        cells.forEach((value, c) => {
            set_text(row.cells[c], value);
            row.cells[c].dataset.column = columns[c] || '';
        });
        row.dataset.marked = !!marked;
        row.dataset.off = !!off;
        row.dataset.series = !!color;
        row.style.setProperty('--series', color || '');
    });
}

// sampleRate gives the counts of x per second, or nothing when it is not known
function plot_cursor_plugin(box, isSpectrum, sampleRate) {
    const toggle = box.querySelector('[data-cursor-toggle]');
    const tools = box.querySelector('[data-cursor-tools]');
    const field = key => tools.querySelector('[data-' + key + ']');
    const addButton = (axis, count) => field('add="' + axis + count + '"');
    const channel = field('channel'), snap = field('snap'), lineStyle = field('line-style'), shade = field('shade');
    const zoom = field('zoom'), clearAll = field('clear'), guide = field('guide');
    const details = field('details'), expand = field('expand');
    const stats = field('stats'), scan = field('scan');
    const create = (tag, className) => Object.assign(document.createElement(tag), {className});
    const overlay = create('div', 'plot-cursor-overlay');
    // pairs and single cursors: {axis, number, name, cursors: [A, B] or [A], band, panel, reading}
    // and what render() finds out: diff, B minus A, and lost, not in the data (any more)
    let groups = [];
    let chart, armed = null, active = false;

    const format = value => Number.isFinite(value)
        ? String(Number.isSafeInteger(value) ? value : Number(value.toPrecision(9))) : '—';
    // Keep the summary short without rounding a small non-zero signal to zero.
    const compact = (v, digits = 3) => {
        if (!Number.isFinite(v)) return '—';
        if (Math.abs(v) < .001) return String(Number(v.toPrecision(3)));
        return String(Number(v.toFixed(digits)));
    };
    const clamp = (value, max) => Math.max(0, Math.min(max, value));
    const groupsOf = axis => groups.filter(group => group.axis === axis);
    const isPair = group => group.cursors.length > 1;

    function fold(panel, button, open) {
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
    }

    // the next click on the plot places this cursor, null for none
    function arm(cursor) {
        armed = cursor;
        for (const {cursors} of groups)
            for (const c of cursors)
                c.button.setAttribute('aria-pressed', c === armed);
        // Leave the flags draggable even while a click is armed.
        overlay.dataset.placing = !!armed;
        render();
    }

    // what the cursors span; without any for y, the chart fits y to the data in view
    function zoomRanges() {
        return ['x', 'y'].map(axis => {
            const values = groupsOf(axis).filter(group => !group.lost).flatMap(group => group.cursors.map(c => c.value));
            return {axis, min: Math.min(...values), max: Math.max(...values)};
        }).filter(({min, max}) => max > min);
    }

    function moveLine(cursor, pos, size) {
        const {line, value} = cursor;
        cursor.pos = pos;
        line.hidden = !(pos >= -0.01 && pos <= size + 0.01);
        if (line.hidden)
            return;
        const axis = cursor.group.axis, range = chart.scales[axis];
        line.style[axis === 'x' ? 'left' : 'top'] = pos + 'px';
        line.dataset.edge = pos < 23 ? 'start' : size - pos < 23 ? 'end' : '';
        line.setAttribute('aria-valuenow', value);
        line.setAttribute('aria-valuemin', range.min);
        line.setAttribute('aria-valuemax', range.max);
    }

    // the sample of the selected channel that an X cursor reads
    function moveDot({line, dot, sample}) {
        const index = Number(channel.value), value = chart.data[index]?.[sample];
        const top = Number.isFinite(value) ? chart.valToPos(value, 'y') : NaN;
        dot.hidden = line.hidden || chart.series[index].show === false || !(top >= 0 && top <= overlay.clientHeight);
        if (!dot.hidden) {
            dot.style.left = chart.valToPos(chart.data[0][sample], 'x') + 'px';
            dot.style.top = top + 'px';
        }
    }

    // The interval of a pair, never a hit target. The difference is written
    // into it, unless the lines are too close for that.
    function moveBand({axis, band, cursors: [a, b]}, size, label) {
        const caption = band.children[0], x = axis === 'x';
        const start = Math.max(0, Math.min(a.pos, b.pos)), span = Math.min(size, Math.max(a.pos, b.pos)) - start;
        band.hidden = !(span > 0);
        if (band.hidden)
            return;
        band.style[x ? 'left' : 'top'] = start + 'px';
        band.style[x ? 'width' : 'height'] = span + 'px';
        caption.hidden = a.line.hidden || b.line.hidden || span < (x ? 90 + label.length * 8 : 56);
        set_text(caption, label);
    }

    // flags and captions that would cover each other go one beyond the other,
    // down from the top for x, in from the right for y
    function spreadLabels(axis) {
        const x = axis === 'x', labels = [], placed = [];
        for (const {band, cursors} of groupsOf(axis)) {
            for (const {line, pos} of cursors)
                if (!line.hidden)
                    labels.push({node: line, pos, half: x ? 27 : 14, size: x ? 18 : 32});
            const caption = band.children[0], width = caption.textContent.length * 7 + 16;
            if (!band.hidden && !caption.hidden)
                labels.push({node: band, pos: (cursors[0].pos + cursors[1].pos) / 2, half: x ? width / 2 : 14, size: x ? 18 : width});
        }
        for (const label of labels.sort((a, b) => a.pos - a.half - b.pos + b.half)) {
            label.at = 3;
            for (const {at, size} of placed.filter(other => other.pos + other.half > label.pos - label.half).sort((a, b) => a.at - b.at))
                if (at < label.at + label.size + 4)
                    label.at = Math.max(label.at, at + size + 4);
            placed.push(label);
            label.node.style.setProperty('--at', label.at + 'px');
        }
    }

    function render() {
        if (!active || !chart)
            return;
        const spectrum = isSpectrum(), rate = sampleRate(), ms = 1000 / rate; // per count of x
        const xs = chart.data[0] || [], measured = Number(channel.value), ys = chart.data[measured] || [];
        const timed = !spectrum && Number.isFinite(ms);
        const changeOf = (values, {cursors: [a, b]}) =>
            Number.isFinite(values[a.sample]) && Number.isFinite(values[b.sample]) ? values[b.sample] - values[a.sample] : NaN;

        for (const group of groups) {
            const x = group.axis === 'x', size = x ? overlay.clientWidth : overlay.clientHeight;
            const [a, b] = group.cursors;
            for (const cursor of group.cursors) {
                moveLine(cursor, chart.valToPos(cursor.value, group.axis), size);
                if (x) {
                    cursor.sample = cursor_index(xs, cursor.value);
                    moveDot(cursor);
                }
            }
            group.lost = x && xs.length > 0 && group.cursors.some(c => c.sample < 0);
            group.diff = b ? b.value - a.value : NaN;
            // the difference of a pair, where a single one is
            const shown = b ? group.diff : a.value;
            const label = !x ? (b ? 'Δ' : '') + compact(shown) : spectrum && rate ? compact(shown, 4) + ' Hz' :
                !b ? format(shown) : timed ? compact(shown * ms, 4) + ' ms' : 'Δ' + format(shown);
            const reading = !x ? NaN : b ? changeOf(ys, group) : ys[a.sample];
            if (b)
                moveBand(group, size, group.name + ' ' + label);
            set_text(group.reading, (!x && b ? `${compact(a.value)}, ${compact(b.value)}, ` : '') + label +
                (Number.isFinite(reading) ? `, ${chart.series[measured].label} ${b ? 'Δ' : ''}${compact(reading)}` : ''));
        }
        spreadLabels('x');
        spreadLabels('y');

        const xGroups = groupsOf('x'), yGroups = groupsOf('y'), xPairs = xGroups.filter(isPair);
        clearAll.disabled = expand.hidden = !groups.length;
        zoom.disabled = !zoomRanges().length;
        scan.disabled = !xPairs.length || !ys.length;
        if (expand.hidden)
            fold(details, expand, false);
        if (scan.disabled)
            fold(stats, scan, false);
        const lost = groups.filter(group => group.lost).map(group => group.name).join(', ');
        set_text(guide, armed ? L('Click to place') + ' ' + armed.name :
            lost ? lost + ': ' + L('The cursor samples are not in the data shown. Place them again.') :
            !groups.length ? L('Add cursors and drag them to where to measure. Drag the plot to pan.') :
            xPairs.length && !spectrum && !timed ? L('No sample rate, X is in counts. Set one under Channels.') : '');

        if (!details.hidden) {
            // a cell per cursor, and one for the difference of a pair
            const cellsOf = (group, cell, diff) => [...group.cursors.map(cell), ...isPair(group) ? [diff] : []];
            const rowOf = (name, cells) => ({cells: [name, ...xGroups.flatMap(cells)]});
            const xRows = [rowOf('', group => cellsOf(group, (_, i) => i ? '' : group.name, '')),
                           rowOf('', group => cellsOf(group, (_, i) => 'AB'[i], 'B−A')),
                           rowOf(spectrum && rate ? 'X (Hz)' : 'X', group => cellsOf(group, c => format(c.value), format(group.diff)))];
            chart.series.forEach((series, i) => {
                const data = chart.data[i] || [];
                if (i)
                    xRows.push({
                        ...rowOf(series.label, group =>
                            cellsOf(group, c => format(data[c.sample]), isPair(group) && format(changeOf(data, group)))),
                        color: series.stroke?.(chart, i), marked: i === measured, off: series.show === false
                    });
            });
            if (timed && xPairs.length)
                xRows.push(rowOf(L('Time difference'), group => cellsOf(group, () => '', format(group.diff * ms) + ' ms')),
                           rowOf(L('Interval reciprocal'), group =>
                               cellsOf(group, () => '', cursor_hz(1000 / Math.abs(group.diff * ms)) || '—')));
            fill_table(field('x-table'), xGroups.length ? xRows : [],
                ['', ...xGroups.flatMap(group => cellsOf(group, (_, i) => 'AB'[i], 'diff'))]);
            const yCells = yGroups.some(isPair) ? 4 : 2; // B and the difference only with a pair
            const yRows = [['', 'A', 'B', 'B−A'], ...yGroups.map(({name, cursors: [a, b], diff}) =>
                [name, format(a.value), ...b ? [format(b.value), format(diff)] : ['', '']])];
            fill_table(field('y-table'), yGroups.length ? yRows.map(cells => ({cells: cells.slice(0, yCells)})) : [],
                ['', 'A', 'B', 'diff']);
        }
        if (!stats.hidden)
            fill_table(field('stats-table'), [
                {cells: [chart.series[measured].label, L('Samples'), L('Minimum'), L('Maximum'), L('Peak-to-peak'), L('Mean'), 'RMS']},
                ...xPairs.map(({name, lost, cursors: [a, b]}) => {
                    const s = lost ? {} : cursor_stats(ys, a.sample, b.sample);
                    return {cells: [name, ...[s.count, s.min, s.max, s.span, s.mean, s.rms].map(format)]};
                })
            ]);
    }

    function addInView(axis, count) {
        const others = groupsOf(axis);
        let number = 1;
        while (others.some(group => group.number === number))
            number++;
        const shift = others.length % 6 * .04; // not right on top of the ones before
        const values = (count > 1 ? [.25, .75] : [.5]).map(part => axis === 'x' ? xAt(overlay.clientWidth * (part + shift)) :
            chart.posToVal(overlay.clientHeight * (1 - part - shift), 'y'));
        addGroup(axis, number, values);
    }

    function addGroup(axis, number, values) {
        const name = axis.toUpperCase() + number, count = values.length;
        const group = {axis, number, name, band: create('div', 'cursor-band'),
                       panel: create('div', 'cursor-group'), reading: create('output', '')};
        const button = (label, title, onclick) => {
            const node = Object.assign(create('button', 'button is-small'), {type: 'button', textContent: label, title, onclick});
            node.setAttribute('aria-label', title);
            return node;
        };
        group.band.dataset.axis = axis;
        group.band.append(create('span', ''));
        overlay.append(group.band);
        group.band.hidden = true;
        group.cursors = values.map((value, i) => {
            const letter = 'AB'[i];
            const cursor = {group, name: count > 1 ? name + letter : name, value,
                            line: create('div', 'plot-cursor-line'), dot: create('div', 'cursor-dot')};
            cursor.button = button(count > 1 ? letter : name, L('Click to place') + ' ' + cursor.name, () => arm(armed === cursor ? null : cursor));
            for (const node of [cursor.line, cursor.dot, cursor.button])
                node.dataset.point = letter;
            cursor.dot.hidden = true;
            bindLine(cursor);
            overlay.append(cursor.line, cursor.dot);
            return cursor;
        });
        if (count > 1)
            group.panel.append(Object.assign(create('b', ''), {textContent: name}));
        group.panel.append(...group.cursors.map(c => c.button),
            button('×', L('Remove cursors') + ' ' + name, () => removeGroup(group)), group.reading);
        groups.push(group);
        groups.sort((a, b) => a.axis.localeCompare(b.axis) || a.number - b.number);
        groups.forEach(({panel}) => guide.before(panel));
        arm(null);
    }

    function removeGroup(group) {
        groups = groups.filter(other => other !== group);
        for (const node of [group.band, group.panel, ...group.cursors.flatMap(c => [c.line, c.dot])])
            node.remove();
        arm(armed?.group === group ? null : armed);
    }

    function reset() {
        groups.forEach(removeGroup);
    }

    // for the exported file; X is in Hz with FFT on
    function save() {
        return groups.length ? {fft: isSpectrum(), channel: Number(channel.value),
            groups: groups.map(({axis, number, cursors}) => ({axis, number, values: cursors.map(c => c.value)}))} : null;
    }

    function load(saved) {
        reset();
        if (!saved)
            return;
        if (chart.series[saved.channel])
            channel.value = saved.channel;
        saved.groups.forEach(({axis, number, values}) => addGroup(axis, number, values));
        if (!active)
            toggle.onclick();
    }

    // The range y gets with new data or a double click, with all the Y cursors
    // shown in it: they can hold it while the data changes.
    function y_range(min, max) {
        const values = active ? groupsOf('y').flatMap(group => group.cursors.map(c => c.value)) : [];
        return [Math.min(min, ...values), Math.max(max, ...values)];
    }

    function setValue(cursor, value) {
        if (!Number.isFinite(value) || !groups.includes(cursor.group)) // removed while it was dragged
            return;
        cursor.value = value;
        render();
    }

    // The value at a position in px. With Snap on it is the one of a sample, the
    // position itself where the plot has none: out of the data or between two samples.
    function xAt(pos) {
        const xs = chart.data[0] || [], free = chart.posToVal(pos, 'x');
        const value = xs[chart.posToIdx(pos)], at = chart.valToPos(value, 'x');
        const between = free >= xs[0] && free <= xs.at(-1);
        return snap.checked && at >= 0 && at <= overlay.clientWidth && (between || Math.abs(at - pos) <= 8) ? value : free;
    }

    // For y it is the sample of the selected channel within 8 px that is closest in height.
    function yAt(x, y) {
        const ys = snap.checked && chart.data[Number(channel.value)] || [];
        const last = chart.posToIdx(x + 8);
        let level = chart.posToVal(y, 'y'), gap = 8;
        for (let i = chart.posToIdx(x - 8); i <= last; i++) {
            const distance = Number.isFinite(ys[i]) ? Math.abs(chart.valToPos(ys[i], 'y') - y) : Infinity;
            if (distance < gap) {
                gap = distance;
                level = ys[i];
            }
        }
        return level;
    }

    function place(event, cursor, offset = 0) {
        const rect = overlay.getBoundingClientRect();
        if (!rect.width || !rect.height)
            return;
        const left = event.clientX - rect.left, top = event.clientY - rect.top;
        setValue(cursor, cursor.group.axis === 'x' ? xAt(clamp(left - offset, rect.width)) :
            yAt(left, clamp(top - offset, rect.height)));
    }

    function adjust(event, cursor) {
        if (event.ctrlKey || event.altKey || event.metaKey)
            return;
        const {group, line} = cursor, x = group.axis === 'x';
        const step = (x ? {ArrowLeft: -1, ArrowRight: 1} : {ArrowUp: -1, ArrowDown: 1})[event.key];
        if (event.key === 'Escape') {
            arm(null);
            line.blur();
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            removeGroup(group);
            addButton(group.axis, group.cursors.length).focus({preventScroll: true});
        } else if (step) {
            const n = step * (event.shiftKey ? 10 : 1), size = x ? overlay.clientWidth : overlay.clientHeight;
            if (x && snap.checked && cursor.sample >= 0) {
                const xs = chart.data[0], value = xs[clamp(cursor.sample + n, xs.length - 1)];
                const pos = chart.valToPos(value, 'x');
                if (pos >= 0 && pos <= size)
                    setValue(cursor, value);
            } else {
                setValue(cursor, chart.posToVal(clamp(chart.valToPos(cursor.value, group.axis) + n, size), group.axis));
            }
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    function bindLine(cursor) {
        const {line, group} = cursor;
        let pointer, offset;
        Object.assign(line.dataset, {axis: group.axis, name: cursor.name});
        line.tabIndex = 0;
        line.setAttribute('role', 'slider');
        line.setAttribute('aria-label', cursor.name);
        line.setAttribute('aria-orientation', group.axis === 'x' ? 'horizontal' : 'vertical');
        line.title = L('Drag it or use the arrow keys, Shift ×10. Delete removes it.');
        line.onkeydown = event => adjust(event, cursor);
        for (const type of ['mousedown', 'touchstart', 'touchmove', 'touchend', 'dblclick'])
            line.addEventListener(type, event => event.stopPropagation());
        line.onpointerdown = event => {
            if (!event.isPrimary || event.button !== 0)
                return;
            event.stopPropagation();
            if (armed)
                arm(null);
            const rect = overlay.getBoundingClientRect();
            // Preserve the grab position when starting from the wide flag.
            offset = (group.axis === 'x' ? event.clientX - rect.left : event.clientY - rect.top) - cursor.pos;
            pointer = event.pointerId;
            line.setPointerCapture(pointer);
            line.focus({preventScroll: true});
        };
        line.onpointermove = event => {
            // the chart does not follow the pointer over a line by itself, its legend and wheel zoom need it
            const rect = overlay.getBoundingClientRect();
            chart.setCursor({left: clamp(event.clientX - rect.left, rect.width), top: clamp(event.clientY - rect.top, rect.height)});
            if (pointer === event.pointerId)
                place(event, cursor, offset);
        };
        line.onpointerup = event => {
            line.onpointermove(event);
            pointer = undefined;
        };
        line.onlostpointercapture = line.onpointercancel = () => { pointer = undefined; };
    }

    // also called for the chart that replaces one, the cursors stay as they are then
    function ready(u) {
        chart = u;
        const measured = channel.selectedOptions[0]?.text;
        channel.replaceChildren(...u.series.slice(1).map((series, index) =>
            new Option(series.label, index + 1, false, series.label === measured)));
        u.over.append(overlay);
        // A click on the background places the armed cursor or lets go of the
        // focused one, while a drag stays with the chart.
        let press = null;
        const moved = event => Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 5;
        u.over.addEventListener('pointerdown', event => {
            press = event.isPrimary && event.button === 0 ? event : null;
        });
        u.over.addEventListener('pointermove', event => {
            if (press && moved(event))
                press = null;
        });
        for (const type of ['pointerleave', 'pointercancel'])
            u.over.addEventListener(type, () => { press = null; });
        u.over.addEventListener('pointerup', event => {
            const isClick = press?.pointerId === event.pointerId && !moved(event), cursor = armed;
            press = null;
            if (isClick && cursor) {
                arm(null);
                place(event, cursor);
                cursor.line.focus({preventScroll: true}); // for the arrow keys
            } else if (isClick && overlay.contains(document.activeElement)) {
                document.activeElement.blur();
            }
        });
        render();
    }

    function setLook() {
        overlay.style.setProperty('--cursor-line-style', lineStyle.value);
        overlay.dataset.shade = shade.checked;
    }

    overlay.hidden = true;
    setLook();
    lineStyle.onchange = shade.onchange = setLook;
    channel.onchange = render;
    toggle.onclick = () => {
        active = !active;
        tools.hidden = overlay.hidden = !active;
        toggle.setAttribute('aria-pressed', String(active));
        arm(null);
    };
    for (const [panel, button] of [[details, expand], [stats, scan]]) {
        button.onclick = () => {
            fold(panel, button, panel.hidden);
            render();
        };
    }
    for (const axis of ['x', 'y'])
        for (const count of [1, 2])
            addButton(axis, count).onclick = () => addInView(axis, count);
    clearAll.onclick = reset;
    zoom.onclick = () => {
        chart.batch(() => zoomRanges().forEach(({axis, min, max}) => {
            const pad = (max - min) * .06;
            chart.setScale(axis, {min: min - pad, max: max + pad});
        }));
    };
    tools.onkeydown = event => {
        if (event.key === 'Escape')
            arm(null);
    };

    return { reset, save, load, y_range, hooks: { ready, draw: render, destroy: () => { chart = null; } } };
}

export { plot_cursor_plugin, plot_cursor_controls };
