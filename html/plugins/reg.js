/*
 * Software License Agreement (MIT License)
 *
 * Author: Duke Fong <d@d-l.io>
 */

import { L, LANG } from '../utils/lang.js?v=__V__'
import { sleep, escape_html, date2num, val2hex, dat2str, dat2hex, hex2dat,
         read_file, download, readable_size, blob2dat } from '../utils/helper.js?v=__V__';
import { CDWebSocket } from '../utils/cd_ws.js?v=__V__';
import { fmt_size, reg2str, reg_fill_one, rbw_refresh, read_reg_val, str2reg, box2dat, write_reg_val,
         reg_range_err, reg_range_tip, reg_watch, reg_unwatch, reg_notify, reg_set_str, reg_not_dft,
         R_ADDR, R_LEN, R_FMT, R_SHOW, R_ID, R_DESC } from './reg_rw.js?v=__V__';
import { csa, alloc_port, save_cfg_file, show_cfg_error,
         PIN_SVG, topbar_slot, topbar_update } from '../common.js?v=__V__';


// the whole page assumes the reg list is sorted by address and has no overlap
function check_reg_list() {
    let list = csa.cfg.reg ? csa.cfg.reg.list : null;
    if (!list || !list.length) {
        show_cfg_error(L('Register list is empty.'));
        return false;
    }
    let bad = [];
    for (let i = 1; i < list.length; i++) {
        let pre = list[i-1];
        let cur = list[i];
        if (cur[R_ADDR] < pre[R_ADDR] + pre[R_LEN])
            bad.push(`${pre[R_ID]} 0x${val2hex(pre[R_ADDR])}+${pre[R_LEN]} -> ${cur[R_ID]} 0x${val2hex(cur[R_ADDR])}`);
    }
    if (bad.length)
        show_cfg_error(L('Register list is out of order, addresses must ascend without overlap: %s').replace('%s', bad.join(', ')));

    for (let reg of list) {
        let err = reg_range_err(reg);
        if (err)
            show_cfg_error(`${reg[R_ID]}: ${err}`);
    }
    return true;
}

// the value boxes one register has: a single one, or one per element of a {..} array
function reg_val_sfx(reg) {
    if (reg[R_FMT][0] != '{')
        return [reg[R_ID]];
    let count = Math.trunc(reg[R_LEN] / fmt_size(reg[R_FMT]));
    return Array.from({length: count}, (_, n) => `${reg[R_ID]}.${n}`);
}

// every element id one row owns, with `p` in front of each of them
function reg_row_keys(reg, p='') {
    let keys = [`${p}reg_row.${reg[R_ID]}`, `${p}reg_btn_r.${reg[R_ID]}`,
                `${p}reg_btn_w.${reg[R_ID]}`, `${p}reg_btn_pin.${reg[R_ID]}`];
    for (let sfx of reg_val_sfx(reg))
        keys.push(`${p}reg_dft.${sfx}`, `${p}reg.${sfx}`);
    return keys;
}

// one row of the register list. `p` prefixes every element id, so the same row can be built a
// second time as a mirror in the top bar; a mirror uses the browser's own title tooltips, the
// bar scrolls its contents and would clip the css ones.
function reg_row_html(reg, p='') {
    let dft_tip = `Default: --\nFormat: ${reg[R_FMT]}${reg_range_tip(reg)}`;
    let dft_attr = p ? `title="${escape_html(dft_tip)}"` :
                       `class="has-tooltip-arrow has-tooltip-left" data-tooltip="${escape_html(dft_tip)}"`;
    let desc = escape_html(csa.cfg.reg.trans?.[LANG]?.list?.[reg[R_ID]] || reg[R_DESC] || '');
    let name_attr = p ? `class="level-left" title="${desc}"` :
                        `class="level-left has-tooltip-arrow has-tooltip-multiline has-tooltip-right" ` +
                        `data-tooltip="${desc}"`;
    let show = reg[R_SHOW] == 0 ? '' : (reg[R_SHOW] == 1 ? 'H' : 'B');
    let sfx_list = reg_val_sfx(reg);
    
    let br = sfx_list.length > 1 ? ' <br>' : '';
    let html_input = sfx_list.map(sfx => `
                <span ${dft_attr} id="${p}reg_dft.${sfx}">
                  <input type="text" style="font-family: monospace;" id="${p}reg.${sfx}">
                </span> ${show}${br}`).join('');
    
    return `
        <div class="columns is-mobile is-gapless reg_row" id="${p}reg_row.${reg[R_ID]}">
          <div class="column reg_row_name">
            <div class="level is-mobile">
              <span ${name_attr}>${reg[R_ID]}</span>
              <span class="level-right">0x${val2hex(reg[R_ADDR])}</span>
            </div>
          </div>
          <div class="column reg_row_val">
            ${html_input}
          </div>
          <div class="column is-1 reg_btn_rw" id="${p}reg_btn_r.${reg[R_ID]}">R</div>
          <div class="column is-1 reg_btn_rw" id="${p}reg_btn_w.${reg[R_ID]}">W</div>
          <div class="column is-1 topbar_pin reg_btn_pin" id="${p}reg_btn_pin.${reg[R_ID]}"
               title="${p ? L('Take out of the top bar') : L('Keep in the top bar')}">${PIN_SVG}</div>
        </div>`;
}

// reg.seps of the config puts a title over the section of the list a register starts
function has_sep(reg) {
    return Object.hasOwn(csa.cfg.reg.seps || {}, reg[R_ID]);
}

function init_reg_list() {
    let list = [document.getElementById('reg_list0'), document.getElementById('reg_list1')];
    list[0].innerHTML = list[1].innerHTML = '';
    
    let max_line = 0; // balance left and right list
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        let reg = csa.cfg.reg.list[i];
        if (reg[R_FMT][0] == '{')
            max_line += Math.trunc(reg[R_LEN] / fmt_size(reg[R_FMT]));
        else
            max_line += 1;
    }
    
    let cur_line = 0;
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        let reg = csa.cfg.reg.list[i];
        let count = reg[R_FMT][0] == '{' ? Math.trunc(reg[R_LEN] / fmt_size(reg[R_FMT])) : 1;
        let col = list[cur_line <= max_line/2 ? 0 : 1];
        if (has_sep(reg)) {
            let title = csa.cfg.reg.trans?.[LANG]?.seps?.[reg[R_ID]] || csa.cfg.reg.seps[reg[R_ID]];
            csa.reg.elm[`reg_sep.${reg[R_ID]}`] = null;
            col.insertAdjacentHTML('beforeend',
                `<div class="reg_sep" id="reg_sep.${reg[R_ID]}">${escape_html(title)}</div>`);
        }
        for (let key of reg_row_keys(reg))
            csa.reg.elm[key] = null;
        col.insertAdjacentHTML('beforeend', reg_row_html(reg));
        cur_line += count;
    }
    
    for (let e in csa.reg.elm)
        csa.reg.elm[e] = document.getElementById(e);
    
    // a value typed into the list has to reach the mirrors of that value as well
    for (let reg of csa.cfg.reg.list) {
        for (let sfx of reg_val_sfx(reg)) {
            let elem = csa.reg.elm[`reg.${sfx}`];
            elem.oninput = () => reg_notify(elem);
            // the classes are always kept up to date, Highlight Non-Default only makes them show
            reg_watch(elem, 'reg_dft', () => {
                elem.classList.toggle('reg_not_dft', reg_not_dft(reg, sfx));
                elem.classList.toggle('reg_no_dft', csa.reg.elm[`reg_dft.${sfx}`]._dft === undefined);
            });
            reg_watch(csa.reg.elm[`reg_dft.${sfx}`], 'reg_dft', () => reg_notify(elem));
        }
    }
}

