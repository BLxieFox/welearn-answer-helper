// ==UserScript==
// @name         WE Learn 源码答案提取器
// @namespace    local.welearn.answer
// @version      1.2.1
// @description  读取当前页面及所有 iframe 的 HTML 源码与网络响应，自动提取题目答案并在右下角面板展示，可一键复制
// @author       local
// @match        *://*.sflep.com/*
// @run-at       document-start
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // 同一个 frame 只注入一次
    if (window.__WL_ANSWER_V__) return;
    const VERSION = '1.2.1';
    window.__WL_ANSWER_V__ = VERSION;

    /* =====================================================================
     * 0. 基础工具
     * ===================================================================== */

    const IS_TOP = (function () {
        try { return window.top === window.self; } catch (e) { return false; }
    })();

    const MAX_ITEMS = 400;          // 最多保留多少条候选答案
    const SCAN_INTERVAL = 8000;     // 自动重扫间隔（毫秒）

    const clean = (s) => String(s == null ? '' : s)
        .replace(/\u00a0/g, ' ')
        .replace(/[\t\r\n]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();

    const clip = (s, n) => {
        const t = clean(s);
        return t.length > n ? t.slice(0, n) + '…' : t;
    };

    const safeQuery = (root, sel) => {
        try { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
        catch (e) { return []; }
    };

    const shortUrl = (u) => {
        try {
            const x = new URL(u, location.href);
            const file = x.pathname.split('/').pop() || x.hostname;
            return file + (x.search ? x.search.slice(0, 30) : '');
        } catch (e) {
            return String(u || '').slice(0, 60);
        }
    };

    /* =====================================================================
     * 1. 候选答案仓库
     * ===================================================================== */

    const findings = new Map();   // key -> { kind, question, answer, where, score, literal, t }
    let seq = 0;

    function addItem(it) {
        if (!it || !it.answer) return;
        const answer = clip(it.answer, 300);
        if (!answer) return;
        if (/^(?:null|undefined)$/i.test(answer)) return;
        // 明确标注的文本答案可能就是 0、1 或 True/False。
        if (!it.literal && /^(?:true|false|0|1)$/i.test(answer)) return;

        const question = clip(it.question || '', 120);
        const key = answer + '\u0001' + question;
        const old = findings.get(key);
        if (old) {
            old.score = Math.max(old.score, it.score || 0);
            return;
        }
        if (findings.size >= MAX_ITEMS) return;

        findings.set(key, {
            kind: it.kind || '未知',
            question: question,
            answer: answer,
            where: it.where || '',
            score: it.score || 0,
            literal: !!it.literal,
            t: seq++
        });
    }

    function sortedFindings() {
        return Array.from(findings.values()).sort((a, b) => (b.score - a.score) || (a.t - b.t));
    }

    /* =====================================================================
     * 1.5 课件原生格式（centercourseware.sflep.com 的 mainN.html）
     *
     *   填空  <div data-controltype="filling" data-id="u1_7_f1">
     *           <span data-itemtype="sn">1)</span>
     *           <div>
     *             <input data-itemtype="input" data-solution="Finding out">
     *             <div data-itemtype="result">Finding out</div>
     *           </div>
     *         </div>
     *
     *   选择  <div data-controltype="choice" data-id="u1_6_1">
     *           <span data-itemtype="sn">1</span>
     *           <span data-itemtype="stem">题干…</span>
     *           <ul data-itemtype="options">
     *             <li data-solution="">A 正确项</li>   ← 正确项带 data-solution（值可能为空）
     *             <li>B 错误项</li>
     *           </ul>
     *         </div>
     *
     * 其余 data-controltype（toggle/page/submit/radiobox/playmedia…）都是工具栏或
     * 课件外壳，不含答案，一律不碰。
     * ===================================================================== */

    const CW_FILL_SEL = '[data-controltype="filling"],[data-controltype="fillinglong"]';
    const CW_FIELD_SEL = 'input:not([type="hidden"]),textarea,select,[data-itemtype="input"],[data-itemtype="textarea"]';
    const CW_CHOICE_SEL = '[data-controltype="choice"]';
    const CW_SKIP_ITEMTYPE = /^(?:result|options|myresult|input|textarea|sn)$/;
    const CW_CHROME_TYPE = /^(?:submit|reset|submitinfo|toggle|none|pagecontrol|radiobox|mirrorcmd|specialpage|audio|playmedia|openclose|magnetposition|video|showdialog)$/;
    const CW_CHROME_CLASS = /(?:^|\s)(?:cmdbox|part_title|block_title)(?:\s|$)/;
    const CW_BLOCK_TAG = /^(?:DIV|P|LI|UL|OL|SECTION|ARTICLE|TR|BR|TBODY|TABLE)$/;
    const CW_MARK = '\u2460';      // 当前空位的标记（①）
    const CW_OTHER = '\u25a2';     // 同一段里其它空位（▢）

    function cwIsChrome(el) {
        const ct = el.getAttribute && el.getAttribute('data-controltype');
        if (ct && CW_CHROME_TYPE.test(ct)) return true;
        const cls = el.getAttribute && el.getAttribute('class');
        return !!(cls && CW_CHROME_CLASS.test(cls));
    }

    function cwIsControl(el) {
        const tag = el.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        const ct = el.getAttribute('data-controltype');
        return ct === 'filling' || ct === 'fillinglong' || ct === 'choice' ||
            /^(?:input|textarea)$/.test(el.getAttribute('data-itemtype') || '');
    }

    // 把一块 DOM 压平成一串文字：目标空位 -> ①，其它空位 -> ▢，答案区/工具箱/说明文字略过
    function cwFlatten(block, target) {
        let text = '';

        const walk = (node) => {
            const kids = node.childNodes;
            for (let i = 0; i < kids.length; i++) {
                const c = kids[i];
                if (c.nodeType === 3) { text += c.nodeValue; continue; }
                if (c.nodeType !== 1) continue;

                const tag = c.tagName;
                if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;

                const wrapsTarget = target && c !== target && c.contains(target);
                if (c === target || (cwIsControl(c) && !wrapsTarget)) {
                    text += c === target ? CW_MARK : CW_OTHER;
                    continue;
                }
                if (cwIsChrome(c)) continue;
                if (!wrapsTarget && c.hasAttribute('data-itemtype') &&
                    CW_SKIP_ITEMTYPE.test(c.getAttribute('data-itemtype'))) continue;

                const blockish = CW_BLOCK_TAG.test(tag);
                if (blockish) text += ' ';
                walk(c);
                if (blockish) text += ' ';
            }
        };
        walk(block);
        return clean(text);
    }

    // 题干：从空位往上找到第一个"成句"的容器，截取空位前后各 50 字
    function cwFillingQuestion(el, sn) {
        let best = '';
        let node = el;
        for (let d = 0; d < 6 && node.parentElement; d++) {
            node = node.parentElement;
            const t = cwFlatten(node, el);
            if (!t.includes(CW_MARK)) continue;
            best = t;
            if (t.length >= 70 || (/^(?:P|LI|TD|TH|TR)$/.test(node.tagName) &&
                clean(t.replace(/[①▢]/g, '')).length > 0)) break;
        }
        if (!best) best = CW_MARK;

        let body = best;
        if (body.length > 120) {
            const p = body.indexOf(CW_MARK);
            body = (p > 50 ? '…' : '') +
                body.slice(Math.max(0, p - 50), p) + CW_MARK +
                body.slice(p + 1, p + 50) +
                (p + 50 < body.length ? '…' : '');
        }
        return (sn ? sn + ' ' : '') + body;
    }

    // 单个选项：拆出选项字母和正文
    function cwOption(li, i) {
        let letter = '';
        const spans = safeQuery(li, 'span');
        for (let k = 0; k < spans.length; k++) {
            const t = clean(spans[k].textContent);
            if (/^[A-Z]$/.test(t)) { letter = t; break; }
        }
        if (!letter) letter = String.fromCharCode(65 + (i % 26));

        let text = '';
        try {
            const clone = li.cloneNode(true);
            safeQuery(clone, 'span').forEach((sp) => {
                if (!sp.children.length && /^[A-Z]$/.test(clean(sp.textContent))) {
                    try { sp.remove(); } catch (e) { /* ignore */ }
                }
            });
            text = clean(clone.textContent);
        } catch (e) {
            text = clean(li.textContent).replace(new RegExp('^' + letter + '\\s*'), '');
        }

        text = text.replace(/^[A-Z][.、)]\s*/, '');
        return { letter: letter, text: clip(text, 220) };
    }

    function cwChoiceItems(el, where) {
        const snEl = el.querySelector('[data-itemtype="sn"]');
        const sn = snEl ? clean(snEl.textContent) : '';
        const stemEl = el.querySelector('[data-itemtype="stem"]');
        let stem = stemEl ? clean(stemEl.textContent) : '';
        if (!stem) stem = clip(cwFlatten(el), 110);

        const strict = safeQuery(el, 'ul[data-itemtype="options"] > li');
        const pool = strict.length ? strict : safeQuery(el, 'li');

        let added = 0;
        pool.forEach((li, i) => {
            // 正确项的标志就是 data-solution 属性（值常常为空字符串）
            if (!li.hasAttribute('data-solution')) return;
            const pick = cwOption(li, i);
            if (!pick.text) return;
            addItem({
                kind: '课件 选择',
                question: (sn ? sn + '. ' : '') + clip(stem, 130),
                answer: pick.letter + '. ' + pick.text,
                where: where,
                score: 101
            });
            added++;
        });
        return added;
    }

    function cwWhere(el, label) {
        try {
            const li = el.closest('li[data-title]');
            const t = li ? clip(li.getAttribute('data-title') || '', 46) : '';
            if (t) return label + ' · ' + t;
        } catch (e) { /* ignore */ }
        return label;
    }

    function scanCourseware(root, label, handled) {
        safeQuery(root, CW_FILL_SEL).forEach((el) => {
            const own = (selector) => safeQuery(el, selector).filter((node) => node.closest(CW_FILL_SEL) === el);
            const candidates = own(CW_FIELD_SEL);
            const markers = own('[data-solution]').filter((node) => clean(node.getAttribute('data-solution')));
            let fields = candidates.filter((field) => !candidates.some((other) => other !== field && field.contains(other)));
            if (!fields.length) fields = markers;
            if (!fields.length) fields = [el];
            const snEl = own('[data-itemtype="sn"]')[0];
            const sn = snEl ? clean(snEl.textContent) : '';

            fields.forEach((field, i) => {
                const marker = field.closest('[data-solution]');
                const ownAnswer = marker && (marker === el || el.contains(marker)) &&
                    !fields.some((other) => other !== field && marker.contains(other))
                    ? clean(marker.getAttribute('data-solution')) : '';
                const fromAttr = ownAnswer || (fields.length === 1 && markers.length === 1
                    ? clean(markers[0].getAttribute('data-solution')) : '');
                // 共用结果区无法可靠分配到多个空，只在单空时兜底。
                const result = !fromAttr && fields.length === 1 ? own('[data-itemtype="result"]')[0] : null;
                const answer = fromAttr || clean(result?.textContent);
                if (!answer) return;

                const n = fields.length > 1 ? (sn ? sn + ' ' : '') + '[' + (i + 1) + ']' : sn;
                addItem({
                    kind: fromAttr ? '课件 填空' : '课件 填空（答案区）',
                    question: cwFillingQuestion(field, n),
                    answer,
                    where: cwWhere(el, label),
                    score: 100,
                    literal: true
                });
                handled.add(field);
            });
        });

        safeQuery(root, CW_CHOICE_SEL).forEach((el) => {
            if (cwChoiceItems(el, cwWhere(el, label))) handled.add(el);
        });

        scanSpeakingCourseware(root, label, handled);
    }

    /* =====================================================================
     * 1.6 新版听说教程（Angular 组件）
     *
     *   填空  <et-blank><span class="blank"></span>
     *           <span class="key">标准答案</span></et-blank>
     *
     *   选择  <et-choice><li class="chosen key">正确选项</li></et-choice>
     *
     * 新版课件把答案放在 Angular 渲染后的自定义元素中。正确答案标记为
     * `.key`；选择题同时可能带 `.chosen`，但只取 `.key` 才能避免把用户
     * 的错误选择当成答案。
     * ===================================================================== */

    const ADV_FILL_SEL = 'et-blank';
    const ADV_CHOICE_SEL = 'et-choice';
    const ADV_SCOPE_SEL = 'et-item, tab';
    const NATIVE_SEL = [CW_FILL_SEL, CW_CHOICE_SEL, ADV_FILL_SEL, ADV_CHOICE_SEL].join(',');

    function advVisibleTab(el) {
        try {
            return el.closest('tab:not(.ng-hide)') || el.closest('et-item') || el.parentElement;
        } catch (e) {
            return el.parentElement;
        }
    }

    function advWhere(root, label) {
        let unit = '';
        let section = '';
        try {
            const text = clean(root.textContent || '');
            const m = text.match(/(Unit\s+\d+[^/]{0,48}\/\s*Part\s+[A-Z])/i);
            if (m) unit = m[1];
            const headings = safeQuery(root, 'h1, h2, h3, h4');
            for (let i = 0; i < headings.length; i++) {
                const t = clean(headings[i].textContent);
                if (t && !/^[\d\s.、]+$/.test(t)) {
                    section = t;
                    break;
                }
            }
        } catch (e) { /* ignore */ }
        return [unit, section, label && label !== '本帧' ? label : '']
            .filter(Boolean)
            .join(' · ');
    }

    function advQuestion(el, sn) {
        const target = el.querySelector('.blank') ||
            el.querySelector('[contenteditable="true"]') || el;

        let block = null;
        try {
            block = el.closest('tr') ||
                el.closest('p') ||
                el.closest('li') ||
                advVisibleTab(el);
        } catch (e) {
            block = advVisibleTab(el);
        }
        if (!block) return (sn ? sn + ' ' : '') + CW_MARK;

        const originalBlanks = safeQuery(block, '.blank');
        const targetIndex = originalBlanks.indexOf(target);
        const clone = block.cloneNode(true);

        safeQuery(clone, '.key, .controls, .meta, .btn-group, .tip, script, style, audio, video, button')
            .forEach((node) => {
                try { node.remove(); } catch (e) { /* ignore */ }
            });

        safeQuery(clone, '.blank').forEach((node, i) => {
            const mark = i === targetIndex ? CW_MARK : CW_OTHER;
            try {
                node.replaceWith(clone.ownerDocument.createTextNode(mark));
            } catch (e) {
                node.textContent = mark;
            }
        });

        let body = clean(clone.textContent);
        if (!body || body.indexOf(CW_MARK) < 0) body = CW_MARK + ' ' + body;
        if (body.length > 180) {
            const p = body.indexOf(CW_MARK);
            body = (p > 70 ? '…' : '') +
                body.slice(Math.max(0, p - 70), p) + CW_MARK +
                body.slice(p + 1, p + 90) +
                (p + 90 < body.length ? '…' : '');
        }
        return (sn ? sn + ' ' : '') + body;
    }

    function advChoiceScope(el) {
        return el.closest(ADV_SCOPE_SEL) || el.parentElement;
    }

    function advChoiceQuestion(el, tab, fallbackIndex) {
        let index = Number(el.getAttribute('et-index'));
        if (!Number.isInteger(index) || index < 1) index = fallbackIndex;

        let questions = [];
        const group = el.closest(ADV_SCOPE_SEL);
        const isPrompt = (li) => li.closest(ADV_SCOPE_SEL) === group && !li.closest(
            'et-choice, .video-js, et-audio, et-wordbank, .vjs-menu-content'
        );
        try {
            const heading = safeQuery(tab, 'h1, h2, h3, h4').find((node) =>
                node.closest(ADV_SCOPE_SEL) === group && /Questions?\s+for/i.test(clean(node.textContent))
            );
            if (heading && heading.parentElement) {
                const next = heading.nextElementSibling;
                const questionList = next?.matches('ol, ul') ? next : null;
                questions = (questionList ? Array.from(questionList.children).filter((node) => node.matches('li')) :
                    safeQuery(heading.parentElement, 'ol > li, ul > li')).filter(isPrompt);
            }
            if (!questions.length) {
                questions = safeQuery(tab, 'li').filter((li) => {
                    if (!isPrompt(li)) return false;
                    const t = clean(li.textContent);
                    return t.length >= 5 && !/^Word Bank$/i.test(t);
                });
            }
        } catch (e) { /* ignore */ }

        let stem = clean(questions[index - 1] && questions[index - 1].textContent);
        if (!stem) {
            let prev = el.previousElementSibling;
            for (let i = 0; prev && i < 4; i++, prev = prev.previousElementSibling) {
                if (prev.matches('et-choice, et-wordbank, et-audio, .video-js') || prev.querySelector('et-choice')) break;
                const t = clean(prev.textContent);
                if (t.length >= 6) {
                    stem = t;
                    break;
                }
            }
        }
        return (index ? index + '. ' : '') + clip(stem || '选择题', 150);
    }

    function scanSpeakingCourseware(root, label, handled) {
        const where = advWhere(root, label);

        safeQuery(root, ADV_FILL_SEL).forEach((el) => {
            const keyEl = el.querySelector('.key');
            const answer = keyEl ? clean(keyEl.textContent) : '';
            if (!answer) return;

            const item = el.closest('et-item');
            const allBlanks = item ? safeQuery(item, ADV_FILL_SEL) : [el];
            const index = allBlanks.indexOf(el);
            const sn = index >= 0 ? String(index + 1) + '.' : '';

            addItem({
                kind: '听说教程 · 填空',
                question: advQuestion(el, sn),
                answer: clip(answer, 400),
                where: where,
                score: 120,
                literal: true
            });
            handled.add(el);
        });

        const indices = new Map();
        safeQuery(root, ADV_CHOICE_SEL).forEach((el) => {
            const scope = advChoiceScope(el);
            const index = (indices.get(scope) || 0) + 1;
            indices.set(scope, index);
            const options = safeQuery(el, 'li').filter((li) => {
                if (li.closest(ADV_CHOICE_SEL) !== el) return false;
                const outerOption = li.parentElement.closest('li');
                return !outerOption || !el.contains(outerOption);
            });
            const answers = options.flatMap((li, i) => {
                const isKey = li.matches('.key') || safeQuery(li, '.key').some((node) =>
                    node.closest('li') === li && node.closest(ADV_CHOICE_SEL) === el);
                const text = isKey ? clip(optionText(li), 220) : '';
                return text ? [String.fromCharCode(65 + i) + '. ' + text] : [];
            });

            if (!answers.length) return;
            addItem({
                kind: '听说教程 · 选择',
                question: advChoiceQuestion(el, scope, index),
                answer: answers.join(' / '),
                where: where,
                score: 121
            });
            handled.add(el);
        });
    }

    /* =====================================================================
     * 2. DOM 提取
     * ===================================================================== */

    // 语义上代表"正确答案"的 class token（精确匹配，避免 .copyright 之类误伤）
    const CORRECT_TOKEN = /^(?:correct|corrected|is-?correct|correct-?answer|answer-?correct|right-?answer|right-?option|correct-?option|standard-?answer|reference-?answer|right-?choice|correct-?choice|key|answer-?key|standard|reference)$/i;
    // 泛化的"答案"容器，可信度较低
    const ANSWER_TOKEN = /^(?:answer|answers|ans|answer-?text|answer-?content|tk-?answer)$/i;

    const ATTRS = [
        'data-answer', 'data-answers', 'data-correct-answer', 'data-correct',
        'data-right-answer', 'data-right', 'data-key', 'data-ans',
        'answer', 'correct', 'right'
    ];
    const FLAG_ATTRS = new Set(['data-correct', 'data-right', 'correct', 'right']);

    const TRUTHY = /^(?:true|yes|y|1|correct|right|ok|on|对|正确|是)$/i;
    const FALSY = /^(?:false|no|n|0|0\.0|off|wrong|错误|否|不对)$/i;

    function labelOf(input) {
        try {
            const doc = input.ownerDocument;
            const id = input.id;
            if (id) {
                const labels = doc.getElementsByTagName('label');
                for (let i = 0; i < labels.length; i++) {
                    if (labels[i].htmlFor === id) {
                        const t = clean(labels[i].textContent);
                        if (t) return t;
                    }
                }
            }
            const wrap = input.closest && input.closest('label');
            if (wrap) {
                const t = clean(wrap.textContent);
                if (t) return t;
            }
        } catch (e) { /* ignore */ }
        return clean(input.value || input.getAttribute('aria-label') || '');
    }

    function optionText(el) {
        if (!el) return '';
        if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return labelOf(el);
        const t = clean(el.textContent);
        if (t) return t;
        return clean(el.getAttribute('title') || el.getAttribute('aria-label') || '');
    }

    // 向上找一层"选项列表"
    function siblingOptions(el) {
        let node = el;
        for (let d = 0; d < 5 && node; d++) {
            const kids = Array.prototype.slice.call(node.children || [])
                .filter((k) => !/^(?:SCRIPT|STYLE|BR)$/.test(k.tagName) && clean(k.textContent).length > 0);
            if (kids.length >= 2 && kids.length <= 26) return kids;
            node = node.parentElement;
        }
        return null;
    }

    // 形如 data-correct="2" 的选项序号 -> 选项正文
    function indexToOption(el, raw) {
        const n = parseInt(raw, 10);
        if (!isFinite(n)) return '';
        const list = siblingOptions(el);
        if (!list || !list.length) return '';
        const pick = (i) => (list[i] ? clean(list[i].textContent || optionText(list[i])) : '');
        let text = '';
        let idx = n;
        if (n >= 1 && n <= list.length && pick(n - 1)) {
            idx = n;
            text = pick(n - 1);
        } else if (pick(n)) {
            idx = n + 1;
            text = pick(n);
        }
        return text ? '选项' + idx + '：' + text : '';
    }

    // 取元素前面最近的文本作为题干
    function contextText(el) {
        try {
            let node = el;
            for (let i = 0; i < 6 && node; i++) {
                let prev = node.previousElementSibling;
                while (prev && clean(prev.textContent).length < 6) prev = prev.previousElementSibling;
                if (prev) {
                    const t = clip(prev.textContent, 120);
                    if (t.length >= 6) return t;
                }
                node = node.parentElement;
            }
            const p = el.parentElement;
            if (p) {
                const t = clip(p.textContent, 140);
                if (t) return t;
            }
        } catch (e) { /* ignore */ }
        return '';
    }

    // 在混合课件中保留通用参考答案行，但不把原生控件的文字再扫描一遍。
    function fallbackText(root) {
        if (!root.querySelector(NATIVE_SEL)) return String(root.innerText || root.textContent || '').slice(0, 200000);
        const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (node.nodeType === 1 && node.matches(NATIVE_SEL + ',script,style,noscript,[hidden],.ng-hide')) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const segments = [];
        let length = 0;
        for (let node; length < 200000 && (node = walker.nextNode());) {
            const text = node.nodeType === 3 ? node.nodeValue :
                (/^(?:DIV|P|LI|UL|OL|SECTION|ARTICLE|TR|TD|TH|BR|H[1-6])$/.test(node.tagName) ? '\n' : '');
            if (text) { segments.push(text); length += text.length; }
        }
        return segments.join('').slice(0, 200000);
    }

    /**
     * 扫描一个 document（真实页面 / iframe / DOMParser 解析结果都适用）
     */
    function scanDocument(doc, label) {
        if (!doc) return;
        const root = doc.body || doc.documentElement;
        if (!root) return;

        /* ---------- 2.0 课件原生格式优先；同页其他题仍可走通用规则 ---------- */
        const handled = new Set();
        scanCourseware(root, label, handled);

        /* ---------- 2.1 属性型答案 ---------- */
        const attrSel = ATTRS.map((a) => '[' + a + ']').join(',');
        safeQuery(root, attrSel).forEach((el) => {
            for (let node = el; handled.size && node && node !== root; node = node.parentElement) {
                if (handled.has(node)) return;
            }
            for (let i = 0; i < ATTRS.length; i++) {
                const name = ATTRS[i];
                if (!el.hasAttribute(name)) continue;
                const v = clean(el.getAttribute(name));
                if (!v) continue;

                let answer = '';
                let score = 92;
                const literal = !FLAG_ATTRS.has(name);

                if (literal) {
                    answer = v;
                } else if (TRUTHY.test(v) || FALSY.test(v)) {
                    if (!TRUTHY.test(v)) continue;          // 明确标记"错误"，跳过
                    answer = optionText(el);                // 布尔标记 -> 该元素自身就是正确项
                    score = 88;
                } else if (/^\d{1,2}$/.test(v)) {
                    // 可能是"第几个选项"的序号，也可能本身就是答案数字
                    const mapped = indexToOption(el, v);
                    answer = mapped || v;
                    score = mapped ? 84 : 90;
                } else {
                    answer = v;
                }
                if (!answer) continue;
                addItem({ kind: '属性 ' + name, question: contextText(el), answer, where: label, score, literal });
            }
        });

        /* ---------- 2.2 class 标记型答案 ---------- */
        safeQuery(root, '[class]').forEach((el) => {
            if (el.closest(NATIVE_SEL) || el.matches('input:not([type="hidden"]),textarea,[contenteditable="true"]')) return;
            const cls = el.classList;
            if (!cls || !cls.length) return;

            let hit = '';
            let score = 0;
            for (let i = 0; i < cls.length; i++) {
                if (CORRECT_TOKEN.test(cls[i])) { hit = cls[i]; score = 82; break; }
            }
            if (!hit) {
                for (let i = 0; i < cls.length; i++) {
                    if (ANSWER_TOKEN.test(cls[i])) { hit = cls[i]; score = 52; break; }
                }
            }
            if (!hit) return;

            // 元素里还套着一堆子节点时，多半是容器而不是答案本身
            if (el.children.length > 3) return;

            const text = optionText(el);
            if (!text || text.length > 300) return;
            addItem({ kind: '样式 .' + hit, question: contextText(el), answer: text, where: label, score });
        });

        /* ---------- 2.3 隐藏域（不把用户的可编辑表单值当成答案） ---------- */
        safeQuery(root, 'input[type="hidden"]').forEach((el) => {
            if (el.closest(NATIVE_SEL)) return;
            const name = (el.name || '') + ' ' + (el.id || '');
            if (!/answer|correct|right|key|答案|标准/i.test(name)) return;
            const v = clean(el.value);
            if (!v || v.length > 300) return;
            addItem({
                kind: '表单字段 ' + clip(name, 24),
                question: contextText(el),
                answer: v,
                where: label,
                score: 60
            });
        });

        /* ---------- 2.4 正文里的"答案：xxx" ---------- */
        let raw = '';
        try {
            raw = fallbackText(root);
        } catch (e) { raw = ''; }
        if (raw) {
            const TEXT_RES = [
                /(?:参考答案|正确答案|标准答案|答案|Answer|Correct\s+Answer)\s*[:：]\s*([^\n]{1,160})/gi,
                /(?:答案|Answer)\s*(?:是|为|is)\s*[:：]?\s*([^\n]{1,160})/gi
            ];
            TEXT_RES.forEach((re) => {
                re.lastIndex = 0;
                let m, guard = 0;
                while ((m = re.exec(raw)) && guard++ < 40) {
                    const v = clean(m[1]).replace(/^[：:，,、\s]+/, '');
                    if (!v) continue;
                    addItem({ kind: '文本', question: '', answer: v.slice(0, 160), where: label, score: 68 });
                }
            });
        }

        /* ---------- 2.5 顺带把课程目录捞出来（外层容器页有用） ---------- */
        if (IS_TOP && typeof collectNav === 'function') collectNav(root);
    }

    /* =====================================================================
     * 3. 文本 / JSON 提取（用于网络响应、内联 script）
     * ===================================================================== */

    const ANSWER_KEY = /^(?:correct[_-]?(?:answer|answers|response|responses|option|options|key|choice|choices)?|answers?|ans|key|keys|right[_-]?answer|standard[_-]?answer|reference[_-]?answer|is[_-]?correct|isright|正确答案|参考答案|标准答案|答案)$/i;

    function valueToText(v) {
        if (v == null) return '';
        if (typeof v === 'string') return clean(v);
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        if (Array.isArray(v)) {
            const parts = v.map(valueToText).filter(Boolean);
            return parts.join(' / ');
        }
        if (typeof v === 'object') {
            for (const k of Object.keys(v)) {
                if (ANSWER_KEY.test(k)) {
                    const t = valueToText(v[k]);
                    if (t) return t;
                }
            }
            try { return clip(JSON.stringify(v), 200); } catch (e) { return ''; }
        }
        return '';
    }

    function walkJson(node, path, out, depth) {
        if (node == null || depth > 8 || out.length >= MAX_ITEMS) return;

        if (Array.isArray(node)) {
            for (let i = 0; i < node.length && i < 200; i++) {
                walkJson(node[i], path + '[' + i + ']', out, depth + 1);
            }
            return;
        }
        if (typeof node !== 'object') return;

        const keys = Object.keys(node);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const v = node[k];
            const p = path ? path + '.' + k : k;

            if (ANSWER_KEY.test(k)) {
                const txt = valueToText(v);
                if (txt && !/^(?:true|false|null|undefined)$/i.test(txt)) {
                    out.push({
                        kind: 'JSON ' + k,
                        question: shortPath(path),
                        answer: clip(txt, 200),
                        score: 86
                    });
                }
            }
            if (v && typeof v === 'object') walkJson(v, p, out, depth + 1);
        }
    }

    function shortPath(p) {
        if (!p) return '';
        const seg = p.split('.').filter(Boolean);
        return clip(seg.slice(-2).join('.'), 80);
    }

    function regexScanText(s, label) {
        // "xxx_answer": "值"
        const reStr = /["']([A-Za-z_$][\w$]*?(?:answer|correct|right)[\w$]*?)["']\s*[:=]\s*"((?:[^"\\]|\\.){1,200})"/gi;
        let m, guard = 0;
        while ((m = reStr.exec(s)) && guard++ < 60) {
            addItem({
                kind: '源码字段 ' + m[1],
                question: '',
                answer: m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'),
                where: label,
                score: 74
            });
        }

        // "xxx_answer": ["值1", "值2"]
        const reArr = /["']([A-Za-z_$][\w$]*?(?:answer|correct|right)[\w$]*?)["']\s*:\s*\[([^\]]{1,400})\]/gi;
        guard = 0;
        while ((m = reArr.exec(s)) && guard++ < 40) {
            const inner = m[2];
            const reItem = /"([^"]{1,120})"|'([^']{1,120})'/g;
            let mm;
            const vals = [];
            while ((mm = reItem.exec(inner))) vals.push(mm[1] || mm[2]);
            if (vals.length) {
                addItem({
                    kind: '源码数组 ' + m[1],
                    question: '',
                    answer: vals.join(' / '),
                    where: label,
                    score: 76
                });
            }
        }
    }

    function scanText(text, label) {
        if (!text) return;
        const s = String(text);
        if (s.length < 4 || s.length > 3000000) return;

        const t = s.trim();

        // 3.1 优先按 JSON 解析
        if (t.charAt(0) === '{' || t.charAt(0) === '[') {
            let parsed = null;
            try { parsed = JSON.parse(t); } catch (e) { parsed = null; }
            if (parsed) {
                const out = [];
                walkJson(parsed, '', out, 0);
                if (out.length) {
                    out.forEach((o) => addItem({ ...o, where: label }));
                    return;                     // JSON 已覆盖，不再走正则
                }
            }
        }

        // 3.2 看起来是 HTML 片段就直接当页面解析
        if (/<(?:html|body|div|span|li|p|input|label|form)\b/i.test(s) && s.length < 800000) {
            try {
                const d = new DOMParser().parseFromString(s, 'text/html');
                scanDocument(d, label);
            } catch (e) { /* ignore */ }
        }

        // 3.3 兜底正则
        regexScanText(s, label);
    }

    /* =====================================================================
     * 4. 网络响应监听（答案经常只在接口 JSON 里出现）
     * ===================================================================== */

    let capturedCount = 0;
    let textScans = 0;
    const MAX_TEXT_SCANS = 80;
    const capturedLog = [];

    function feedCaptured(url, body) {
        if (!body || textScans >= MAX_TEXT_SCANS) return;
        const s = String(body);
        if (s.length < 4 || s.length > 2000000) return;

        // 快速过滤：完全不含相关关键词的响应直接跳过
        const head = s.slice(0, 30000);
        if (!/answer|correct|right|key|option|答案|选项|标准/i.test(head)) return;

        textScans++;
        capturedCount++;
        if (capturedLog.length < 40) capturedLog.push({ url: shortUrl(url), size: s.length });

        scanText(s, '网络 · ' + shortUrl(url));
        scheduleRender();
        notifyParent();
    }

    function hookXhr() {
        try {
            const XHR = window.XMLHttpRequest;
            if (!XHR || XHR.prototype.__wlHooked) return;

            const rawOpen = XHR.prototype.open;
            const rawSend = XHR.prototype.send;

            XHR.prototype.open = function (method, url) {
                try { this.__wlUrl = url; } catch (e) { /* ignore */ }
                return rawOpen.apply(this, arguments);
            };

            const read = (xhr) => {
                if (xhr.__wlRead) return;
                xhr.__wlRead = true;
                try {
                    let body = '';
                    const rt = xhr.responseType;
                    if (!rt || rt === 'text') body = xhr.responseText;
                    else if (rt === 'json' && xhr.response) body = JSON.stringify(xhr.response);
                    if (body) feedCaptured(xhr.__wlUrl || '', body);
                } catch (e) { /* ignore */ }
            };

            XHR.prototype.send = function () {
                try {
                    this.addEventListener('load', () => read(this));
                } catch (e) { /* ignore */ }

                const ret = rawSend.apply(this, arguments);

                // 同步请求（这个站点大量使用 async:false）不会触发 load 事件，
                // 只能在 send 返回后直接读响应
                try {
                    if (this.readyState === 4) read(this);
                } catch (e) { /* ignore */ }

                return ret;
            };

            XHR.prototype.__wlHooked = true;
        } catch (e) { /* ignore */ }
    }

    function hookFetch() {
        try {
            const rawFetch = window.fetch;
            if (!rawFetch || rawFetch.__wlHooked) return;

            const wrapped = function (input, init) {
                const p = rawFetch.apply(this, arguments);
                try {
                    p.then((res) => {
                        try {
                            const url = (typeof input === 'string') ? input : (input && input.url) || '';
                            const ct = (res.headers.get('content-type') || '').toLowerCase();
                            if (ct && !/json|text|html|xml|javascript|plain/.test(ct)) return;
                            res.clone().text().then((t) => feedCaptured(url, t)).catch(() => {});
                        } catch (e) { /* ignore */ }
                    }).catch(() => {});
                } catch (e) { /* ignore */ }
                return p;
            };
            wrapped.__wlHooked = true;
            window.fetch = wrapped;
        } catch (e) { /* ignore */ }
    }

    /* =====================================================================
     * 5. 子 frame -> 顶层 的汇总通道
     * ===================================================================== */

    let notifyTimer = null;

    function notifyParent() {
        if (IS_TOP) return;
        clearTimeout(notifyTimer);
        notifyTimer = setTimeout(() => {
            try {
                const items = Array.from(findings.values())
                    .slice(0, MAX_ITEMS)
                    .map((it) => ({
                        kind: it.kind,
                        question: it.question,
                        answer: it.answer,
                        where: it.where,
                        score: it.score,
                        literal: it.literal
                    }));
                if (!items.length) return;
                window.top.postMessage({ __wlAnswer: 1, url: location.href, items: items }, '*');
            } catch (e) { /* ignore */ }
        }, 500);
    }

    function listenFrames() {
        if (!IS_TOP) return;
        window.addEventListener('message', (e) => {
            const d = e.data;
            if (!d || d.__wlAnswer !== 1 || !Array.isArray(d.items)) return;
            d.items.forEach((it) => addItem({
                kind: it.kind || 'iframe',
                question: it.question || '',
                answer: it.answer || '',
                where: it.where || ('iframe · ' + shortUrl(d.url || '')),
                score: (it.score || 0) + 1,
                literal: it.literal === true
            }));
            scheduleRender();
        });
    }

    /* =====================================================================
     * 6. 悬浮面板
     * ===================================================================== */

    let host = null;
    let shadow = null;
    let ui = null;
    let minimized = false;
    let showDebug = false;
    let currentFilter = 'all';
    let panelHidden = false;
    let renderTimer = null;
    const navItems = [];

    function collectNav(root) {
        if (navItems.length) return;
        safeQuery(root, 'li[id^="liSCO_"] a[onclick*="SelectSCO"]').forEach((a) => {
            if (navItems.length >= 300) return;
            const m = /SelectSCO\('([^']+)'\)/.exec(a.getAttribute('onclick') || '');
            if (!m) return;
            const title = a.getAttribute('title') || clean(a.textContent);
            navItems.push(m[1] + '  ' + title);
        });
    }

    const CSS_TEXT = `
:host { all: initial; }
.wrap, .bubble, .wrap * {
  box-sizing: border-box;
  font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
}
.wrap {
  width: 430px;
  max-width: 94vw;
  color: #172033;
  background: rgba(255,255,255,.97);
  border: 1px solid rgba(148,163,184,.42);
  border-radius: 16px;
  box-shadow: 0 18px 55px rgba(15,23,42,.2), 0 2px 8px rgba(15,23,42,.08);
  overflow: hidden;
  backdrop-filter: blur(16px);
}
.hd {
  display: flex; align-items: center; gap: 10px;
  min-height: 50px; padding: 9px 11px 9px 13px;
  background: linear-gradient(120deg, #f8fbff 0%, #eef7ff 55%, #f3f7ff 100%);
  border-bottom: 1px solid #e3eaf3;
  cursor: move; user-select: none;
}
.brand { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
.logo {
  display: grid; place-items: center; width: 30px; height: 30px;
  border-radius: 10px; color: #fff; font-size: 11px; font-weight: 800;
  letter-spacing: -.3px; background: linear-gradient(145deg, #0ea5e9, #2563eb);
  box-shadow: 0 4px 12px rgba(37,99,235,.25);
}
.title { font-size: 14px; line-height: 1.2; font-weight: 700; color: #0f172a; }
.subtitle { margin-top: 2px; font-size: 10px; color: #64748b; }
.count {
  min-width: 23px; height: 21px; padding: 0 7px; border-radius: 11px;
  display: inline-flex; align-items: center; justify-content: center;
  background: #0f172a; color: #fff; font-size: 11px; font-weight: 700;
}
.hd-actions { display: flex; align-items: center; gap: 4px; }
.icon {
  all: unset; width: 28px; height: 28px; border-radius: 9px; cursor: pointer;
  display: grid; place-items: center; color: #475569; font-size: 16px;
}
.icon:hover { color: #0369a1; background: rgba(14,165,233,.1); }
.bd { max-height: 58vh; overflow: auto; scrollbar-width: thin; }
.hero {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 9px 13px 8px; color: #64748b; font-size: 11px;
}
.status { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shortcut { flex: none; color: #94a3b8; }
.filters {
  display: flex; gap: 5px; padding: 0 12px 9px;
  border-bottom: 1px solid #edf1f6;
}
.filter {
  all: unset; cursor: pointer; padding: 4px 9px; border-radius: 8px;
  color: #64748b; font-size: 11px; font-weight: 600;
  border: 1px solid transparent;
}
.filter:hover { color: #1d4ed8; background: #f2f7ff; }
.filter.active { color: #1d4ed8; background: #eaf3ff; border-color: #cfe2ff; }
.list { padding: 6px 8px 8px; }
.empty {
  padding: 26px 18px 28px; color: #64748b; text-align: center; font-size: 12px;
  line-height: 1.75;
}
.empty strong { display: block; margin-bottom: 3px; color: #334155; font-size: 13px; }
.item {
  position: relative; padding: 10px 11px 10px 36px; margin: 3px 2px;
  border: 1px solid #e9eef5; border-radius: 11px; cursor: pointer;
  background: #fff; transition: border-color .15s, background .15s, transform .15s;
}
.item:hover { border-color: #b9d8ff; background: #fafdff; transform: translateY(-1px); }
.idx {
  position: absolute; top: 11px; left: 10px; width: 19px; height: 19px;
  display: grid; place-items: center; border-radius: 6px;
  background: #eef3f8; color: #64748b; font-size: 10px; font-weight: 700;
}
.q { color: #667085; font-size: 11.5px; line-height: 1.55; margin-bottom: 5px; word-break: break-word; }
.a { color: #0f172a; font-size: 13px; line-height: 1.6; font-weight: 650; word-break: break-word; white-space: pre-wrap; }
.m {
  display: flex; align-items: center; gap: 6px; margin-top: 6px;
  color: #94a3b8; font-size: 10px; line-height: 1.4;
}
.tag {
  flex: none; padding: 1px 6px; border-radius: 5px;
  color: #0369a1; background: #e8f6ff; font-weight: 650;
}
.ft {
  display: flex; gap: 7px; padding: 9px 11px 11px;
  border-top: 1px solid #e9eef5; background: #fbfdff;
}
.btn {
  all: unset; cursor: pointer; min-height: 32px; padding: 0 12px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 9px; border: 1px solid #d8e3ef;
  background: #fff; color: #38506b; font-size: 11.5px; font-weight: 650;
}
.btn:hover { border-color: #9cc7f7; color: #075985; background: #f4faff; }
.btn.primary { flex: 1; border-color: #1d4ed8; background: #1d4ed8; color: #fff; }
.btn.primary:hover { border-color: #1e40af; background: #1e40af; }
.dbg {
  margin: 0 9px 9px; padding: 10px; border-radius: 10px;
  font: 10.5px/1.55 ui-monospace, Consolas, monospace;
  color: #334155; white-space: pre-wrap; word-break: break-all; background: #f7f9fc;
  border: 1px solid #e8edf4;
}
.toast {
  position: absolute; left: 50%; bottom: 58px; transform: translateX(-50%);
  background: rgba(15,23,42,.94); color: #fff;
  padding: 6px 11px; border-radius: 8px; font-size: 11px;
  pointer-events: none; box-shadow: 0 7px 20px rgba(15,23,42,.2);
}
.bubble {
  display: none; align-items: center; gap: 7px; width: max-content;
  padding: 8px 11px; border-radius: 12px; cursor: pointer;
  color: #fff; background: #0f172a; border: 1px solid rgba(255,255,255,.14);
  box-shadow: 0 10px 30px rgba(15,23,42,.22); font-size: 12px; font-weight: 700;
}
.bubble.show { display: flex; }
.bubble .mini {
  display: grid; place-items: center; width: 22px; height: 22px; border-radius: 7px;
  background: linear-gradient(145deg, #0ea5e9, #2563eb); font-size: 9px;
}
.wrap.minimized .bd, .wrap.minimized .ft { display: none; }
.hidden { display: none !important; }
`;

    const HTML_TEXT = `
<div class="wrap">
  <div class="hd">
    <div class="brand">
      <span class="logo">WE</span>
      <div>
        <div class="title">答案助手 <span class="count">0</span></div>
        <div class="subtitle">自动识别当前听说教程页面</div>
      </div>
    </div>
    <div class="hd-actions">
      <button class="icon" data-act="scan" title="重新扫描 (Alt+S)">↻</button>
      <button class="icon" data-act="min" title="折叠">—</button>
      <button class="icon" data-act="close" title="隐藏">×</button>
    </div>
  </div>
  <div class="bd">
    <div class="hero">
      <span class="status">正在扫描课件…</span>
      <span class="shortcut">Alt + A 显示/隐藏</span>
    </div>
    <div class="filters">
      <button class="filter active" data-filter="all">全部</button>
      <button class="filter" data-filter="fill">填空</button>
      <button class="filter" data-filter="choice">选择</button>
    </div>
    <div class="empty">
      <strong>正在识别答案</strong>
      切换练习 Tab 后会自动重扫；也可以点右上角 ↻。
    </div>
    <div class="list"></div>
    <div class="dbg hidden"></div>
  </div>
  <div class="ft">
    <button class="btn primary" data-act="copya">复制答案</button>
    <button class="btn" data-act="copy">复制题解</button>
    <button class="btn" data-act="clear">清空</button>
    <button class="btn" data-act="debug">调试</button>
  </div>
</div>
<div class="bubble" data-act="restore"><span class="mini">WE</span>答案</div>
`;

    function ensurePanel() {
        if (!IS_TOP || host || !document.body) return;

        host = document.createElement('div');
        host.id = 'wl-answer-helper-host';
        host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483000;';
        shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = '<style>' + CSS_TEXT + '</style>' + HTML_TEXT;
        document.body.appendChild(host);

        ui = {
            wrap: shadow.querySelector('.wrap'),
            hd: shadow.querySelector('.hd'),
            count: shadow.querySelector('.count'),
            list: shadow.querySelector('.list'),
            empty: shadow.querySelector('.empty'),
            dbg: shadow.querySelector('.dbg'),
            bd: shadow.querySelector('.bd'),
            status: shadow.querySelector('.status'),
            bubble: shadow.querySelector('.bubble'),
            filters: Array.prototype.slice.call(shadow.querySelectorAll('[data-filter]'))
        };

        shadow.addEventListener('click', onPanelClick);
        makeDraggable();
        render();
    }

    function makeDraggable() {
        let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;

        ui.hd.addEventListener('mousedown', (e) => {
            if (e.target.closest('button')) return;
            const r = host.getBoundingClientRect();
            dragging = true;
            sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
            host.style.right = 'auto';
            host.style.bottom = 'auto';
            host.style.left = r.left + 'px';
            host.style.top = r.top + 'px';
            e.preventDefault();
        });

        window.addEventListener('mousemove', (e) => {
            if (!dragging) return;
            const x = Math.max(0, Math.min(window.innerWidth - 80, ox + e.clientX - sx));
            const y = Math.max(0, Math.min(window.innerHeight - 40, oy + e.clientY - sy));
            host.style.left = x + 'px';
            host.style.top = y + 'px';
        });

        window.addEventListener('mouseup', () => { dragging = false; });
    }

    function toast(msg) {
        if (!shadow) return;
        const t = document.createElement('div');
        t.className = 'toast';
        t.textContent = msg;
        ui.wrap.appendChild(t);
        setTimeout(() => { try { t.remove(); } catch (e) { /* ignore */ } }, 1400);
    }

    function copyText(text) {
        const done = () => toast('已复制');
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
                return;
            }
        } catch (e) { /* ignore */ }
        fallbackCopy(text, done);
    }

    function fallbackCopy(text, done) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            done();
        } catch (e) {
            toast('复制失败，请手动选中');
        }
    }

    function copyAll() {
        const list = sortedFindings();
        if (!list.length) { toast('没有可复制的内容'); return; }
        const lines = list.map((it, i) => {
            const q = it.question ? it.question : '(未识别题干)';
            return (i + 1) + '. ' + q + '\n   -> ' + it.answer;
        });
        copyText(lines.join('\n\n'));
    }

    // 只要答案本身，一行一个，方便对着空格抄
    function copyAnswers() {
        const list = sortedFindings();
        if (!list.length) { toast('没有可复制的内容'); return; }
        copyText(list.map((it) => it.answer).join('\n'));
    }

    function onPanelClick(e) {
        const filter = e.target.closest('[data-filter]');
        if (filter) {
            currentFilter = filter.getAttribute('data-filter') || 'all';
            render();
            return;
        }

        const btn = e.target.closest('[data-act]');
        if (btn) {
            const act = btn.getAttribute('data-act');
            if (act === 'scan') { scanAll(); toast('已重新扫描'); }
            else if (act === 'copy') { copyAll(); }
            else if (act === 'copya') { copyAnswers(); }
            else if (act === 'clear') { findings.clear(); render(); toast('已清空'); }
            else if (act === 'debug') { showDebug = !showDebug; render(); }
            else if (act === 'min') {
                minimized = !minimized;
                ui.wrap.classList.toggle('minimized', minimized);
                btn.textContent = minimized ? '+' : '—';
                btn.title = minimized ? '展开' : '折叠';
            } else if (act === 'close') {
                panelHidden = true;
                ui.wrap.classList.add('hidden');
                ui.bubble.classList.add('show');
            } else if (act === 'restore') {
                panelHidden = false;
                ui.wrap.classList.remove('hidden');
                ui.bubble.classList.remove('show');
            }
            return;
        }
        const row = e.target.closest('.item');
        if (row && row.dataset.answer) copyText(row.dataset.answer);
    }

    function scheduleRender() {
        if (!ui) return;
        clearTimeout(renderTimer);
        renderTimer = setTimeout(render, 200);
    }

    function render() {
        if (!ui) return;
        if (!IS_TOP) return;

        const all = sortedFindings();
        const list = currentFilter === 'all' ? all : all.filter((it) => {
            if (currentFilter === 'fill') return /填空/.test(it.kind);
            if (currentFilter === 'choice') return /选择/.test(it.kind);
            return true;
        });
        ui.count.textContent = String(list.length);
        ui.empty.classList.toggle('hidden', list.length > 0);
        ui.filters.forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-filter') === currentFilter);
        });
        ui.status.textContent = all.length
            ? '已识别 ' + all.length + ' 条 · 点击任意答案可复制'
            : '未识别到答案 · 切换题目或重扫';

        ui.list.textContent = '';
        const frag = document.createDocumentFragment();
        list.forEach((it, i) => {
            const row = document.createElement('div');
            row.className = 'item';
            row.dataset.answer = it.answer;
            row.title = '点击复制这条答案';

            const idx = document.createElement('div');
            idx.className = 'idx';
            idx.textContent = String(i + 1);

            const q = document.createElement('div');
            q.className = 'q';
            q.textContent = it.question || '（未识别题干）';

            const a = document.createElement('div');
            a.className = 'a';
            a.textContent = it.answer;

            const m = document.createElement('div');
            m.className = 'm';
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = it.kind;
            const where = document.createElement('span');
            where.textContent = it.where || '';
            m.appendChild(tag);
            m.appendChild(where);

            row.appendChild(idx);
            row.appendChild(q);
            row.appendChild(a);
            row.appendChild(m);
            frag.appendChild(row);
        });
        ui.list.appendChild(frag);

        if (showDebug) {
            ui.dbg.classList.remove('hidden');
            ui.dbg.textContent = buildDebugText();
        } else {
            ui.dbg.classList.add('hidden');
        }
    }

    function buildDebugText() {
        const lines = [];
        lines.push('版本: ' + VERSION);
        lines.push('地址: ' + location.href);
        lines.push('同源 iframe: ' + countFrames());
        lines.push('抓取响应: ' + capturedCount + ' 条（有效扫描 ' + textScans + '/' + MAX_TEXT_SCANS + '）');
        lines.push('');
        if (capturedLog.length) {
            lines.push('--- 最近网络响应 ---');
            capturedLog.slice().reverse().forEach((c) => {
                lines.push('· ' + c.url + '  (' + c.size + ' bytes)');
            });
            lines.push('');
        }
        if (navItems.length) {
            lines.push('--- 课程目录 (' + navItems.length + ') ---');
            navItems.slice(0, 120).forEach((n) => lines.push('· ' + n));
            lines.push('');
        }
        lines.push('--- 候选明细 ---');
        sortedFindings().forEach((it, i) => {
            lines.push((i + 1) + '. [' + it.score + '] ' + it.kind + ' | ' + (it.where || '-'));
            if (it.question) lines.push('   Q: ' + it.question);
            lines.push('   A: ' + it.answer);
        });
        if (!findings.size) lines.push('(空：页面源码里没有匹配到常见答案标记)');
        return lines.join('\n');
    }

    function countFrames() {
        let n = 0;
        safeQuery(document, 'iframe, frame').forEach((f) => {
            try { if (f.contentDocument) n++; } catch (e) { /* 跨域 */ }
        });
        return n;
    }

    /* =====================================================================
     * 7. 扫描调度 / 启动
     * ===================================================================== */

    function scanAll() {
        if (!IS_TOP) return;

        // 本页
        const doc = document;
        scanDocument(doc, '本页');

        // 同源 iframe 兜底（子 frame 自己也会扫，这里只是保险）
        safeQuery(doc, 'iframe, frame').forEach((f) => {
            try {
                const d = f.contentDocument;
                if (d && d.body) scanDocument(d, '内嵌 · ' + shortUrl(f.src || ''));
            } catch (e) { /* 跨域，忽略 */ }
        });

        // 页面内联脚本里的答案数据
        safeQuery(doc, 'script:not([src])').forEach((s) => {
            if (s.__wlScanned) return;
            const t = s.textContent || '';
            if (t.length < 12) return;
            if (!/answer|correct|right|答案|标准|选项|option/i.test(t)) return;
            s.__wlScanned = true;
            scanText(t, '内联脚本');
        });

        render();
    }

    function scanOwn() {
        scanDocument(document, '本帧');
        notifyParent();
    }

    let dynamicScanTimer = null;

    function observeDynamicContent() {
        if (!document.body || !window.MutationObserver) return;
        const observer = new MutationObserver((records) => {
            if (!records.length) return;
            clearTimeout(dynamicScanTimer);
            dynamicScanTimer = setTimeout(() => {
                if (IS_TOP) scanAll();
                else scanOwn();
            }, 320);
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['class', 'hidden', 'data-solution', 'data-controltype', 'data-itemtype',
                'et-index', 'value', 'name', 'id', 'aria-label', 'title', ...ATTRS]
        });
    }

    function start() {
        if (!document.body) { setTimeout(start, 200); return; }

        if (IS_TOP) {
            ensurePanel();
            scanAll();
            setTimeout(scanAll, 1500);
            observeDynamicContent();
            setInterval(() => {
                if (document.visibilityState !== 'hidden') scanAll();
            }, SCAN_INTERVAL);
        } else {
            scanOwn();
            observeDynamicContent();
            setInterval(() => {
                if (document.visibilityState !== 'hidden') scanOwn();
            }, SCAN_INTERVAL);
        }
    }

    // 网络钩子必须尽早挂上
    hookXhr();
    hookFetch();
    listenFrames();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        setTimeout(start, 0);
    }

    window.addEventListener('load', () => {
        setTimeout(() => { if (IS_TOP) scanAll(); else scanOwn(); }, 700);
    });

    // Alt+A 显示/隐藏 / Alt+S 重扫
    window.addEventListener('keydown', (e) => {
        if (!IS_TOP || !e.altKey || e.ctrlKey || e.metaKey) return;
        const k = (e.key || '').toLowerCase();
        if (k === 'a') {
            if (!host) return;
            panelHidden = !panelHidden;
            ui.wrap.classList.toggle('hidden', panelHidden);
            ui.bubble.classList.toggle('show', panelHidden);
            e.preventDefault();
        } else if (k === 's') {
            scanAll();
            e.preventDefault();
        }
    });
})();
