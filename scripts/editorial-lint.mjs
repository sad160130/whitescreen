#!/usr/bin/env node
// Editorial linter for whitescreen.wiki (and, with its own config, ERF).
// Dependency-free Node 20+. Built on Google's published people-first guidance,
// the spam policies and the Search Quality Rater Guidelines (Dec 10, 2026).
//
// Usage:
//   node scripts/editorial-lint.mjs [files or globs...] [--json] [--fix] [--changed]
//        [--net] [--url <url>] [--base <ref>] [--config <path>] [--summary]
//        [--new-only] [--self-test]
//
// --new-only: on pages that exist on the base branch, report only findings the
// base version did not already have (a ratchet for legacy pages). New pages are
// always held to every rule.
//
// Exit code 1 when any finding has severity "error".

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

const DEFAULT_CONFIG = {
    site: 'site',
    contentGlobs: ['*.html'],
    exclude: [],
    baseBranch: 'main',
    contentSelector: 'main',
    bylineSelector: '.author-byline a',
    primaryDomains: [],
    minAuthoritativeLinks: 2,
    pageTypes: ['Article', 'NewsArticle', 'BlogPosting', 'WebPage', 'AboutPage', 'CollectionPage', 'FAQPage', 'WebApplication', 'SoftwareApplication'],
    clickbaitTerms: ['shocking', 'unbelievable', "you won't believe", 'you wont believe', 'secret', 'hack'],
    fillerPhrases: ['delve', "in today's fast-paced", 'in todays fast-paced', "it's important to note", 'it is important to note', 'unlock', 'elevate', 'game-changer', 'game changer', 'navigating the world of'],
    paidCopyPaths: [],
    noPromiseTerms: ['guaranteed traffic', 'more traffic', 'rank higher', 'higher rankings', 'top rankings', 'rank #1', 'page one of google', 'first page of google', 'ai citations', 'cited by chatgpt', 'cited by ai'],
    healthClaimTerms: [],
    timeBoundPatterns: ['\\$\\s?\\d', '\\bwarrant(y|ies)\\b', '\\bopening hours\\b', '\\bopen until\\b', '\\bgrade [ABC]\\b', '\\bprice[sd]?\\b'],
    similarityThreshold: 0.55,
    readability: { maxGrade: 9, maxSentenceWords: 30, maxPassiveRatio: 0.10 },
    lazyAfterFirstH2: true,
    maxEvidenceBytes: 200 * 1024,
    evidencePathPrefix: '/assets/evidence/',
    pages: {},
    contentPlan: null,
    disabledRules: []
};

const RULES = {
    EL001: { severity: 'error', name: 'No em dashes' },
    EL002: { severity: 'error', name: 'Cites sources' },
    EL003: { severity: 'error', name: 'First-hand evidence' },
    EL004: { severity: 'error', name: 'Linked byline' },
    EL005: { severity: 'error', name: 'Honest dates' },
    EL006: { severity: 'error', name: 'H1 and title' },
    EL007: { severity: 'warn', name: 'Answer first' },
    EL008: { severity: 'warn', name: 'Multi-part coverage' },
    EL009: { severity: 'error', name: 'Scaled-content guard' },
    EL010: { severity: 'warn', name: 'Filler phrases' },
    EL011: { severity: 'error', name: 'No traffic or ranking promises' },
    EL012: { severity: 'error', name: 'Health claims need a source' },
    EL013: { severity: 'warn', name: 'Readability' },
    EL014: { severity: 'error', name: 'Images' },
    EL015: { severity: 'error', name: 'Structured data' },
    EL016: { severity: 'warn', name: 'As-of dates' },
    EL017: { severity: 'error', name: 'Links resolve' },
    EL018: { severity: 'error', name: 'Cannibalization' },
    EL019: { severity: 'warn', name: 'Pillar links' }
};

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const CAPTURE_DATE_RE = new RegExp(`\\b(${MONTHS}) \\d{1,2}, \\d{4}\\b`);
const ANY_DATE_RE = new RegExp(`\\b(${MONTHS}) \\d{1,2}, \\d{4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2} (${MONTHS}) \\d{4}\\b|\\bas of\\b`, 'i');

/* ------------------------------------------------------------------ */
/* Tiny HTML parser                                                    */
/* ------------------------------------------------------------------ */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const AUTO_CLOSE = {
    p: new Set(['p', 'div', 'section', 'article', 'ul', 'ol', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'details', 'header', 'footer', 'nav', 'aside', 'blockquote', 'form', 'main', 'pre']),
    li: new Set(['li']),
    td: new Set(['td', 'th', 'tr']),
    th: new Set(['td', 'th', 'tr']),
    tr: new Set(['tr']),
    option: new Set(['option'])
};

const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '\u2014', ndash: '\u2013',
    hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', deg: '°',
    times: '×', middot: '·', copy: '©', reg: '®', trade: '™', bull: '•',
    rarr: '→', larr: '←', harr: '↔', minus: '−', micro: 'µ', le: '≤', ge: '≥'
};

export function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ent) => {
        if (ent[0] === '#') {
            const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        const v = ENTITIES[ent.toLowerCase()];
        return v === undefined ? m : v;
    });
}

function lineAt(lineStarts, index) {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
}