// reg.dft of the config gives the defaults of a device that cannot be asked for them: a number,
// a text the way the box shows it, or a list of either, for a {..} register one entry per box
function load_cfg_dft() {
    let cfg = csa.cfg.reg.dft;
    if (cfg == null)
        return;
    if (typeof cfg != 'object' || Array.isArray(cfg)) {
        show_cfg_error(L('reg.dft must be an object: register name -> default value.'));
        return;
    }
    // a register of any set counts, the list has only those of the set in use
    let known = [...csa.cfg.reg.list, ...mode_names().flatMap(m => own_regs(m))].map(r => r[R_ID]);
    let bad = Object.keys(cfg).filter(id => !known.includes(id));
    if (bad.length)
        show_cfg_error(L('reg.dft names registers the list does not have: %s').replace('%s', bad.join(', ')));
    for (let reg of csa.cfg.reg.list) {
        let dft = Object.hasOwn(cfg, reg[R_ID]) ? cfg[reg[R_ID]] : null;
        if (dft == null)
            continue;
        try {
            let boxes = reg[R_FMT][0] == '{' ? [dft].flat() : [dft];
            let count = reg_val_sfx(reg).length;
            if (boxes.length != count)
                throw new Error(L('expected %s values, got %s').replace('%s', count).replace('%s', boxes.length));
            let dat = new Uint8Array(reg[R_LEN]);
            boxes.forEach((box, n) => {
                let vals = [box].flat();
                let show = vals.every(v => typeof v == 'number') ? 0 : reg[R_SHOW];
                dat.set(box2dat(reg, vals.join(' '), show), n * fmt_size(reg[R_FMT]));
            });
            reg_fill_one(reg, dat, 0, true);
        } catch (err) {
            show_cfg_error(`reg.dft.${reg[R_ID]}: ${err.message || err}`);
        }
    }
}


function in_reg_rw(reg_rw, addr) { // test if in range
    for (let i = 0; i < reg_rw.length; i++) {
        if (addr >= reg_rw[i][0] && addr < reg_rw[i][0] + reg_rw[i][1])
            return i;
    }
    return null;
}

// the group set shown, one of reg.sets of the config file
function cur_mode() {
    return document.getElementById('reg_mode').value;
}

// one member of a set as the config file has it: the 'r' / 'w' groups, or the 'show' / 'hide' list
function cfg_val(mode, key) {
    return csa.cfg.reg.sets?.[mode]?.[key];
}

// the list a set picks its registers by: show names the ones it shows, hide the ones it does not;
// hide when the file has neither, so a set without one shows every register
function vis_kind(mode) {
    return cfg_val(mode, 'show') ? 'show' : 'hide';
}

// the names of the registers a set shows, from its show / hide list, and back. The list is
// written like the groups, ["first", "last"] or ["name"]; back, each run of the list is one entry
function vis_from_list(mode, list) {
    let picked = new Set();
    for (let g of list || []) {
        let i0 = reg_idx_by_name(g[0]), i1 = reg_idx_by_name(g.at(-1));
        for (let i = i0; i0 != null && i1 != null && i <= i1; i++)
            picked.add(i);
    }
    let show = vis_kind(mode) == 'show';
    return new Set(csa.cfg.reg.list.filter((r, i) => picked.has(i) == show).map(r => r[R_ID]));
}

function vis_to_list(mode, vis) {
    let show = vis_kind(mode) == 'show';
    let ret = [], prev = false;
    for (let r of csa.cfg.reg.list) {
        let hit = vis.has(r[R_ID]) == show;
        if (hit && prev)
            ret.at(-1)[1] = r[R_ID];
        else if (hit)
            ret.push([r[R_ID]]);
        prev = hit;
    }
    return ret;
}

// a set picks its registers by show or by hide, never both, and names only registers of the list:
// a group with an unknown name is dropped without a word otherwise
function check_sets() {
    let own = own_regs(csa.reg.mode);
    let file_ids = csa.cfg.reg.list.filter(r => !own.includes(r)).map(r => r[R_ID]);
    for (let m in csa.cfg.reg.sets) {
        if (cfg_val(m, 'show') && cfg_val(m, 'hide'))
            show_cfg_error(L('reg.sets.%s has both show and hide, only show is used.').replace('%s', m));
        let known = new Set([...file_ids, ...own_regs(m).map(r => r[R_ID])]);
        for (let key of ['show', 'hide', 'r', 'w']) {
            let v = cfg_val(m, key);
            let bad = (Array.isArray(v) ? v.flat() : []).filter(id => !known.has(id));
            if (bad.length)
                show_cfg_error(L('reg.sets.%s names registers the list does not have: %s')
                               .replace('%s', `${m}.${key}`).replace('%s', bad.join(', ')));
        }
    }
}

// a member of a set as the page would write the file's back: a show / hide list as runs in list
// order, so that a hand written one split or ordered otherwise does not count as edited
function cfg_norm(mode, key) {
    let v = cfg_val(mode, key) || [];
    return key == 'r' || key == 'w' ? v : vis_to_list(mode, vis_from_list(mode, v));
}

// every set, in the order the config file names it (the json5 parser, msgpack and the js object
// all keep that order); the first is the default, a file without sets gets an empty one
function mode_names() {
    let names = Object.keys(csa.cfg.reg.sets || {});
    return names.length ? names : ['default'];
}

// the registers a set brings of its own, its "list": the page runs on the reg list with those of
// the set in use merged in, so a switch to or from such a set reloads the page
function own_regs(mode) {
    return cfg_val(mode, 'list') || [];
}

function needs_reload(mode) {
    return mode != csa.reg.mode && (own_regs(mode).length || own_regs(csa.reg.mode).length) > 0;
}

// the set the page starts with, and its registers put in place by address
async function use_set_regs() {
    let names = mode_names();
    let saved = await csa.db.get('tmp', `${csa.arg.name}/reg.set`);
    csa.reg.mode = names.includes(saved) ? saved : names[0];
    let list = [...csa.cfg.reg.list];
    for (let r of own_regs(csa.reg.mode)) {
        let i = list.findIndex(x => x[R_ADDR] > r[R_ADDR]);
        list.splice(i < 0 ? list.length : i, 0, r);
    }
    csa.cfg.reg.list = list;
}

