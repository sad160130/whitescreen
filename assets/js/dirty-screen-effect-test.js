/* Dirty screen effect test.
   Paints five exact grays on its own canvas, inline and in fullscreen.
   The backing store is sized to device pixels and every fill uses fillRect
   at whole-pixel coordinates, so the background is the exact hex at every
   level, with or without the slow pan band. This file does not use
   /assets/js/script.js or its brightness mapping. */
(function () {
    'use strict';

    var LEVELS = [
        { pct: 5, hex: '#0D0D0D', rgb: [13, 13, 13] },
        { pct: 10, hex: '#1A1A1A', rgb: [26, 26, 26] },
        { pct: 20, hex: '#333333', rgb: [51, 51, 51] },
        { pct: 30, hex: '#4D4D4D', rgb: [77, 77, 77] },
        { pct: 50, hex: '#808080', rgb: [128, 128, 128] }
    ];
    var BAND_STEP = 8;      // motion cue: 8 RGB steps lighter than the gray
    var BAND_CSS_W = 48;    // band width in CSS pixels
    var SPEED_CSS = 40;     // band speed in CSS pixels per second
    var IDLE_MS = 3000;
    var SWIPE_MIN = 40;

    var idx = 4;
    var panning = false;
    var offset = 0;
    var lastTs = 0;
    var raf = 0;
    var stageOpen = false;
    var mode = 'closed';
    var idleTimer = 0;
    var wakeLock = null;

    var tool, preview, stage, hud, pageReadout, hudReadout, live, fsBtn, exitBtn;
    var surfaces = [];

    function $(id) { return document.getElementById(id); }

    function level() { return LEVELS[idx]; }

    function label(l) { return l.pct + '% gray'; }

    function bandColor(l) {
        return 'rgb(' + l.rgb.map(function (v) { return Math.min(255, v + BAND_STEP); }).join(',') + ')';
    }

    function makeSurface(name, canvas, host) {
        var ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        ctx.imageSmoothingEnabled = false;
        return { name: name, canvas: canvas, host: host, ctx: ctx, dpr: 1 };
    }

    function isVisible(s) {
        if (s.name === 'fullscreen') return stageOpen;
        return !stageOpen;
    }

    function size(s) {
        var rect = s.host.getBoundingClientRect();
        var dpr = window.devicePixelRatio || 1;
        var w = Math.max(1, Math.round(rect.width * dpr));
        var h = Math.max(1, Math.round(rect.height * dpr));
        s.dpr = dpr;
        if (s.canvas.width !== w || s.canvas.height !== h) {
            s.canvas.width = w;
            s.canvas.height = h;
            s.ctx.imageSmoothingEnabled = false;
        }
        s.canvas.style.width = (w / dpr) + 'px';
        s.canvas.style.height = (h / dpr) + 'px';
    }

    function bandRect(s) {
        var w = s.canvas.width;
        var bw = Math.max(1, Math.round(BAND_CSS_W * s.dpr));
        var travel = w + bw;
        var pos = Math.round(offset * s.dpr) % travel;
        var x = pos - bw;
        return { x0: x, x1: x + bw };
    }

    function paint(s) {
        var w = s.canvas.width, h = s.canvas.height, l = level();
        s.ctx.setTransform(1, 0, 0, 1, 0, 0);
        s.ctx.globalAlpha = 1;
        s.ctx.globalCompositeOperation = 'source-over';
        s.ctx.fillStyle = l.hex;
        s.ctx.fillRect(0, 0, w, h);
        if (panning) {
            var b = bandRect(s);
            s.ctx.fillStyle = bandColor(l);
            s.ctx.fillRect(b.x0, 0, b.x1 - b.x0, h);
        }
    }

    function paintAll() {
        for (var i = 0; i < surfaces.length; i++) {
            if (isVisible(surfaces[i])) paint(surfaces[i]);
        }
        stage.style.background = level().hex;
        preview.style.background = level().hex;
    }

    function resizeAll() {
        for (var i = 0; i < surfaces.length; i++) {
            if (isVisible(surfaces[i])) size(surfaces[i]);
        }
        paintAll();
    }

    function statusText() {
        var l = level();
        return label(l) + ', ' + l.hex + ' (RGB ' + l.rgb.join(', ') + '). Slow pan ' + (panning ? 'on' : 'off') + '.';
    }

    function announce() {
        var t = statusText();
        pageReadout.textContent = t;
        hudReadout.textContent = t;
        if (stageOpen) live.textContent = t;
    }

    function syncButtons() {
        var lv = document.querySelectorAll('[data-dse-level]');
        for (var i = 0; i < lv.length; i++) {
            lv[i].setAttribute('aria-pressed', Number(lv[i].getAttribute('data-dse-level')) === idx ? 'true' : 'false');
        }
        var pans = document.querySelectorAll('[data-dse-pan]');
        for (var j = 0; j < pans.length; j++) {
            pans[j].setAttribute('aria-pressed', panning ? 'true' : 'false');
            pans[j].textContent = panning ? 'Stop pan' : 'Start slow pan';
        }
    }

    function select(i) {
        idx = Math.max(0, Math.min(LEVELS.length - 1, i));
        syncButtons();
        paintAll();
        announce();
    }

    function tick(ts) {
        if (!panning) return;
        if (lastTs) {
            var dt = Math.min(100, ts - lastTs);
            if (dt > 0) offset += SPEED_CSS * dt / 1000;
        }
        lastTs = ts;
        paintAll();
        raf = window.requestAnimationFrame(tick);
    }

    function setPan(on) {
        panning = !!on;
        window.cancelAnimationFrame(raf);
        lastTs = 0;
        if (panning) raf = window.requestAnimationFrame(tick);
        syncButtons();
        paintAll();
        announce();
        showHud();
    }

    function showHud() {
        if (!stageOpen) return;
        hud.classList.remove('is-idle');
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(function () {
            if (!hud.contains(document.activeElement)) hud.classList.add('is-idle');
        }, IDLE_MS);
    }

    function fsElement() {
        return document.fullscreenElement || document.webkitFullscreenElement || null;
    }

    function requestWake() {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        navigator.wakeLock.request('screen').then(function (lock) { wakeLock = lock; }).catch(function () { wakeLock = null; });
    }

    function releaseWake() {
        if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    }

    function openStage() {
        stage.hidden = false;
        document.body.classList.add('tp-testing');
        stageOpen = true;
        mode = 'overlay';
        var req = stage.requestFullscreen || stage.webkitRequestFullscreen;
        if (req) {
            try {
                var p = req.call(stage);
                if (p && typeof p.then === 'function') {
                    p.then(function () { mode = 'fullscreen'; resizeAll(); }).catch(function () { mode = 'overlay'; });
                } else {
                    mode = 'fullscreen';
                }
            } catch (e) {
                mode = 'overlay';
            }
        }
        resizeAll();
        announce();
        requestWake();
        stage.focus({ preventScroll: true });
        showHud();
    }

    function closeStage() {
        if (!stageOpen) return;
        stageOpen = false;
        mode = 'closed';
        window.clearTimeout(idleTimer);
        hud.classList.remove('is-idle');
        stage.hidden = true;
        document.body.classList.remove('tp-testing');
        if (fsElement()) {
            var exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (exit) { try { var p = exit.call(document); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ } }
        }
        releaseWake();
        resizeAll();
        announce();
        fsBtn.focus({ preventScroll: true });
    }

    function onFsChange() {
        if (!fsElement() && stageOpen && mode === 'fullscreen') closeStage();
        else resizeAll();
    }

    function onKey(e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        var k = e.key;
        if (stageOpen) {
            showHud();
            if (k === 'ArrowLeft') { e.preventDefault(); select(idx - 1); }
            else if (k === 'ArrowRight') { e.preventDefault(); select(idx + 1); }
            else if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (!e.repeat) setPan(!panning); }
            else if (k === 'Escape' || k === 'Esc') { e.preventDefault(); closeStage(); }
            return;
        }
        if (!tool.contains(e.target)) return;
        if (k === 'ArrowLeft') { e.preventDefault(); select(idx - 1); }
        else if (k === 'ArrowRight') { e.preventDefault(); select(idx + 1); }
        else if ((k === ' ' || k === 'Spacebar') && e.target === preview) { e.preventDefault(); if (!e.repeat) setPan(!panning); }
    }

    function onKeyUp(e) {
        // Stop Space from also clicking a focused HUD button after it toggled the pan.
        if (stageOpen && (e.key === ' ' || e.key === 'Spacebar')) e.preventDefault();
    }

    function bindSwipe(el) {
        var start = null;
        el.addEventListener('pointerdown', function (e) {
            showHud();
            if (e.pointerType === 'mouse') return;
            start = { x: e.clientX, y: e.clientY, t: Date.now() };
        });
        el.addEventListener('pointerup', function (e) {
            if (!start) return;
            var dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Date.now() - start.t;
            start = null;
            if (dt < 900 && Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.5) {
                select(dx < 0 ? idx + 1 : idx - 1);
            }
        });
        el.addEventListener('pointercancel', function () { start = null; });
    }

    function toHex(n) { return n.toString(16).padStart(2, '0').toUpperCase(); }

    function readPx(s, x, y) {
        var d = s.ctx.getImageData(x, y, 1, 1).data;
        return '#' + toHex(d[0]) + toHex(d[1]) + toHex(d[2]);
    }

    /* QA hook: window.__dseSample('#808080') selects that level (or keeps the
       current one when called with no argument), paints, and reads back pixels
       from every visible canvas. "center" is the middle pixel. "background" is
       the middle pixel when the pan band is elsewhere, or a pixel just outside
       the band when the band crosses the middle. The pan keeps running. */
    window.__dseSample = function (hex) {
        if (hex) {
            var want = String(hex).toUpperCase();
            var found = -1;
            for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].hex === want) found = i;
            if (found < 0) return { error: 'Unknown level ' + hex, levels: LEVELS.map(function (l) { return l.hex; }) };
            select(found);
        }
        resizeAll();
        var l = level();
        var out = [];
        for (var j = 0; j < surfaces.length; j++) {
            var s = surfaces[j];
            if (!isVisible(s)) continue;
            var w = s.canvas.width, h = s.canvas.height;
            var cx = Math.floor(w / 2), cy = Math.floor(h / 2);
            var bx = cx, band = null;
            if (panning) {
                var b = bandRect(s);
                band = { x0: Math.max(0, b.x0), x1: Math.min(w, b.x1) };
                if (cx >= b.x0 && cx < b.x1) bx = b.x1 + 2 < w ? b.x1 + 2 : Math.max(0, b.x0 - 3);
                if (band.x1 > band.x0) band.hex = readPx(s, Math.floor((band.x0 + band.x1 - 1) / 2), cy);
            }
            var bg = readPx(s, bx, cy);
            out.push({
                surface: s.name,
                backingStore: w + 'x' + h,
                devicePixelRatio: s.dpr,
                center: { x: cx, y: cy, hex: readPx(s, cx, cy) },
                background: { x: bx, y: cy, hex: bg },
                band: band,
                match: bg === l.hex
            });
        }
        return {
            label: label(l),
            expected: l.hex,
            sampled: out.length ? out[0].background.hex : null,
            panning: panning,
            mode: mode,
            surfaces: out,
            scripts: Array.prototype.map.call(document.scripts, function (sc) { return sc.src || 'inline'; })
        };
    };

    function init() {
        tool = $('dse-tool');
        preview = $('dse-preview');
        stage = $('dse-stage');
        hud = $('dse-hud');
        pageReadout = $('dse-readout');
        hudReadout = $('dse-hud-readout');
        live = $('dse-live');
        fsBtn = $('dse-fullscreen');
        exitBtn = $('dse-exit');
        if (!tool || !preview || !stage) return;

        surfaces.push(makeSurface('inline', $('dse-canvas'), preview));
        surfaces.push(makeSurface('fullscreen', $('dse-stage-canvas'), stage));

        var lv = document.querySelectorAll('[data-dse-level]');
        for (var i = 0; i < lv.length; i++) {
            lv[i].addEventListener('click', function () {
                select(Number(this.getAttribute('data-dse-level')));
                showHud();
            });
        }
        var pans = document.querySelectorAll('[data-dse-pan]');
        for (var j = 0; j < pans.length; j++) {
            pans[j].addEventListener('click', function () { setPan(!panning); });
        }
        fsBtn.addEventListener('click', openStage);
        exitBtn.addEventListener('click', closeStage);
        stage.addEventListener('pointermove', showHud);
        bindSwipe(preview);
        bindSwipe(stage);

        document.addEventListener('keydown', onKey);
        document.addEventListener('keyup', onKeyUp);
        document.addEventListener('fullscreenchange', onFsChange);
        document.addEventListener('webkitfullscreenchange', onFsChange);
        document.addEventListener('visibilitychange', function () {
            if (stageOpen && document.visibilityState === 'visible') requestWake();
        });
        window.addEventListener('resize', resizeAll);
        if ('ResizeObserver' in window) new ResizeObserver(resizeAll).observe(preview);

        resizeAll();
        syncButtons();
        announce();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