export function parseHtml(html) {
    const lineStarts = [0];
    for (let i = 0; i < html.length; i++) if (html[i] === '\n') lineStarts.push(i + 1);
    const root = { type: 'el', tag: '#root', attrs: {}, children: [], parent: null, line: 1 };
    const stack = [root];
    const cur = () => stack[stack.length - 1];
    let i = 0;
    const n = html.length;
    const pushText = (text, at) => {
        if (!text) return;
        const node = { type: 'text', raw: text, text: decodeEntities(text), parent: cur(), line: lineAt(lineStarts, at) };
        cur().children.push(node);
    };
    while (i < n) {
        const lt = html.indexOf('<', i);
        if (lt === -1) { pushText(html.slice(i), i); break; }
        if (lt > i) pushText(html.slice(i, lt), i);
        if (html.startsWith('<!--', lt)) {
            const end = html.indexOf('-->', lt + 4);
            const stop = end === -1 ? n : end + 3;
            cur().children.push({ type: 'comment', text: html.slice(lt + 4, end === -1 ? n : end), parent: cur(), line: lineAt(lineStarts, lt) });
            i = stop;
            continue;
        }
        if (html[lt + 1] === '!' || html[lt + 1] === '?') {
            const end = html.indexOf('>', lt);
            i = end === -1 ? n : end + 1;
            continue;
        }
        if (html[lt + 1] === '/') {
            const end = html.indexOf('>', lt);
            const tag = html.slice(lt + 2, end === -1 ? n : end).trim().toLowerCase();
            i = end === -1 ? n : end + 1;
            for (let k = stack.length - 1; k > 0; k--) {
                if (stack[k].tag === tag) { stack.length = k; break; }
            }
            continue;
        }
        const m = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt, lt + 64));
        if (!m) { pushText('<', lt); i = lt + 1; continue; }
        const tag = m[1].toLowerCase();
        let j = lt + m[0].length;
        const attrs = {};
        // attributes
        while (j < n) {
            while (j < n && /\s/.test(html[j])) j++;
            if (html[j] === '>' ) { j++; break; }
            if (html[j] === '/' && html[j + 1] === '>') { j += 2; break; }
            const am = /^([^\s=>"'/]+)/.exec(html.slice(j, j + 256));
            if (!am) { j++; continue; }
            const name = am[1].toLowerCase();
            j += am[1].length;
            while (j < n && /\s/.test(html[j])) j++;
            let value = '';
            if (html[j] === '=') {
                j++;
                while (j < n && /\s/.test(html[j])) j++;
                const q = html[j];
                if (q === '"' || q === "'") {
                    const end = html.indexOf(q, j + 1);
                    value = html.slice(j + 1, end === -1 ? n : end);
                    j = end === -1 ? n : end + 1;
                } else {
                    const vm = /^[^\s>]+/.exec(html.slice(j, j + 2048));
                    value = vm ? vm[0] : '';
                    j += value.length;
                }
            }
            attrs[name] = decodeEntities(value);
        }
        // implicit closes
        for (let k = stack.length - 1; k > 0; k--) {
            const open = stack[k].tag;
            if (AUTO_CLOSE[open] && AUTO_CLOSE[open].has(tag)) { stack.length = k; break; }
            if (['div', 'section', 'article', 'ul', 'ol', 'table', 'main', 'body', 'details', 'figure'].includes(open)) break;
        }
        const el = { type: 'el', tag, attrs, children: [], parent: cur(), line: lineAt(lineStarts, lt) };
        cur().children.push(el);
        if (VOID.has(tag)) { i = j; continue; }
        if (RAW.has(tag)) {
            const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
            const rest = html.slice(j);
            const cm = closeRe.exec(rest);
            const body = cm ? rest.slice(0, cm.index) : rest;
            el.children.push({ type: 'text', raw: body, text: tag === 'title' || tag === 'textarea' ? decodeEntities(body) : body, parent: el, line: lineAt(lineStarts, j) });
            i = cm ? j + cm.index + cm[0].length : n;
            continue;
        }
        stack.push(el);
        i = j;
    }
    return root;
}

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

function* walk(node) {
    yield node;
    if (node.children) for (const c of node.children) yield* walk(c);
}

function parseCompound(sel) {
    const out = { tag: null, classes: [], id: null, attrs: [] };
    const re = /([a-zA-Z][a-zA-Z0-9-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:([~^$*]?=)["']?([^"'\]]*)["']?)?\]/g;
    let m;
    while ((m = re.exec(sel))) {
        if (m[1]) out.tag = m[1].toLowerCase();
        else if (m[2]) out.classes.push(m[2]);
        else if (m[3]) out.id = m[3];
        else if (m[4]) out.attrs.push({ name: m[4].toLowerCase(), op: m[5] || null, value: m[6] });
    }
    return out;
}

function matchesCompound(el, c) {
    if (el.type !== 'el') return false;
    if (c.tag && el.tag !== c.tag) return false;
    if (c.id && el.attrs.id !== c.id) return false;
    if (c.classes.length) {
        const cls = (el.attrs.class || '').split(/\s+/);
        if (!c.classes.every(x => cls.includes(x))) return false;
    }
    for (const a of c.attrs) {
        if (!(a.name in el.attrs)) return false;
        const v = el.attrs[a.name];
        if (a.op === '=' && v !== a.value) return false;
        if (a.op === '~=' && !v.split(/\s+/).includes(a.value)) return false;
        if (a.op === '^=' && !v.startsWith(a.value)) return false;
        if (a.op === '$=' && !v.endsWith(a.value)) return false;
        if (a.op === '*=' && !v.includes(a.value)) return false;
    }
    return true;
}

export function qsa(root, selector) {
    const results = [];
    for (const group of selector.split(',')) {
        const parts = group.trim().split(/\s+/).map(parseCompound);
        if (!parts.length) continue;
        const last = parts[parts.length - 1];
        for (const node of walk(root)) {
            if (!matchesCompound(node, last)) continue;
            let k = parts.length - 2;
            let p = node.parent;
            while (k >= 0 && p) {
                if (matchesCompound(p, parts[k])) k--;
                p = p.parent;
            }
            if (k < 0 && !results.includes(node)) results.push(node);
        }
    }
    return results;
}

const qs = (root, sel) => qsa(root, sel)[0] || null;

function isHidden(el) {
    for (let p = el; p; p = p.parent) {
        if (p.type !== 'el') continue;
        if ('hidden' in p.attrs || p.attrs['aria-hidden'] === 'true') return true;
        if (['script', 'style', 'template', 'head'].includes(p.tag)) return true;
    }
    return false;
}

function textOf(node, { skipHidden = true } = {}) {
    let out = '';
    for (const x of walk(node)) {
        if (x.type === 'text' && x.parent && x.parent.tag !== 'script' && x.parent.tag !== 'style') {
            if (skipHidden && isHidden(x.parent)) continue;
            out += x.text + ' ';
        }
    }
    return out.replace(/\s+/g, ' ').trim();
}

function visibleTextNodes(root) {
    const nodes = [];
    for (const x of walk(root)) {
        if (x.type !== 'text' || !x.parent) continue;
        if (isHidden(x.parent)) continue;
        if (!x.text.trim()) continue;
        nodes.push(x);
    }
    return nodes;
}

function ancestors(el) {
    const out = [];
    for (let p = el.parent; p; p = p.parent) out.push(p);
    return out;
}

function contentRoot(doc, config) {
    return qs(doc, config.contentSelector || 'main') || qs(doc, 'body') || doc;
}