// this browser's edits, shaped like reg.sets of the config file, with only the sides that differ
async function local_sets() {
    return await csa.db.get('tmp', `${csa.arg.name}/reg.sets`) ?? {};
}

// a set in effect, [r, w, the names it shows]: this browser's edited copy of each member, else
// the config file's
async function mode_groups(mode) {
    let loc = (await local_sets())[mode] ?? {};
    let k = vis_kind(mode);
    return [loc.r ?? cfg_val(mode, 'r'), loc.w ?? cfg_val(mode, 'w'),
            vis_from_list(mode, loc[k] ?? cfg_val(mode, k))];
}

// offer the default set plus every other one that has a group or shows a register, keeping the
// page's choice when it is still there; with only the default left there is nothing to choose,
// so the select is locked. `keep` is offered in any case: a set the api has just given groups
// to, without saving them
async function update_mode_select(keep=null) {
    let sel = document.getElementById('reg_mode');
    let all = mode_names();
    let names = [];
    for (let m of all) {
        let [r, w, vis] = await mode_groups(m);
        if (m == all[0] || m == keep || r?.length || w?.length || vis.size || own_regs(m).length)
            names.push(m);
    }
    sel.innerHTML = names.map(m => `<option value="${escape_html(m)}">${escape_html(m)}</option>`).join('');
    sel.value = names.includes(csa.reg.mode) ? csa.reg.mode : names[0];
    if (needs_reload(sel.value)) {  // the set in use is gone, e.g. emptied by an edit, and the list is not its
        await csa.db.set('tmp', `${csa.arg.name}/reg.set`, sel.value);
        location.reload();
    }
    csa.reg.mode = sel.value;
    sel.disabled = names.length < 2;
    sel.title = names.length < 2 ? L('No other register group set to choose') : '';
}

// a register is in the set in use when the set shows it, or a group covers it: a hidden one in a
// group would have its unseen value written along
function reg_in_set(reg) {
    return csa.reg.vis.has(reg[R_ID]) || in_reg_rw(csa.reg.reg_r, reg[R_ADDR]) != null ||
           in_reg_rw(csa.reg.reg_w, reg[R_ADDR]) != null;
}

// while editing, Show Hidden lists the rest as well, greyed, so one can be shown again
function list_hidden() {
    return in_button_edit() && document.getElementById('show_hidden').checked;
}

// the rows of the set in use, split over the two columns again the way init_reg_list() does it
function layout_reg_rows() {
    let list = [document.getElementById('reg_list0'), document.getElementById('reg_list1')];
    let rows = [], sep = null;
    for (let reg of csa.cfg.reg.list) {
        let in_set = reg_in_set(reg);
        if (has_sep(reg))
            rows.push(sep = { elm: csa.reg.elm[`reg_sep.${reg[R_ID]}`], in_set: false, lines: 1, sep: true });
        if (sep && in_set)
            sep.in_set = true;  // a title is in the set while a register under it is
        rows.push({
            elm: csa.reg.elm[`reg_row.${reg[R_ID]}`],
            in_set,
            lines: reg[R_FMT][0] == '{' ? Math.trunc(reg[R_LEN] / fmt_size(reg[R_FMT])) : 1
        });
    }
    for (let r of rows)
        r.show = r.in_set || list_hidden();
    let max_line = rows.reduce((n, r) => n + (r.show ? r.lines : 0), 0);
    let cur_line = 0;
    for (let r of rows) {
        r.elm.style.display = r.show ? '' : 'none';
        r.elm.classList.toggle('reg_hidden', !r.in_set);
        // a title goes to the column of the row under it, never alone at the bottom of the first
        let at = r.sep ? cur_line + r.lines : cur_line;
        list[at <= max_line/2 ? 0 : 1].appendChild(r.elm);
        if (r.show)
            cur_line += r.lines;
    }
}

function update_reg_rw_btn(rw='r') {
    let reg_rw = rw == 'r' ? csa.reg.reg_r : csa.reg.reg_w;
    csa.reg.reg_rbw = []; // clean read-before-write buffer
    if (rw == 'r')
        csa.reg.reg_dft_r = []; // the default read flags are per group index too
    let editing = !!csa.reg.editing;
    let sel = editing ? csa.reg.sel[rw] : null;
    
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        let reg_pre = null;
        let reg_next = null;
        let btn_pre = null;
        let btn_next = null;
        let rw_idx_pre = null;
        let rw_idx_next = null;
        let reg = csa.cfg.reg.list[i];
        let btn = csa.reg.elm[`reg_btn_${rw}.${reg[R_ID]}`];
        let rw_idx = in_reg_rw(reg_rw, reg[R_ADDR]);
        if (i > 0) {
            reg_pre = csa.cfg.reg.list[i-1];
            btn_pre = csa.reg.elm[`reg_btn_${rw}.${reg_pre[R_ID]}`];
            rw_idx_pre = in_reg_rw(reg_rw, reg_pre[R_ADDR]);
        }
        if (i < csa.cfg.reg.list.length - 1) {
            reg_next = csa.cfg.reg.list[i+1];
            btn_next = csa.reg.elm[`reg_btn_${rw}.${reg_next[R_ID]}`];
            rw_idx_next = in_reg_rw(reg_rw, reg_next[R_ADDR]);
        }
        
        let color = rw == 'r' ? '#D5F5E3' : '#D6EAF8';
        btn.style['border-radius'] = '';
        btn.style['border-width'] = '';
        btn.style['background'] = '';
        btn.style['margin-top'] = '';
        btn.style['margin-bottom'] = '';
        btn.onclick = null;
        btn.style.color = '';
        if (rw == 'w') {
            for (let sfx of reg_val_sfx(reg))
                csa.reg.elm[`reg.${sfx}`].onkeydown = null;
        }
        if (editing) { // the button picks its register for the edit bar; the colours still show the groups
            let addr = reg[R_ADDR];
            btn.style.color = sel.has(addr) ? 'yellow' : '';
            btn.onclick = () => {
                sel.has(addr) ? sel.delete(addr) : sel.add(addr);
                btn.style.color = sel.has(addr) ? 'yellow' : '';
            };
        }
        
        if (rw_idx != null) {
            btn.style['background'] = color;

            if (editing) {
                // the buttons pick, they do not read or write
            } else if (rw == 'w') {
                if (reg[R_FMT][0] == '{') {
                    for (let n = 0; n < Math.trunc(reg[R_LEN] / fmt_size(reg[R_FMT])); n++) {
                        csa.reg.elm[`reg.${reg[R_ID]}.${n}`].onkeydown = async (event) => {
                            if (event.keyCode == 13) // enter key
                                await write_reg_val(rw_idx);
                        };
                    }
                } else {
                    csa.reg.elm[`reg.${reg[R_ID]}`].onkeydown = async (event) => {
                        if (event.keyCode == 13)
                            await write_reg_val(rw_idx);
                    };
                }
                btn.onclick = async () => await write_reg_val(rw_idx);
            } else {
                btn.onclick = async () => { await read_reg_val(rw_idx); };
            }

            // the list shows every register there is, so an edge is either the end of the
            // group or a join to the row next to it, never open
            set_rw_btn_style(btn, rw_idx == rw_idx_pre ? 'join' : 'end',
                                  rw_idx == rw_idx_next ? 'join' : 'end',
                             reg_pre, reg, reg_next);
        }
    }
}

// How one R / W button is drawn between the registers above and below it in the list. Each of
// its two edges is one of:
//   'end'   the group ends here, so that side of the button is closed off
//   'join'  the same group carries on into the row right next to it, and the two become one bar
//   'open'  the same group carries on, but into a register this list is not showing. The side
//           is drawn exactly as a join would draw it, only nothing is glued to it: a register
//           on its own in the top bar then looks the way it does down in the register list,
//           open above and below, instead of reading as a group of its own.
// `reg_pre` / `reg_next` are the neighbours in the register list, whatever is on screen: an
// address gap to one of them keeps that corner rounded, which is what shows the gap as a notch.
function set_rw_btn_style(btn, edge_pre, edge_next, reg_pre, reg, reg_next) {
    let disconn_pre = !(reg_pre && reg_pre[R_ADDR] + reg_pre[R_LEN] == reg[R_ADDR]);
    let disconn_next = !(reg_next && reg[R_ADDR] + reg[R_LEN] == reg_next[R_ADDR]);
    let round_pre = edge_pre == 'end' || disconn_pre;
    let round_next = edge_next == 'end' || disconn_next;
    
    if (edge_pre == 'join')
        btn.style['margin-top'] = '0';
    if (edge_next == 'join')
        btn.style['margin-bottom'] = '0';
    btn.style['border-width'] = `${edge_pre == 'end' ? '0.1px' : '0'} 0.1px ` +
                                `${edge_next == 'end' ? '0.1px' : '0'} 0.1px`;
    btn.style['border-radius'] = round_pre ? (round_next ? '6px' : '6px 6px 0 0')
                                           : (round_next ? '0 0 6px 6px' : '0');
}


// reg_rw <--> reg_cfg

function reg_idx_by_name(name) {
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        let r = csa.cfg.reg.list[i];
        if (r[R_ID] == name)
            return i;
    }
    return null;
}

function get_reg_idx_range(addr, len) {
    let start_idx = null;
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        let r = csa.cfg.reg.list[i];
        if (start_idx == null && r[R_ADDR] == addr)
                start_idx = i;
        if (start_idx != null && addr + len == r[R_ADDR] + r[R_LEN])
                return [start_idx, i];
    }
    return null;
}

function reg_cfg2reg_rw(list) {
    let reg_rw = [];
    if (!list)
        return reg_rw;
    for (let i = 0; i < list.length; i++) {
        let idx0 = reg_idx_by_name(list[i][0]);
        let idx1 = reg_idx_by_name(list[i][1]);
        if (idx0 == null)
            continue;
        if (idx1 == null)
            idx1 = idx0;
        let r0 = csa.cfg.reg.list[idx0];
        let r1 = csa.cfg.reg.list[idx1];
        if (idx0 == idx1) {
            reg_rw.push([r0[R_ADDR], r0[R_LEN]]);
        } else {
            reg_rw.push([r0[R_ADDR], r1[R_ADDR] - r0[R_ADDR] + r1[R_LEN]]);
        }
    }
    return reg_rw;
}

function reg_rw2reg_cfg(list) {
    let reg_str = [];
    let start = null;
    
    for (let i = 0; i < list.length; i++) {
        let idx_range = get_reg_idx_range(list[i][0], list[i][1]);
        if (idx_range == null)
            continue;
        let r0 = csa.cfg.reg.list[idx_range[0]];
        let r1 = csa.cfg.reg.list[idx_range[1]];
        if (r0[R_ID] != r1[R_ID])
            reg_str.push([r0[R_ID], r1[R_ID]]);
        else
            reg_str.push([r0[R_ID]]);
    }
    return reg_str;
}


// ---- Button Edit ------------------------------------------------------------------------
// The groups are the data: [addr, len] per group in address order, csa.reg.reg_r / reg_w. While
// editing there is also the set of picked buttons per side, csa.reg.sel. Every button of the edit
// bar transforms that data and the list is drawn from it again by update_reg_rw_btn(); nothing is
// read back from what is on screen.

function in_button_edit() {
    return !!csa.reg.editing;
}

// the groups of one side as a mark per register of the list: `on` when a group covers it, `join`
// when the register after it in the list is in the same group. A group is a contiguous stretch
// of the list, so the two are the whole shape of it
function groups_to_marks(groups) {
    let list = csa.cfg.reg.list;
    return list.map((reg, i) => {
        let g = in_reg_rw(groups, reg[R_ADDR]);
        return { on: g != null,
                 join: g != null && i + 1 < list.length && in_reg_rw(groups, list[i+1][R_ADDR]) === g };
    });
}

function marks_to_groups(marks) {
    let list = csa.cfg.reg.list;
    let groups = [];
    let start = null;
    for (let i = 0; i < list.length; i++) {
        if (!marks[i].on)
            continue;
        start ??= list[i][R_ADDR];
        if (!(marks[i].join && i + 1 < list.length && marks[i+1].on)) {
            groups.push([start, list[i][R_ADDR] + list[i][R_LEN] - start]);
            start = null;
        }
    }
    return groups;
}

// one button of the edit bar over the picked registers: enable or disable a register, or group /
// ungroup it with the next one in the list, when that one is picked and enabled as well. A
// disabled register is cut loose from both of its neighbours
function edit_marks(marks, sel, op) {
    let list = csa.cfg.reg.list;
    let picked = i => i < list.length && sel.has(list[i][R_ADDR]);
    for (let i = 0; i < list.length; i++) {
        if (!picked(i))
            continue;
        if (op == 'enable') {
            marks[i].on = true;
        } else if (op == 'disable') {
            marks[i].on = marks[i].join = false;
            if (i > 0)
                marks[i-1].join = false;
        } else if (picked(i + 1) && marks[i].on && marks[i+1].on) {
            marks[i].join = op == 'group';
        }
    }
    return marks;
}

// run the edit bar's buttons over the picked registers of both sides, then drop the pick. Show
// and hide take a register picked on either side, and hiding one takes it out of its groups;
// enabling one shows it, so it stays in view, and out of use, once it is disabled again
function edit_apply(ops) {
    let both = new Set([...csa.reg.sel.r, ...csa.reg.sel.w]);
    for (let reg of csa.cfg.reg.list) {
        if (!both.has(reg[R_ADDR]))
            continue;
        if (ops.includes('hide'))
            csa.reg.vis.delete(reg[R_ID]);
        else if (ops.includes('show') || ops.includes('enable'))
            csa.reg.vis.add(reg[R_ID]);
    }
    for (let rw of ['r', 'w']) {
        let marks = groups_to_marks(rw == 'r' ? csa.reg.reg_r : csa.reg.reg_w);
        for (let op of ops) {
            if (op == 'hide')
                edit_marks(marks, both, 'disable');
            else if (op != 'show')
                edit_marks(marks, csa.reg.sel[rw], op);
        }
        csa.reg[rw == 'r' ? 'reg_r' : 'reg_w'] = marks_to_groups(marks);
        csa.reg.sel[rw].clear();
        update_reg_rw_btn(rw);
    }
    layout_reg_rows();
}