function contentText(doc, config) {
    const main = contentRoot(doc, config);
    let out = '';
    for (const x of walk(main)) {
        if (x.type !== 'text' || !x.parent) continue;
        if (isHidden(x.parent)) continue;
        if (ancestors(x).some(a => ['header', 'nav', 'footer'].includes(a.tag))) continue;
        out += x.text + ' ';
    }
    return out.replace(/\s+/g, ' ').trim();
}

function words(text) {
    return (text.toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) || []);
}

function jsonLdBlocks(doc) {
    const blocks = [];
    for (const s of qsa(doc, 'script[type=application/ld+json]')) {
        const raw = s.children.map(c => c.raw).join('');
        try {
            blocks.push({ line: s.line, data: JSON.parse(raw), error: null });
        } catch (e) {
            blocks.push({ line: s.line, data: null, error: e.message });
        }
    }
    return blocks;
}

function flattenLd(data) {
    const out = [];
    const visit = (d) => {
        if (!d || typeof d !== 'object') return;
        if (Array.isArray(d)) { d.forEach(visit); return; }
        if (d['@graph']) visit(d['@graph']);
        if (d['@type']) out.push(d);
    };
    visit(data);
    return out;
}

const typesOf = (node) => [].concat(node['@type'] || []);

function hostOf(href) {
    try { return new URL(href).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}

function domainMatches(host, domains) {
    return !!host && domains.some(d => host === d || host.endsWith('.' + d));
}

/* ------------------------------------------------------------------ */
/* Readability                                                         */
/* ------------------------------------------------------------------ */

function syllables(word) {
    let w = word.toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return 0;
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return Math.max(1, m ? m.length : 1);
}

function sentencesOf(text) {
    return text
        .replace(/\b(e\.g|i\.e|vs|etc|approx|Dr|Mr|Ms|No)\./gi, '$1')
        .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
        .map(s => s.trim())
        .filter(s => words(s).length >= 3);
}

export function readability(text) {
    const sents = sentencesOf(text);
    const ws = words(text);
    if (!sents.length || !ws.length) return { grade: 0, long: [], passiveRatio: 0, sentences: 0 };
    const syl = ws.reduce((a, w) => a + syllables(w), 0);
    const grade = 0.39 * (ws.length / sents.length) + 11.8 * (syl / ws.length) - 15.59;
    const long = sents.filter(s => words(s).length > 30);
    const passiveRe = /\b(is|are|was|were|be|been|being|gets|got)\s+(\w+ly\s+)?\w+(ed|en)\b/i;
    const passive = sents.filter(s => passiveRe.test(s)).length;
    return { grade: Math.round(grade * 10) / 10, long, passiveRatio: passive / sents.length, sentences: sents.length };
}

/* ------------------------------------------------------------------ */
/* Similarity corpus                                                   */
/* ------------------------------------------------------------------ */

function shingles(text, k = 5) {
    const w = words(text);
    const set = new Set();
    for (let i = 0; i + k <= w.length; i++) set.add(w.slice(i, i + k).join(' '));
    return set;
}

function jaccard(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    const [small, big] = a.size < b.size ? [a, b] : [b, a];
    for (const x of small) if (big.has(x)) inter++;
    return inter / (a.size + b.size - inter);
}

/* ------------------------------------------------------------------ */
/* Lint one document                                                   */
/* ------------------------------------------------------------------ */

/**
 * @param {object} opts
 * @param {string} opts.file     repo-relative file name (or URL)
 * @param {string} opts.html
 * @param {object} opts.config
 * @param {string} [opts.rootDir] repo root for resolving internal links and image sizes
 * @param {Map<string,Set>} [opts.corpus] file -> shingle set for EL009
 * @param {string|null} [opts.baseHtml] the base-branch version of this file for EL005
 * @param {boolean} [opts.isUrl]
 */
export function lintDocument(opts) {
    const { file, html, config } = opts;
    const rootDir = opts.rootDir || process.cwd();
    const doc = parseHtml(html);
    const findings = [];
    const pageKey = path.basename(file.split('?')[0].split('#')[0]) || 'index.html';
    const pageCfg = (config.pages || {})[pageKey] || {};
    const add = (rule, line, message, suggestion = '') => {
        if ((config.disabledRules || []).includes(rule)) return;
        const severity = (config.severityOverrides || {})[rule] || RULES[rule].severity;
        findings.push({ file, rule, severity, line: line || 1, message, suggestion });
    };

    const body = qs(doc, 'body') || doc;
    const main = contentRoot(doc, config);
    const titleEl = qs(doc, 'title');
    const title = titleEl ? textOf(titleEl, { skipHidden: false }) : '';
    const metaDesc = qs(doc, 'meta[name=description]');
    const anchors = qsa(body, 'a').filter(a => a.attrs.href !== undefined);
    const ld = jsonLdBlocks(doc);
    const ldNodes = ld.flatMap(b => flattenLd(b.data));
    const blocksSel = 'p, li, td, th, dd, figcaption, summary, caption, blockquote';

    /* EL001 em dashes */
    {
        const dashRe = /\u2014|\s\u2013\s|\s--\s/;
        const check = (text, line, where) => {
            if (dashRe.test(text)) {
                const m = text.match(/.{0,30}(\u2014|\s\u2013\s|\s--\s).{0,30}/);
                add('EL001', line, `Dash used as punctuation in ${where}: "${(m ? m[0] : text).trim()}"`, 'Rewrite with a comma, colon, period or parentheses.');
            }
        };
        for (const t of visibleTextNodes(body)) check(t.text, t.line, 'visible text');
        if (titleEl) check(title, titleEl.line, '<title>');
        if (metaDesc) check(metaDesc.attrs.content || '', metaDesc.line, 'meta description');
        for (const img of qsa(body, 'img')) if (img.attrs.alt) check(img.attrs.alt, img.line, 'image alt text');
    }

    /* EL002 sources */
    {
        const primary = config.primaryDomains || [];
        const authoritative = anchors.filter(a => domainMatches(hostOf(a.attrs.href), primary));
        const uniqueHosts = new Set(authoritative.map(a => a.attrs.href));
        if (uniqueHosts.size < (config.minAuthoritativeLinks ?? 2)) {
            add('EL002', (main && main.line) || 1, `Only ${uniqueHosts.size} outbound link(s) to primary or authoritative domains; at least ${config.minAuthoritativeLinks ?? 2} required.`, 'Cite the manufacturer, standards body or official data source directly.');
        }
        const numRe = /(\d[\d,.]*\s?%|\$\s?\d)/;
        for (const blk of qsa(main, blocksSel)) {
            if (isHidden(blk)) continue;
            // only the innermost block
            if (qsa(blk, blocksSel).some(x => x !== blk)) continue;
            const text = textOf(blk);
            if (!numRe.test(text)) continue;
            const linked = qsa(blk, 'a').some(a => /^https?:/i.test(a.attrs.href || ''))
                || [blk, ...ancestors(blk)].some(a => a.type === 'el' && ('data-source' in a.attrs));
            const sibling = blk.tag === 'figcaption' || blk.tag === 'caption';
            if (!linked && !sibling) {
                add('EL002', blk.line, `Number without a source in the same block: "${text.slice(0, 80)}"`, 'Add a link to the source in this paragraph, or a data-source attribute.');
            }
        }
    }

    /* EL003 evidence figure */
    {
        const figs = qsa(body, 'figure[data-evidence]');
        const good = figs.filter(f => {
            const img = qs(f, 'img');
            const cap = qs(f, 'figcaption');
            if (!img || !cap) return false;
            const capText = textOf(cap, { skipHidden: false });
            const hasUrl = qsa(cap, 'a').some(a => /^https?:/i.test(a.attrs.href || '')) || /https?:\/\//.test(capText);
            return hasUrl && CAPTURE_DATE_RE.test(capText);
        });
        if (!good.length) {
            add('EL003', (main && main.line) || 1, figs.length
                ? 'Evidence figure is missing an img, a source URL in the figcaption, or a capture date (Month D, YYYY).'
                : 'No first-hand evidence: add at least one <figure data-evidence> with an img and a figcaption holding the source URL and capture date.',
            'Use a real screenshot or photo captured during research. Never decoration.');
        }
    }

    /* EL004 byline */
    {
        const by = qsa(body, config.bylineSelector || '.author-byline a').filter(a => !isHidden(a));
        const ok = by.filter(a => {
            const href = a.attrs.href || '';
            if (!href) return false;
            if (config.authorPages && config.authorPages.length) {
                const clean = href.replace(/^https?:\/\/[^/]+/, '').split('#')[0];
                return config.authorPages.some(p => clean === p || clean.startsWith(p));
            }
            return true;
        });
        if (!ok.length) add('EL004', (main && main.line) || 1, `No byline linked to an author or team page (selector "${config.bylineSelector}").`, `Add a byline that links to ${(config.authorPages || ['the author page']).join(' or ')}.`);
    }

    /* EL005 honest dates */
    {
        const modified = ldNodes.map(x => x.dateModified).filter(Boolean);
        const visible = [];
        for (const el of walk(body)) {
            if (el.type !== 'el' || isHidden(el)) continue;
            if (el.tag === 'time' && (el.attrs.itemprop === 'dateModified' || /\bdate-modified\b/.test(el.attrs.class || ''))) visible.push(el.attrs.datetime || textOf(el));
            else if ('data-date-modified' in el.attrs) visible.push(el.attrs['data-date-modified'] || textOf(el));
        }
        const norm = (d) => String(d).slice(0, 10);
        if (modified.length) {
            if (!visible.length) {
                add('EL005', 1, `JSON-LD dateModified (${norm(modified[0])}) is not shown on the page.`, 'Show it, for example <time class="date-modified" datetime="YYYY-MM-DD">Month D, YYYY</time>.');
            } else if (!modified.every(d => visible.map(norm).includes(norm(d)))) {
                add('EL005', 1, `JSON-LD dateModified (${modified.map(norm).join(', ')}) does not match the visible date (${visible.map(norm).join(', ')}).`, 'Keep both dates identical.');
            }
        }
        if (opts.baseHtml) {
            const baseDoc = parseHtml(opts.baseHtml);
            const baseMod = flattenLd(jsonLdBlocks(baseDoc).map(b => b.data)).map(x => x.dateModified).filter(Boolean).map(norm);
            const changedDate = modified.length && baseMod.length && modified.map(norm).some(d => !baseMod.includes(d));
            if (changedDate) {
                const a = words(contentText(baseDoc, config));
                const b = words(contentText(doc, config));
                const count = (arr) => arr.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
                const ca = count(a), cb = count(b);
                let diff = 0;
                for (const [w, c] of cb) diff += Math.max(0, c - (ca.get(w) || 0));
                for (const [w, c] of ca) diff += Math.max(0, c - (cb.get(w) || 0));
                if (diff < 50) add('EL005', 1, `dateModified changed (${baseMod[0]} to ${norm(modified[0])}) but only about ${diff} visible words changed: date bump without substantive change.`, 'Revert the date, or make the real content change first.');
            }
        }
    }

    /* EL006 h1 and title */
    {
        const h1s = qsa(body, 'h1').filter(h => !isHidden(h));
        if (h1s.length !== 1) add('EL006', h1s[0] ? h1s[0].line : 1, `Found ${h1s.length} visible H1 elements; exactly one required.`);
        if (!title) add('EL006', 1, 'Missing <title>.');
        else if (title.length < 30 || title.length > 65) add('EL006', titleEl.line, `Title is ${title.length} characters ("${title}"); keep it between 30 and 65.`);
        const bait = (config.clickbaitTerms || []).filter(t => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(`${title} ${h1s.map(h => textOf(h)).join(' ')}`));
        if (bait.length) add('EL006', titleEl ? titleEl.line : 1, `Clickbait term(s) in title or H1: ${bait.join(', ')}.`, 'Write a descriptive title that does not exaggerate.');
    }

    /* EL007 answer first */
    {
        const h1 = qsa(body, 'h1').find(h => !isHidden(h));
        const entity = pageCfg.primaryEntity || (pageCfg.queries || [])[0];
        if (h1 && entity) {
            let after = '';
            let seen = false;
            for (const x of walk(body)) {
                if (x === h1) { seen = true; continue; }
                if (!seen || x.type !== 'text' || !x.parent || isHidden(x.parent) || ancestors(x).includes(h1)) continue;
                after += x.text + ' ';
                if (words(after).length > 90) break;
            }
            const first70 = words(after).slice(0, 70).join(' ');
            const entityWords = words(entity).filter(w => w.length > 2);
            const hasEntity = entityWords.every(w => first70.includes(w.replace(/s$/, '')));
            const hasAnswer = /\b(is|are|shows?|uses?|means?|lets?|helps?|checks?|turns?|fills?|works?)\b/.test(first70);
            if (!hasEntity || !hasAnswer) add('EL007', h1.line, `The first 70 words after the H1 ${!hasEntity ? `do not name "${entity}"` : 'do not give a direct answer sentence'}.`, 'Open with one sentence that answers the main query.');
        }
    }

    /* EL008 multi-part coverage */
    {
        const heads = qsa(body, 'h2, h3').filter(h => !isHidden(h)).map(h => words(textOf(h)).join(' '));
        for (const q of pageCfg.queries || []) {
            const parts = q.split(/\b(?:and|vs|versus|or|with)\b/i).map(s => s.trim()).filter(Boolean);
            if (parts.length < 2) continue;
            for (const part of parts) {
                const pw = words(part).filter(w => w.length > 2 && !['how', 'the', 'what', 'why', 'for', 'your', 'can'].includes(w));
                if (!pw.length) continue;
                const covered = heads.some(h => pw.every(w => h.includes(w.replace(/s$/, ''))));
                if (!covered) add('EL008', 1, `Query "${q}": part "${part}" has no H2 or H3 of its own.`, 'Give every part of a multi-part query its own labeled section.');
            }
        }
    }

    /* EL009 scaled content */
    if (opts.corpus && opts.corpus.size) {
        const mine = shingles(contentText(doc, config));
        let worst = { file: null, score: 0 };
        for (const [other, set] of opts.corpus) {
            if (other === file || path.basename(other) === pageKey) continue;
            const s = jaccard(mine, set);
            if (s > worst.score) worst = { file: other, score: s };
        }
        if (worst.score > (config.similarityThreshold ?? 0.55)) {
            add('EL009', 1, `5-word shingle similarity ${worst.score.toFixed(2)} with ${worst.file} (limit ${config.similarityThreshold ?? 0.55}).`, 'Rewrite with original information, or merge the pages.');
        }
    }

    /* EL010 filler */
    {
        const text = contentText(doc, config).toLowerCase();
        for (const phrase of config.fillerPhrases || []) {
            const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
            if (re.test(text)) add('EL010', 1, `Filler phrase: "${phrase}".`, 'Say the plain thing instead.');
        }
    }

    /* EL011 promises in paid copy */
    {
        const scoped = (config.paidCopyPaths || []).some(p => ('/' + file.replace(/\\/g, '/')).includes(p));
        if (scoped) {
            const text = contentText(doc, config).toLowerCase();
            for (const term of config.noPromiseTerms || []) {
                if (text.includes(term.toLowerCase())) add('EL011', 1, `Promise of traffic, ranking or AI-citation lift in paid copy: "${term}".`, 'Describe what the listing includes, not outcomes we cannot promise.');
            }
        }
    }

    /* EL012 health claims */
    if ((config.healthClaimTerms || []).length) {
        for (const blk of qsa(main, blocksSel)) {
            if (isHidden(blk) || qsa(blk, blocksSel).some(x => x !== blk)) continue;
            const text = textOf(blk).toLowerCase();
            const hit = config.healthClaimTerms.find(t => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
            if (!hit) continue;
            const linked = qsa(blk, 'a').some(a => /^https?:/i.test(a.attrs.href || '') && domainMatches(hostOf(a.attrs.href), config.healthSourceDomains || config.primaryDomains || []));
            if (!linked) add('EL012', blk.line, `Health claim "${hit}" without an official or peer-reviewed source in the same paragraph.`, 'Link the source, or remove the claim.');
        }
    }

    /* EL013 readability */
    {
        const prose = qsa(main, 'p, li').filter(b => !isHidden(b) && !ancestors(b).some(a => ['nav', 'footer', 'header'].includes(a.tag))).map(b => textOf(b).trim()).filter(Boolean).map(t => (/[.!?:]$/.test(t) ? t : t + '.')).join(' ');
        const r = readability(prose);
        const lim = config.readability || {};
        if (r.sentences >= 5) {
            if (r.grade > (lim.maxGrade ?? 9)) add('EL013', 1, `Flesch-Kincaid grade ${r.grade} (target ${lim.maxGrade ?? 9} or lower).`, 'Shorter sentences and plainer words.');
            if (r.long.length) add('EL013', 1, `${r.long.length} sentence(s) over ${lim.maxSentenceWords ?? 30} words, for example: "${r.long[0].slice(0, 90)}..."`, 'Split long sentences.');
            if (r.passiveRatio > (lim.maxPassiveRatio ?? 0.1)) add('EL013', 1, `About ${Math.round(r.passiveRatio * 100)}% of sentences look passive (target 10% or less).`, 'Name who does what.');
        }
    }

    /* EL014 images */
    {
        let afterFirstH2 = false;
        for (const el of walk(body)) {
            if (el.type !== 'el') continue;
            if (el.tag === 'h2') afterFirstH2 = true;
            if (el.tag !== 'img') continue;
            const a = el.attrs;
            const src = a.src || '';
            const problems = [];
            if (a.alt === undefined || (!a.alt.trim() && a.role !== 'presentation')) problems.push('alt text');
            if (!a.width || !a.height) problems.push('width and height');
            if ((config.lazyAfterFirstH2 !== false) && afterFirstH2 && a.loading !== 'lazy') problems.push('loading="lazy"');
            const isEvidence = src.startsWith(config.evidencePathPrefix || '/assets/evidence/') || ancestors(el).some(p => p.type === 'el' && p.tag === 'figure' && 'data-evidence' in p.attrs);
            if (isEvidence) {
                if (!/\.webp(\?|$)/i.test(src)) problems.push('WebP format for screenshots');
                if (!opts.isUrl && src.startsWith('/')) {
                    const local = path.join(rootDir, src.split('?')[0]);
                    if (fs.existsSync(local)) {
                        const size = fs.statSync(local).size;
                        if (size > (config.maxEvidenceBytes ?? 204800)) problems.push(`a file under ${Math.round((config.maxEvidenceBytes ?? 204800) / 1024)} KB (is ${Math.round(size / 1024)} KB)`);
                    } else problems.push(`an existing file (${src} not found)`);
                }
            }
            if (problems.length) add('EL014', el.line, `Image ${src || '(no src)'} needs ${problems.join(', ')}.`);
        }
    }

    /* EL015 structured data */
    {
        for (const b of ld) if (b.error) add('EL015', b.line, `Invalid JSON-LD: ${b.error}`);
        const pageTypes = config.pageTypes || DEFAULT_CONFIG.pageTypes;
        const main15 = ldNodes.filter(x => typesOf(x).some(t => pageTypes.includes(t) && t !== 'FAQPage'));
        if (!main15.length) add('EL015', 1, `No ${pageTypes.filter(t => t !== 'FAQPage').join(' / ')} node in JSON-LD.`);
        else if (!main15.some(x => x.author && x.datePublished && x.dateModified)) {
            const x = main15[0];
            const missing = ['author', 'datePublished', 'dateModified'].filter(k => !x[k]);
            add('EL015', 1, `${typesOf(x).join('/')} JSON-LD is missing ${missing.join(', ')}.`);
        }
        const hasVideo = qsa(body, 'video, iframe[src*=youtube], iframe[src*=vimeo], [data-video-id]').some(v => !isHidden(v) && (v.tag !== 'figure' || (v.attrs['data-video-id'] || '').trim()))
            || qsa(body, '.video-explainer').some(v => (v.attrs['data-video-id'] || '').trim());
        const videos = ldNodes.filter(x => typesOf(x).includes('VideoObject'));
        if (hasVideo && !videos.length) add('EL015', 1, 'A video is embedded but there is no VideoObject JSON-LD.');
        for (const v of videos) {
            const missing = ['name', 'description', 'thumbnailUrl', 'uploadDate', 'duration'].filter(k => !v[k]);
            if (!v.contentUrl && !v.embedUrl) missing.push('contentUrl or embedUrl');
            if (missing.length) add('EL015', 1, `VideoObject "${v.name || ''}" is missing ${missing.join(', ')}.`);
        }
        const visibleText = textOf(body).toLowerCase().replace(/\s+/g, ' ');
        for (const faq of ldNodes.filter(x => typesOf(x).includes('FAQPage'))) {
            for (const q of [].concat(faq.mainEntity || [])) {
                const name = String(q.name || '').toLowerCase().replace(/\s+/g, ' ').trim();
                if (name && !visibleText.includes(name)) add('EL015', 1, `FAQPage question is not visible on the page: "${q.name}".`, 'Mark up only FAQs shown on the page.');
            }
        }
    }

    /* EL016 as-of dates */
    {
        const pats = (config.timeBoundPatterns || []).map(p => new RegExp(p, 'i'));
        for (const blk of qsa(main, blocksSel)) {
            if (isHidden(blk) || qsa(blk, blocksSel).some(x => x !== blk)) continue;
            const text = textOf(blk);
            if (!pats.some(p => p.test(text))) continue;
            const scope = [text, ...ancestors(blk).filter(a => a.type === 'el' && ['table', 'figure', 'section'].includes(a.tag)).slice(0, 1).map(a => {
                const cap = qs(a, 'caption, figcaption');
                return cap ? textOf(cap) : '';
            }), blk.tag === 'summary' && blk.parent && blk.parent.tag === 'details' ? textOf(blk.parent) : ''].join(' ');
            if (!ANY_DATE_RE.test(scope)) add('EL016', blk.line, `Time-bound fact without an "as of" date: "${text.slice(0, 80)}"`, 'Add "as of Month D, YYYY" or the date the source was checked.');
        }
    }

    /* EL017 internal links */
    {
        const ids = new Set();
        for (const el of walk(doc)) if (el.type === 'el' && el.attrs.id) ids.add(el.attrs.id);
        for (const a of anchors) {
            const href = a.attrs.href.trim();
            if (!href || /^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
            if (href.startsWith('#')) {
                const id = decodeURIComponent(href.slice(1));
                if (id && !ids.has(id)) add('EL017', a.line, `Same-page link to missing id "${href}".`);
                continue;
            }
            if (/^https?:/i.test(href)) {
                const host = hostOf(href);
                if (!(config.siteHosts || []).includes(host)) continue;
            }
            if (opts.isUrl) continue;
            const pathname = href.replace(/^https?:\/\/[^/]+/i, '').split('#')[0].split('?')[0];
            if (!resolveInternal(pathname, rootDir, file)) add('EL017', a.line, `Internal link does not resolve: ${href}`);
        }
    }

    /* EL018 cannibalization: computed across the whole config, reported on the page */
    {
        const owners = queryOwners(config);
        for (const q of pageCfg.queries || []) {
            const key = normQuery(q);
            const list = owners.get(key) || [];
            if (list.length > 1) add('EL018', 1, `Target query "${q}" is mapped to more than one URL: ${list.join(', ')}.`, 'Each query gets exactly one page.');
        }
    }

    /* EL019 pillar links */
    {
        const hrefs = new Set(anchors.map(a => normalizeHref(a.attrs.href)));
        if (pageCfg.pillar) {
            if (!hrefs.has(pageCfg.pillar)) add('EL019', 1, `Supporting page does not link back to its pillar /${pageCfg.pillar}.`);
        }
        const supporting = Object.entries(config.pages || {}).filter(([, v]) => v.pillar === pageKey).map(([k]) => k);
        for (const s of supporting) if (!hrefs.has(s)) add('EL019', 1, `Pillar page does not link to supporting page /${s}.`);
    }

    return findings;
}

function normalizeHref(href) {
    const p = href.replace(/^https?:\/\/[^/]+/i, '').split('#')[0].split('?')[0].replace(/^\//, '');
    return p === '' ? 'index.html' : p;
}

function normQuery(q) { return words(q).join(' '); }

function queryOwners(config) {
    const owners = new Map();
    const add = (q, page) => {
        const k = normQuery(q);
        if (!owners.has(k)) owners.set(k, []);
        if (!owners.get(k).includes(page)) owners.get(k).push(page);
    };
    for (const [page, v] of Object.entries(config.pages || {})) for (const q of v.queries || []) add(q, page);
    if (config._contentPlan) for (const [page, v] of Object.entries(config._contentPlan)) for (const q of (v.queries || [])) add(q, page);
    return owners;
}

function resolveInternal(pathname, rootDir, fromFile) {
    let p = pathname;
    if (!p.startsWith('/')) p = path.posix.join('/', path.posix.dirname(fromFile.replace(/\\/g, '/')), p);
    if (p === '/' || p === '') return fs.existsSync(path.join(rootDir, 'index.html'));
    const local = path.join(rootDir, decodeURIComponent(p));
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return true;
    if (fs.existsSync(local + '.html')) return true;
    if (fs.existsSync(path.join(local, 'index.html'))) return true;
    return false;
}

/* ------------------------------------------------------------------ */
/* Safe fixes                                                          */
/* ------------------------------------------------------------------ */

// Only rewrites a dash when the rewrite is unambiguous: a heading-like
// "Topic, em dash, Subtitle" inside <title>, h1 to h6 or summary becomes "Topic: Subtitle".
export function safeFix(html) {
    let changed = 0;
    const out = html.replace(/(<(title|h[1-6]|summary)\b[^>]*>)([^<]*?)\s(?:\u2014|&mdash;|&#8212;)\s([^<]*?)(<\/\2>)/gi, (m, open, tag, a, b, close) => {
        changed++;
        return `${open}${a}: ${b}${close}`;
    });
    return { html: out, changed };
}

/* ------------------------------------------------------------------ */
/* Files, config and git                                               */
/* ------------------------------------------------------------------ */

function globToRegExp(glob) {
    let re = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
        else if (c === '*') re += '[^/]*';
        else if (c === '?') re += '[^/]';
        else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${re}$`);
}

function listFiles(rootDir, globs, exclude = []) {
    const res = [];
    const regs = globs.map(globToRegExp);
    const ex = exclude.map(globToRegExp);
    const deep = globs.some(g => g.includes('/'));
    const visit = (dir, rel) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
            const r = rel ? `${rel}/${ent.name}` : ent.name;
            if (ent.isDirectory()) { if (deep) visit(path.join(dir, ent.name), r); continue; }
            if (regs.some(x => x.test(r)) && !ex.some(x => x.test(r))) res.push(r);
        }
    };
    visit(rootDir, '');
    return res.sort();
}

export function loadConfig(configPath) {
    let user = {};
    if (configPath && fs.existsSync(configPath)) user = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const cfg = { ...DEFAULT_CONFIG, ...user, readability: { ...DEFAULT_CONFIG.readability, ...(user.readability || {}) } };
    if (cfg.contentPlan && configPath) {
        const planPath = path.resolve(path.dirname(configPath), cfg.contentPlan);
        if (fs.existsSync(planPath)) {
            const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
            cfg._contentPlan = plan.pages || plan;
        }
    }
    return cfg;
}

function git(args, cwd) {
    try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}

function resolveBase(cfg, cliBase, cwd) {
    const candidates = [cliBase, process.env.EDITORIAL_LINT_BASE, `origin/${cfg.baseBranch}`, cfg.baseBranch].filter(Boolean);
    for (const c of candidates) if (git(['rev-parse', '--verify', '--quiet', c], cwd)) return c;
    return null;
}

function baseVersion(base, file, cwd) {
    if (!base) return null;
    return git(['show', `${base}:${file}`], cwd);
}

function changedFiles(base, cwd) {
    if (!base) return [];
    const out = git(['diff', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`], cwd) ?? git(['diff', '--name-only', '--diff-filter=ACMR', base], cwd);
    return out ? out.split('\n').map(s => s.trim()).filter(Boolean) : [];
}

async function checkExternal(findings, file, html) {
    const doc = parseHtml(html);
    const hrefs = [...new Set(qsa(doc, 'a').map(a => a.attrs.href || '').filter(h => /^https?:/i.test(h)))];
    await Promise.all(hrefs.map(async (href) => {
        try {
            let res = await fetch(href, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15000) });
            if (res.status === 405 || res.status === 403) res = await fetch(href, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000) });
            if (res.status >= 400) findings.push({ file, rule: 'EL017', severity: 'error', line: 1, message: `External link returned ${res.status}: ${href}`, suggestion: 'Replace or remove the link.' });
        } catch (e) {
            findings.push({ file, rule: 'EL017', severity: 'warn', line: 1, message: `External link could not be checked (${e.name}): ${href}`, suggestion: '' });
        }
    }));
}