// pick every register listed on both sides, or none
function edit_select(all) {
    let listed = csa.cfg.reg.list.filter(r => list_hidden() || reg_in_set(r));
    for (let rw of ['r', 'w']) {
        csa.reg.sel[rw] = new Set(all ? listed.map(r => r[R_ADDR]) : []);
        update_reg_rw_btn(rw);
    }
}

function render_edit_bar() {
    document.getElementById('button_edit').style.background = csa.reg.editing ? 'yellow' : '';
    document.getElementById('button_subs').style.display = csa.reg.editing ? 'inline' : 'none';
}

async function button_edit() {
    if (!csa.reg.editing) {
        csa.reg.editing = true;
        csa.reg.sel = { r: new Set(), w: new Set() };
        document.getElementById('show_hidden').checked = false;
        render_edit_bar();
        layout_reg_rows();
        build_pin_bar();    // the bar steps aside, its R / W would mean something else now
        update_reg_rw_btn('r');
        update_reg_rw_btn('w');
    } else {
        csa.reg.editing = false;
        render_edit_bar();
        // save to idb, only what differs from the config file
        let mode = cur_mode();
        for (let [key, val] of mode_vals(mode)) {
            await save_reg_db(mode, key, val);
            console.log(`new sets.${mode}.${key} values:`, JSON.stringify(val));
        }
        // the edit may have emptied a set, or Load Default refilled one
        await update_mode_select();
        await init_reg_rw();
    }
}

// back to the config file for the set being edited, the other sets keep their local edits; the
// pins are shared by all sets and go back as well
async function button_def() {
    let mode = cur_mode();
    let k = vis_kind(mode);
    csa.reg.reg_r = reg_cfg2reg_rw(cfg_val(mode, 'r'));
    csa.reg.reg_w = reg_cfg2reg_rw(cfg_val(mode, 'w'));
    csa.reg.vis = vis_from_list(mode, cfg_val(mode, k));
    for (let key of ['r', 'w', k])
        await save_reg_db(mode, key, null);
    await csa.db.set('tmp', `${csa.arg.name}/reg.pin`, null);
    await load_pin();   // the bar itself is back once the edit is done
    edit_select(false);
    layout_reg_rows();
    alert(L('Load default succeeded.'));
}

// the set in use as the page runs it, written the way the config file writes it
function mode_vals(mode) {
    return [['r', reg_rw2reg_cfg(csa.reg.reg_r)], ['w', reg_rw2reg_cfg(csa.reg.reg_w)],
            [vis_kind(mode), vis_to_list(mode, csa.reg.vis)]];
}

// keep one member of a set in this browser; null, or the same as the file has, drops it
async function save_reg_db(mode, key, val) {
    let sets = await local_sets();
    let s = sets[mode] ??= {};
    if (val == null || JSON.stringify(val) == JSON.stringify(cfg_norm(mode, key)))
        delete s[key];
    else
        s[key] = val;
    delete s[vis_kind(mode) == 'show' ? 'hide' : 'show'];   // left from before the file changed kind
    if (!Object.keys(s).length)
        delete sets[mode];
    await csa.db.set('tmp', `${csa.arg.name}/reg.sets`, sets);
}

// push the button groups of the set in use back into the json5 config file, so they become the
// default for every browser instead of only this one; like Load Default, the other sets are left alone
async function reg_save_file() {
    let mode = cur_mode();
    let vals = mode_vals(mode).filter(([key, v]) => JSON.stringify(v) != JSON.stringify(cfg_norm(mode, key)))
                              .map(([key, v]) => ({ path: ['reg', 'sets', mode, key], val: v }));
    if (!vals.length) {
        alert(L('The config file already matches, nothing to save.'));
        return;
    }
    if (!confirm(L('Write the button groups into %s?').replace('%s', csa.arg.cfg)))
        return;
    let btn = document.getElementById('save_reg_file');
    btn.disabled = true;
    try {
        await save_cfg_file(vals);
        for (let v of vals) { // the file is the default now, drop the local copy
            let key = v.path[3];
            ((csa.cfg.reg.sets ??= {})[mode] ??= {})[key] = v.val;
            await save_reg_db(mode, key, null);
        }
        alert(L('Saved to %s, the previous version is kept as a .bak file.')
              .replace('%s', csa.arg.cfg));
    } catch (err) {
        alert(`${err.message || err}`);
    } finally {
        btn.disabled = false;
    }
}

// ---- the external api ------------------------------------------------------------------

// groups sent through the api, written the way the config file writes them: [first, last] or
// [name], whole registers only. The page never builds a bad one, so check them all here; they
// come back as [addr, len] in address order.
function groups_parse(list, rw) {
    if (!Array.isArray(list))
        throw new Error(`${rw} must be a list of groups: [["first", "last"], ["name"], ...]`);
    let ret = [];
    for (let g of list) {
        if (!Array.isArray(g) || g.length < 1 || g.length > 2 || g.some(n => typeof n != 'string'))
            throw new Error(`${rw}: a group is ["first", "last"] or ["name"], not ${JSON.stringify(g)}`);
        let idx = g.map(reg_idx_by_name);
        for (let n = 0; n < g.length; n++) {
            if (idx[n] != null)
                continue;
            let m = g[n].match(/^(.+)\.\d+$/); // an element of a {} register, as the reg api names it
            throw new Error(`${rw}: unknown reg: ${g[n]}` + (m && reg_idx_by_name(m[1]) != null ?
                            `, a group takes the whole register: ${m[1]}` : ''));
        }
        if (idx.at(-1) < idx[0])
            throw new Error(`${rw}: ${g[1]} comes before ${g[0]} in the reg list`);
        let r0 = csa.cfg.reg.list[idx[0]];
        let r1 = csa.cfg.reg.list[idx.at(-1)];
        ret.push({ g, addr: r0[R_ADDR], len: r1[R_ADDR] + r1[R_LEN] - r0[R_ADDR] });
    }
    ret.sort((a, b) => a.addr - b.addr);
    for (let i = 1; i < ret.length; i++) {
        if (ret[i].addr < ret[i-1].addr + ret[i-1].len)
            throw new Error(`${rw}: groups overlap: ${JSON.stringify(ret[i-1].g)} and ${JSON.stringify(ret[i].g)}`);
    }
    return ret.map(x => [x.addr, x.len]);
}

function check_mode(mode) {
    let names = mode_names();
    if (!names.includes(mode))
        throw new Error(`unknown group set: ${mode}, the config file has: ${names.join(', ')}`);
    return names;
}

// the groups of a set, as the config file writes them. For the set in use that is what the page
// runs on right now, which the api may have changed without saving it.
async function groups_get(mode=null) {
    mode ??= cur_mode();
    let names = check_mode(mode);
    let r = csa.reg.reg_r, w = csa.reg.reg_w;
    if (mode != cur_mode() && own_regs(mode).length)
        throw new Error(`set ${mode} brings registers of its own, its groups are known only while it is in use`);
    if (mode != cur_mode())
        [r, w] = (await mode_groups(mode)).slice(0, 2).map(reg_cfg2reg_rw);
    return { set: mode, sets: names, r: reg_rw2reg_cfg(r), w: reg_rw2reg_cfg(w) };
}

// Button Edit for the api: switch the set in use to a.set, and give it the groups a.r / a.w. A
// side left out stays as it is, null puts back the config file's. Nothing is kept unless a.save,
// a reload goes back to what the user had; with a.save the set in use and both of its sides are
// kept the way Button Edit keeps them, only what differs from the config file.
async function groups_set(a) {
    if (in_button_edit())
        throw new Error('the groups are being edited on the page (Button Edit is on), try again once that is done');
    let mode = a.set ?? cur_mode();
    check_mode(mode);
    if (needs_reload(mode))
        throw new Error(`a switch to or from a set with registers of its own reloads the page, pick ${mode} in the drop-down`);
    let [r0, w0, vis] = mode == cur_mode() ? [csa.reg.reg_r, csa.reg.reg_w, csa.reg.vis] :
                                             (await mode_groups(mode)).map((v, i) => i < 2 ? reg_cfg2reg_rw(v) : v);
    let [reg_r, reg_w] = ['r', 'w'].map((rw, i) =>  // all checked before anything changes
            a[rw] === undefined ? [r0, w0][i] :
            a[rw] === null ? reg_cfg2reg_rw(cfg_val(mode, rw)) : groups_parse(a[rw], rw));

    csa.reg.mode = mode;
    csa.reg.reg_r = reg_r;
    csa.reg.reg_w = reg_w;
    csa.reg.vis = vis;
    if (a.save) {
        await csa.db.set('tmp', `${csa.arg.name}/reg.set`, mode);
        await save_reg_db(mode, 'r', reg_rw2reg_cfg(reg_r));
        await save_reg_db(mode, 'w', reg_rw2reg_cfg(reg_w));
    }
    await update_mode_select(mode);
    update_reg_rw_btn('r');
    update_reg_rw_btn('w');
    layout_reg_rows();
    build_pin_bar();
    return await groups_get(mode);
}

// ---- the top bar ----------------------------------------------------------------------

// the pinned registers in address order, split into runs of registers that sit next to each
// other in the list: a run is drawn as one column, so a group reads up in the bar exactly as
// it does in the list below. Two pinned registers with an unpinned one between them start
// separate runs, or the bar would draw a group with one of its members silently missing.
function pin_runs() {
    let runs = [];
    for (let i = 0; i < csa.cfg.reg.list.length; i++) {
        if (!csa.reg.pin.ids.includes(csa.cfg.reg.list[i][R_ID]))
            continue;
        let last = runs[runs.length - 1];
        if (last && last[last.length - 1] == i - 1)
            last.push(i);
        else
            runs.push([i]);
    }
    return runs;
}

// tie one mirror row to the row of the same register in the list: the list keeps the only
// copy of every value, the mirror only shows it and hands typing straight back
function bind_pin_row(idx, in_run_pre, in_run_next) {
    let reg = csa.cfg.reg.list[idx];
    let id = reg[R_ID];
    let pin = csa.reg.pin.elm;
    // a run is a stretch of the list, so a neighbour it shows is the list neighbour itself
    let reg_pre = idx > 0 ? csa.cfg.reg.list[idx-1] : null;
    let reg_next = idx < csa.cfg.reg.list.length - 1 ? csa.cfg.reg.list[idx+1] : null;
    
    for (let sfx of reg_val_sfx(reg)) {
        let src = csa.reg.elm[`reg.${sfx}`];
        let dst = pin[`pin_reg.${sfx}`];
        reg_watch(src, 'reg_pin', (e) => {
            dst.value = e.value;
            dst.style.background = e.style.background;
            dst.className = e.className;
        }, dst);
        dst.oninput = () => {
            src.value = dst.value;
            reg_notify(src, 'reg_pin');
            dst.className = src.className;
        };
        dst.onkeydown = (evt) => src.onkeydown?.(evt);   // enter writes, as it does in the list
        
        let src_dft = csa.reg.elm[`reg_dft.${sfx}`];
        let dst_dft = pin[`pin_reg_dft.${sfx}`];
        reg_watch(src_dft, 'reg_pin', (e) => { dst_dft.title = e.getAttribute('data-tooltip') || ''; });
    }
    
    // the buttons do whatever the list row's buttons do at that moment, group and all, so
    // there is never a second idea of what R or W means for this register
    for (let rw of ['r', 'w']) {
        let btn = pin[`pin_reg_btn_${rw}.${id}`];
        let src_btn = csa.reg.elm[`reg_btn_${rw}.${id}`];
        btn.onclick = () => src_btn.onclick?.();
        
        let reg_rw = rw == 'r' ? csa.reg.reg_r : csa.reg.reg_w;
        let rw_idx = reg_rw ? in_reg_rw(reg_rw, reg[R_ADDR]) : null;
        if (rw_idx == null)     // not in a group of the set in use, same dead button as below
            continue;
        btn.style['background'] = rw == 'r' ? '#D5F5E3' : '#D6EAF8';
        // same edges as the list row has, except that an edge whose register the bar is not
        // showing is left open instead of glued to it
        let same = (r) => r != null && in_reg_rw(reg_rw, r[R_ADDR]) === rw_idx;
        set_rw_btn_style(btn,
                !same(reg_pre) ? 'end' : (in_run_pre ? 'join' : 'open'),
                !same(reg_next) ? 'end' : (in_run_next ? 'join' : 'open'),
                reg_pre, reg, reg_next);
    }
    
    pin[`pin_reg_btn_pin.${id}`].onclick = () => toggle_pin(id);
}

function build_pin_bar() {
    if (!csa.reg.pin.slot)
        return;
    reg_unwatch('reg_pin');
    csa.reg.pin.slot.innerHTML = '';
    csa.reg.pin.elm = {};
    // while the groups are being edited the R / W buttons mean something else entirely
    let runs = in_button_edit() ? [] : pin_runs();
    
    for (let run of runs) {
        let div = document.createElement('div');
        div.className = 'reg_pin_cluster';
        for (let i of run)
            div.insertAdjacentHTML('beforeend', reg_row_html(csa.cfg.reg.list[i], 'pin_'));
        csa.reg.pin.slot.appendChild(div);
        for (let i of run) {
            for (let key of reg_row_keys(csa.cfg.reg.list[i], 'pin_'))
                csa.reg.pin.elm[key] = document.getElementById(key);
        }
    }
    for (let run of runs) {
        for (let n = 0; n < run.length; n++)
            bind_pin_row(run[n], n > 0, n < run.length - 1);
    }
    topbar_update();    // the strip has to be on screen before a name can be measured
    fit_pin_names();
}