/* ------------------------------------------------------------------ */
/* Self-test                                                           */
/* ------------------------------------------------------------------ */

function selfTest() {
    const dir = path.join(SCRIPT_DIR, '__fixtures__', 'editorial-lint');
    const baseCfg = loadConfig(path.join(dir, 'config.json'));
    let failures = 0, checks = 0;
    const rules = fs.readdirSync(dir).filter(d => /^EL\d{3}$/.test(d)).sort();
    for (const rule of Object.keys(RULES)) {
        if (!rules.includes(rule)) { console.log(`FAIL ${rule}: no fixtures`); failures++; }
    }
    for (const rule of rules) {
        const rdir = path.join(dir, rule);
        let cfg = baseCfg;
        if (fs.existsSync(path.join(rdir, 'config.json'))) {
            const extra = JSON.parse(fs.readFileSync(path.join(rdir, 'config.json'), 'utf8'));
            cfg = { ...baseCfg, ...extra, pages: { ...baseCfg.pages, ...(extra.pages || {}) } };
        }
        const corpus = new Map();
        const corpusDir = path.join(rdir, 'corpus');
        if (fs.existsSync(corpusDir)) {
            for (const f of fs.readdirSync(corpusDir)) {
                const html = fs.readFileSync(path.join(corpusDir, f), 'utf8');
                corpus.set(`corpus/${f}`, shingles(contentText(parseHtml(html), cfg)));
            }
        }
        const cases = fs.readdirSync(rdir).filter(f => /^(pass|fail)(-[\w-]+)?\.html$/.test(f)).sort();
        for (const need of ['pass.html', 'fail.html']) {
            if (!cases.includes(need)) { console.log(`FAIL ${rule}: missing ${need}`); failures++; }
        }
        for (const name of cases) {
            const kind = name.startsWith('pass') ? 'pass' : 'fail';
            const basePath = path.join(rdir, name.replace(/\.html$/, '.base.html'));
            const findings = lintDocument({
                file: name,
                html: fs.readFileSync(path.join(rdir, name), 'utf8'),
                config: cfg,
                rootDir: rdir,
                corpus,
                baseHtml: fs.existsSync(basePath) ? fs.readFileSync(basePath, 'utf8') : null
            }).filter(x => x.rule === rule);
            checks++;
            const ok = kind === 'pass' ? findings.length === 0 : findings.length > 0;
            if (!ok) {
                failures++;
                console.log(`FAIL ${rule} ${name}: expected ${kind === 'pass' ? 'no findings' : 'a finding'}, got ${findings.length}`);
                for (const x of findings) console.log(`     ${x.message}`);
            } else console.log(`ok   ${rule} ${name}`);
        }
    }
    // A clean page must have zero errors under every rule.
    const clean = path.join(dir, '_clean', 'pass.html');
    if (fs.existsSync(clean)) {
        checks++;
        const errs = lintDocument({ file: 'pass.html', html: fs.readFileSync(clean, 'utf8'), config: baseCfg, rootDir: path.join(dir, '_clean'), corpus: new Map() }).filter(x => x.severity === 'error' || x.severity === 'warn');
        if (errs.length) { failures++; console.log(`FAIL _clean/pass.html: ${errs.length} finding(s)`); errs.forEach(x => console.log(`     ${x.rule} ${x.message}`)); }
        else console.log('ok   _clean/pass.html has no findings');
    } else { failures++; console.log('FAIL _clean/pass.html missing'); }
    // Fixer check.
    checks++;
    const fx = safeFix('<h2>Clean your screen \u2014 step by step</h2><p>Keep this \u2014 here.</p>');
    if (fx.html !== '<h2>Clean your screen: step by step</h2><p>Keep this \u2014 here.</p>') { failures++; console.log('FAIL --fix heading rewrite'); } else console.log('ok   --fix rewrites heading dashes only');
    console.log(`\n${checks - failures}/${checks} self-test checks passed`);
    return failures === 0;
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
    const o = { files: [], json: false, fix: false, changed: false, net: false, url: null, base: null, config: null, selfTest: false, summary: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--json') o.json = true;
        else if (a === '--fix') o.fix = true;
        else if (a === '--changed') o.changed = true;
        else if (a === '--net') o.net = true;
        else if (a === '--self-test') o.selfTest = true;
        else if (a === '--summary') o.summary = true;
        else if (a === '--new-only') o.newOnly = true;
        else if (a === '--url') o.url = argv[++i];
        else if (a === '--base') o.base = argv[++i];
        else if (a === '--config') o.config = argv[++i];
        else if (a === '--help' || a === '-h') o.help = true;
        else o.files.push(a);
    }
    return o;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log('node scripts/editorial-lint.mjs [files|globs] [--json] [--fix] [--changed] [--net] [--url URL] [--base REF] [--config PATH] [--summary] [--new-only] [--self-test]');
        return 0;
    }
    if (args.selfTest) return selfTest() ? 0 : 1;

    const cwd = process.cwd();
    const configPath = args.config || path.join(cwd, 'editorial-lint.config.json');
    const config = loadConfig(configPath);
    const findings = [];

    if (args.url) {
        const res = await fetch(args.url, { signal: AbortSignal.timeout(30000) });
        const html = await res.text();
        findings.push(...lintDocument({ file: args.url, html, config, rootDir: cwd, isUrl: true }));
        if (args.net) await checkExternal(findings, args.url, html);
        return report(findings, args, 1);
    }

    const all = listFiles(cwd, config.contentGlobs, config.exclude);
    const base = resolveBase(config, args.base, cwd);
    let targets;
    if (args.changed) {
        const changed = new Set(changedFiles(base, cwd));
        targets = all.filter(f => changed.has(f));
        if (!base) console.error('editorial-lint: no base branch found; --changed has nothing to compare against.');
    } else if (args.files.length) {
        const regs = args.files.map(f => globToRegExp(f.replace(/^\.\//, '')));
        targets = all.filter(f => regs.some(r => r.test(f)));
        for (const f of args.files) if (!/[*?]/.test(f) && !targets.includes(f.replace(/^\.\//, '')) && fs.existsSync(f)) targets.push(f.replace(/^\.\//, ''));
    } else targets = all;

    const corpus = new Map();
    for (const f of all) corpus.set(f, shingles(contentText(parseHtml(fs.readFileSync(path.join(cwd, f), 'utf8')), config)));

    for (const f of targets) {
        let html = fs.readFileSync(path.join(cwd, f), 'utf8');
        if (args.fix) {
            const r = safeFix(html);
            if (r.changed) { fs.writeFileSync(path.join(cwd, f), r.html); html = r.html; console.error(`editorial-lint: fixed ${r.changed} heading dash(es) in ${f}`); }
        }
        const baseHtml = baseVersion(base, f, cwd);
        let found = lintDocument({ file: f, html, config, rootDir: cwd, corpus, baseHtml });
        if (args.newOnly && baseHtml) {
            // Ratchet: on a page that already exists on the base branch, report only
            // findings that the base version of the same page did not already have.
            const before = new Map();
            for (const x of lintDocument({ file: f, html: baseHtml, config, rootDir: cwd, corpus, baseHtml: null })) {
                const k = `${x.rule}|${x.message}`;
                before.set(k, (before.get(k) || 0) + 1);
            }
            const kept = [];
            let carried = 0;
            for (const x of found) {
                const k = `${x.rule}|${x.message}`;
                if (before.get(k)) { before.set(k, before.get(k) - 1); carried++; } else kept.push(x);
            }
            if (carried) console.error(`editorial-lint: ${f}: ${carried} finding(s) already on the base branch not shown (--new-only).`);
            found = kept;
        }
        findings.push(...found);
        if (args.net) await checkExternal(findings, f, html);
    }
    return report(findings, args, targets.length);
}

function report(findings, args, fileCount) {
    const errors = findings.filter(f => f.severity === 'error').length;
    const warns = findings.length - errors;
    if (args.json) {
        console.log(JSON.stringify(findings, null, 2));
    } else if (args.summary) {
        const byRule = {};
        for (const f of findings) {
            const r = (byRule[f.rule] ||= { rule: f.rule, name: RULES[f.rule].name, severity: f.severity, findings: 0, files: new Set() });
            r.findings++; r.files.add(f.file);
        }
        console.log('| Rule | Check | Severity | Pages | Findings |');
        console.log('|---|---|---|---|---|');
        for (const r of Object.values(byRule).sort((a, b) => a.rule.localeCompare(b.rule))) console.log(`| ${r.rule} | ${r.name} | ${r.severity} | ${r.files.size} | ${r.findings} |`);
        console.log(`\n${fileCount} file(s): ${errors} error(s), ${warns} warning(s).`);
    } else {
        let last = null;
        for (const f of findings) {
            if (f.file !== last) { console.log(`\n${f.file}`); last = f.file; }
            console.log(`  ${String(f.line).padStart(4)}  ${f.severity.padEnd(5)}  ${f.rule}  ${f.message}${f.suggestion ? `\n                      ${f.suggestion}` : ''}`);
        }
        console.log(`\n${fileCount} file(s): ${errors} error(s), ${warns} warning(s).`);
    }
    return errors ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    main().then(code => { process.exitCode = code; }).catch(e => { console.error(e); process.exitCode = 2; });
}