// Each run is a grid of its own, so left alone each is only as wide as its own longest name and
// the runs do not line up once the bar wraps onto a second line. Measuring the widest name of
// the whole bar and handing it to every run makes them all the same width, and equally wide
// items in a wrapping row line up column for column by themselves.
function fit_pin_names() {
    let slot = csa.reg.pin.slot;
    slot.style.removeProperty('--pin_name');    // back to each run's own width to measure
    let w = 0;
    for (let e of slot.getElementsByClassName('reg_row_name'))
        w = Math.max(w, e.getBoundingClientRect().width);
    if (w)      // 0 before the page is laid out, leave each run its own width until then
        slot.style.setProperty('--pin_name', `${Math.ceil(w)}px`);
}

function update_pin_btns() {
    for (let reg of csa.cfg.reg.list) {
        csa.reg.elm[`reg_btn_pin.${reg[R_ID]}`]
                .classList.toggle('is-pinned', csa.reg.pin.ids.includes(reg[R_ID]));
    }
}

async function toggle_pin(id) {
    let i = csa.reg.pin.ids.indexOf(id);
    if (i < 0)
        csa.reg.pin.ids.push(id);
    else
        csa.reg.pin.ids.splice(i, 1);
    await csa.db.set('tmp', `${csa.arg.name}/reg.pin`, csa.reg.pin.ids);
    update_pin_btns();
    build_pin_bar();
}

// the bar is this browser's own, the config file only says which registers start out in it
async function load_pin() {
    let ids = await csa.db.get('tmp', `${csa.arg.name}/reg.pin`) ?? csa.cfg.reg.pin ?? [];
    if (!Array.isArray(ids)) {
        show_cfg_error(L('reg.pin must be a list of register names.'));
        ids = [];
    }
    csa.reg.pin.ids = ids.filter(id => reg_idx_by_name(id) != null);
    update_pin_btns();
}

async function init_pin() {
    csa.reg.pin.slot = await topbar_slot('reg');
    for (let reg of csa.cfg.reg.list)
        csa.reg.elm[`reg_btn_pin.${reg[R_ID]}`].onclick = () => toggle_pin(reg[R_ID]);
    await load_pin();
}


// the drop-down picked another set: not while the groups are edited, the edit would be lost;
// one that changes the reg list reloads the page, which must not break an upgrade off
async function mode_change() {
    let reload = needs_reload(cur_mode());
    let busy = in_button_edit() ? L('The button groups are being edited (Button Edit is on), finish that first.') :
               reload && csa.iap && !csa.iap.stop ? L('An upgrade is running, switch the set once it is done.') : null;
    if (busy) {
        document.getElementById('reg_mode').value = csa.reg.mode;
        alert(busy);
        return;
    }
    csa.reg.mode = cur_mode();
    await csa.db.set('tmp', `${csa.arg.name}/reg.set`, csa.reg.mode);
    if (reload)
        return location.reload();
    await update_mode_select();     // drops a set the api filled without saving it
    await init_reg_rw();
}

async function init_reg_rw() {
    let [reg_r, reg_w, vis] = await mode_groups(cur_mode());
    console.log(`init reg ${cur_mode()} groups:`, reg_r, reg_w);
    csa.reg.reg_r = reg_cfg2reg_rw(reg_r);
    csa.reg.reg_w = reg_cfg2reg_rw(reg_w);
    csa.reg.vis = vis;
    update_reg_rw_btn('r');
    update_reg_rw_btn('w');
    layout_reg_rows();
    build_pin_bar();
}


let read_timer = null;
let read_running = false;
async function period_read() {
    clearTimeout(read_timer);
    read_timer = null;
    if (csa.iap && !csa.iap.stop)   // no reads while upgrading, see stop_period_read()
        document.getElementById('keep_read').checked = false;
    if (!document.getElementById('keep_read').checked) {
        return;
    }
    if (read_running)
        return; // the pending round will schedule the next one if still enabled
    read_running = true;
    let ms = 200;
    try {
        await document.getElementById('dev_read_all').onclick();
        // Keep the last good period when the box is empty or invalid.
        ms = Number(document.getElementById('read_period').value);
        if (!Number.isFinite(ms) || ms <= 0)
            ms = Number(await csa.db.get('tmp', `${csa.arg.name}/reg.read_period`));
    } catch (err) { // one bad round must not end the periodic read for good
        console.error('period read:', err);
    } finally {
        read_running = false;
        if (document.getElementById('keep_read').checked)
            read_timer = setTimeout(period_read, Number.isFinite(ms) && ms > 0 ? ms : 200);
    }
}


// iap calls it before it starts: the reads going on alongside made upgrades fail
async function stop_period_read() {
    let keep_read = document.getElementById('keep_read');
    if (keep_read)
        keep_read.checked = false;
    clearTimeout(read_timer);
    read_timer = null;
    while (read_running)    // let the round in flight finish first
        await sleep(10);
}


async function init_reg() {
    csa.reg = {
        reg_r: null,
        reg_w: null,
        reg_dft_r: [],  // first read flag
        reg_rbw: [],    // read before write data
        elm: {},        // cache dom elements
        editing: false, // Button Edit is on
        sel: { r: new Set(), w: new Set() },    // the picked buttons of each side while editing
        vis: new Set(),                         // the names the set in use shows, see mode_groups()
        pin: { ids: [], elm: {}, slot: null }   // the rows mirrored in the top bar
    };
    csa.plugins.push('reg');
    
    csa.reg.xfer_socks = [];    // two ports for the register transfers, see reg_xfer()
    for (let n = 0; n < 2; n++) {
        let port = await alloc_port();
        console.log(`init_reg, alloc port: ${port}`);
        csa.reg.xfer_socks.push(new CDWebSocket(csa.ws_ns, port));
    }
    
    let html = `
        <div class="container">
            <h2 class="title is-size-4"><span>${L('Regs')}</span></h2>
        
            <div class="is-inline-flex" style="align-items: center; gap: 0.3rem; margin: 5px 0; flex-wrap: wrap;">
                <button class="button is-small" id="dev_read_all">${L('Read All')}</button>
                <button class="button is-small" id="dev_write_all">${L('Write All')}</button>
                |
                <span class="select is-small"><select id="reg_mode"></select></span>
                <label class="checkbox"><input type="checkbox" id="keep_read"> <span>${L('Read per')}</span></label>
                <input type="text" size="5" placeholder="200" id="read_period" value="200"> ms
                |
                <label class="checkbox"><input type="checkbox" id="mark_dft"> <span>${L('Highlight Non-Default')}</span></label>
                |
                <button class="button is-small" id="button_edit">${L('Button Edit')}</button>
                <div id="button_subs" style="display: none;">
                <button class="button is-small" id="group_on">${L('Enable')} & ${L('Group')}</button>
                <button class="button is-small" id="group_off">${L('Ungroup')}</button>
                <button class="button is-small" id="enable_on">${L('Enable')}</button>
                <button class="button is-small" id="enable_off">${L('Disable')}</button>
                <button class="button is-small" id="vis_on">${L('Show')}</button>
                <button class="button is-small" id="vis_off">${L('Hide')}</button>
                <label class="checkbox"><input type="checkbox" id="show_hidden"> <span>${L('Show Hidden')}</span></label>
                <button class="button is-small" id="button_all">${L('Select All')}</button>
                <button class="button is-small" id="button_def">${L('Load Default')}</button>
                <button class="button is-small" id="save_reg_file">${L('Update Config File')}</button>
                </div>
            </div>
        
            <div class="content">
                <div class="columns">
                  <div class="column" id="reg_list0"></div>
                  <div class="column" id="reg_list1"></div>
                </div>
            </div>
        </div>
        <br>
    `;
    document.getElementsByTagName('section')[0].insertAdjacentHTML('beforeend', html);

    // the group set (the first one by default) and the read period are remembered per device
    // page, the read switch itself always starts off
    if (csa.cfg.reg?.list?.length)
        await use_set_regs();
    if (!check_reg_list())  // nothing to build a list from, the banner says so
        return;
    check_sets();
    init_reg_list();
    load_cfg_dft();
    await init_pin();
    document.getElementById('read_period').value =
            await csa.db.get('tmp', `${csa.arg.name}/reg.read_period`) || '200';
    let mark_dft = document.getElementById('mark_dft');
    mark_dft.checked = !!await csa.db.get('tmp', `${csa.arg.name}/reg.mark_dft`);
    document.body.classList.toggle('mark_dft', mark_dft.checked);
    mark_dft.onchange = async () => {
        document.body.classList.toggle('mark_dft', mark_dft.checked);
        await csa.db.set('tmp', `${csa.arg.name}/reg.mark_dft`, mark_dft.checked);
    };
    await update_mode_select();
    await init_reg_rw();
    
    document.getElementById(`button_edit`).onclick = button_edit;
    document.getElementById(`group_on`).onclick = () => edit_apply(['enable', 'group']);
    document.getElementById(`group_off`).onclick = () => edit_apply(['ungroup']);
    document.getElementById(`enable_on`).onclick = () => edit_apply(['enable']);
    document.getElementById(`enable_off`).onclick = () => edit_apply(['disable']);
    document.getElementById(`vis_on`).onclick = () => edit_apply(['show']);
    document.getElementById(`vis_off`).onclick = () => edit_apply(['hide']);
    document.getElementById(`show_hidden`).onchange = () => { edit_select(false); layout_reg_rows(); };
    document.getElementById(`button_all`).onclick = () => edit_select(true);
    document.getElementById(`button_def`).onclick = button_def;
    document.getElementById('reg_mode').onchange = mode_change;
    document.getElementById('read_period').oninput = async () => {
        let val = document.getElementById('read_period').value.trim();
        if (Number(val) > 0) {  // keep the last good one, an empty box would read with no delay
            await csa.db.set('tmp', `${csa.arg.name}/reg.read_period`, val);
        }
    };
    document.getElementById(`save_reg_file`).onclick = reg_save_file;
    
    document.getElementById('dev_read_all').onclick = async function() {
        document.getElementById('dev_read_all').disabled = true;
        try {
            for (let i = 0; i < csa.reg.reg_r.length; i++) {
                let ret = await read_reg_val(i);
                if (ret)
                    break;
            }
        } finally { // never leave the button dead after an error
            document.getElementById('dev_read_all').disabled = false;
        }
    };

    document.getElementById('dev_write_all').onclick = async function() {
        document.getElementById('dev_write_all').disabled = true;
        try {
            for (let i = 0; i < csa.reg.reg_w.length; i++) {
                let ret = await write_reg_val(i);
                if (ret)
                    break;
            }
        } finally {
            document.getElementById('dev_write_all').disabled = false;
        }
    };
    
    document.getElementById(`keep_read`).onclick = period_read;
    
    
    csa.reg.dat_export = () => {
        let reg_str = {};
        for (let i = 0; i < csa.cfg.reg.list.length; i++) {
            let r = csa.cfg.reg.list[i];
            
            if (r[R_FMT][0] == '{') {
                let one_size = fmt_size(r[R_FMT]);
                let count = Math.trunc(r[R_LEN] / one_size);
                for (let n = 0; n < count; n++) {
                    if (csa.reg.elm[`reg.${r[R_ID]}.${n}`].value != '')
                        reg_str[`${r[R_ID]}.${n}`] = csa.reg.elm[`reg.${r[R_ID]}.${n}`].value;
                }
            
            } else {
                if (csa.reg.elm[`reg.${r[R_ID]}`].value != '')
                    reg_str[`${r[R_ID]}`] = csa.reg.elm[`reg.${r[R_ID]}`].value;
            }
            
        }
        return reg_str;
    };
    
    // a replayed recording (index page, Replay): the backend rebuilt what the registers held
    // at the time played to, as [[address, bytes], ...]; every register that lies whole inside
    // a stretch is filled in, the rest keep what they show
    csa.reg.import_sock = new CDWebSocket(csa.ws_ns, 'reg_import');
    (async () => {
        while (true) {
            let [msg] = await csa.reg.import_sock.recvfrom();
            if (!msg || !msg.mem)
                continue;
            let filled = 0;
            for (let [addr, dat] of msg.mem) {
                dat = new Uint8Array(dat); // a buffer of its own, reg2str reads it through a DataView
                rbw_refresh(addr, dat.length, dat);
                for (let r of csa.cfg.reg.list) {
                    if (r[R_ADDR] >= addr && r[R_ADDR] + r[R_LEN] <= addr + dat.length) {
                        reg_fill_one(r, dat, r[R_ADDR] - addr);
                        filled++;
                    }
                }
            }
            console.log(`reg import: ${filled} registers at ${msg.t} s of the replay`);
        }
    })();
    
    csa.reg.dat_import = (dat) => {
        for (let i = 0; i < csa.cfg.reg.list.length; i++) {
            let r = csa.cfg.reg.list[i];
            
            if (r[R_FMT][0] == '{') {
                let one_size = fmt_size(r[R_FMT]);
                let count = Math.trunc(r[R_LEN] / one_size);
                for (let n = 0; n < count; n++) {
                    if (`${r[R_ID]}.${n}` in dat)
                        reg_set_str(csa.reg.elm[`reg.${r[R_ID]}.${n}`], dat[`${r[R_ID]}.${n}`]);
                }
            } else {
                if (`${r[R_ID]}` in dat)
                    reg_set_str(csa.reg.elm[`reg.${r[R_ID]}`], dat[`${r[R_ID]}`]);
            }
        }
    };
}


export { init_reg, reg_idx_by_name, in_button_edit, groups_get, groups_set, stop_period_read };
