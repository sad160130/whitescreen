/* Ghosting test: saucer shapes move across three lanes at a chosen speed.
   Positions advance by real elapsed time, so the speed in pixels per second
   holds at any refresh rate. The readout is the median requestAnimationFrame
   interval, which usually matches the display refresh rate (MDN). */
(function () {
    'use strict';

    var SPEEDS = [240, 480, 960, 1920];
    var LANES = [
        { bg: '#141414', fg: '#f2f2f2', name: 'dark lane' },
        { bg: '#7f7f7f', fg: '#ffffff', name: 'gray lane' },
        { bg: '#e8e8e8', fg: '#1a1a1a', name: 'light lane' }
    ];
    var SAMPLE = 120;
    var IDLE_MS = 2500;

    var stage, canvas, ctx, hud, readout, pxFrame, pageReadout, speedPage, speedHud, pauseBtn, startBtn, live;
    var running = false, paused = false, speedIdx = 2;
    var x = 0, lastTs = 0, raf = 0, intervals = [], lastReadout = 0;
    var dpr = 1, width = 0, height = 0;
    var wakeLock = null, idleTimer = 0, wentFullscreen = false, lastHz = 0;

    function $(id) { return document.getElementById(id); }

    function median(list) {
        var s = list.slice().sort(function (a, b) { return a - b; });
        var m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }

    function resize() {
        dpr = window.devicePixelRatio || 1;
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function saucer(cx, cy, size, fg, bg) {
        var w = size, h = size * 0.42;
        // dome
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.ellipse(cx, cy - h * 0.35, w * 0.24, h * 0.55, 0, Math.PI, 0);
        ctx.fill();
        // body
        ctx.beginPath();
        ctx.ellipse(cx, cy + h * 0.1, w * 0.5, h * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        // windows: high-contrast dots show trails clearly
        ctx.fillStyle = bg;
        for (var i = -2; i <= 2; i++) {
            ctx.beginPath();
            ctx.arc(cx + i * w * 0.16, cy + h * 0.1, Math.max(2, size * 0.035), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function draw() {
        var laneH = height / LANES.length;
        var size = Math.max(48, Math.min(140, laneH * 0.55));
        var travel = width + size * 2;
        var px = Math.round(((x % travel) + travel) % travel - size);
        for (var i = 0; i < LANES.length; i++) {
            var lane = LANES[i];
            var top = i * laneH;
            ctx.fillStyle = lane.bg;
            ctx.fillRect(0, top, width, laneH + 1);
            // fixed ticks: a still reference to compare against the moving edge
            ctx.fillStyle = lane.fg;
            ctx.globalAlpha = 0.35;
            for (var t = 0; t < width; t += 80) ctx.fillRect(t, top + 6, 2, 10);
            ctx.globalAlpha = 1;
            saucer(px + size / 2, top + laneH / 2, size, lane.fg, lane.bg);
        }
    }

    function updateReadout(now) {
        if (now - lastReadout < 300 || intervals.length < 20) return;
        lastReadout = now;
        var ms = median(intervals);
        var hz = 1000 / ms;
        lastHz = hz;
        var speed = SPEEDS[speedIdx];
        readout.textContent = 'Measured: about ' + hz.toFixed(1) + ' Hz (' + ms.toFixed(2) + ' ms per frame)';
        pxFrame.textContent = speed + ' px/s moves the saucer about ' + (speed / hz).toFixed(1) + ' px per frame.';
    }

    function loop(ts) {
        if (!running) return;
        if (lastTs) {
            var dt = ts - lastTs;
            if (dt > 0 && dt < 250) {
                intervals.push(dt);
                if (intervals.length > SAMPLE) intervals.shift();
                if (!paused) x += SPEEDS[speedIdx] * dt / 1000;
            }
        }
        lastTs = ts;
        draw();
        updateReadout(ts);
        raf = window.requestAnimationFrame(loop);
    }

    function setSpeed(idx) {
        speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, idx));
        speedPage.value = String(speedIdx);
        speedHud.value = String(speedIdx);
        live.textContent = 'Speed ' + SPEEDS[speedIdx] + ' pixels per second';
        lastReadout = 0;
    }

    function setPaused(p) {
        paused = p;
        pauseBtn.setAttribute('aria-pressed', p ? 'true' : 'false');
        pauseBtn.textContent = p ? 'Resume' : 'Pause';
        showHud();
    }

    function showHud() {
        hud.classList.remove('is-idle');
        window.clearTimeout(idleTimer);
        if (!paused) idleTimer = window.setTimeout(function () { hud.classList.add('is-idle'); }, IDLE_MS);
    }

    function requestWake() {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        navigator.wakeLock.request('screen').then(function (lock) {
            wakeLock = lock;
        }).catch(function () { wakeLock = null; });
    }

    function releaseWake() {
        if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    }

    function start() {
        stage.hidden = false;
        document.body.classList.add('tp-testing');
        running = true;
        paused = false;
        intervals = [];
        lastTs = 0;
        lastReadout = 0;
        x = 0;
        resize();
        setPaused(false);
        if (stage.requestFullscreen) {
            stage.requestFullscreen().then(function () { wentFullscreen = true; }).catch(function () { wentFullscreen = false; });
        }
        requestWake();
        stage.focus();
        raf = window.requestAnimationFrame(loop);
    }

    function exit() {
        if (!running) return;
        running = false;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(idleTimer);
        releaseWake();
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
        wentFullscreen = false;
        stage.hidden = true;
        document.body.classList.remove('tp-testing');
        if (lastHz) pageReadout.textContent = 'Last run: your browser drew about ' + lastHz.toFixed(1) + ' frames per second at ' + SPEEDS[speedIdx] + ' px/s.';
        startBtn.focus();
    }

    function onKey(e) {
        if (!running) return;
        if (e.key === 'Escape') { exit(); return; }
        if (e.key === ' ') { e.preventDefault(); setPaused(!paused); return; }
        if (e.key >= '1' && e.key <= String(SPEEDS.length)) { setSpeed(Number(e.key) - 1); showHud(); return; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setSpeed(speedIdx + 1); showHud(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setSpeed(speedIdx - 1); showHud(); return; }
        showHud();
    }

    function initNav() {
        var toggle = document.querySelector('.mobile-menu-toggle');
        var nav = document.querySelector('.nav-links');
        if (!toggle || !nav) return;
        toggle.addEventListener('click', function () {
            var open = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
            toggle.classList.toggle('active', !open);
            nav.classList.toggle('active', !open);
        });
    }

    function init() {
        initNav();
        stage = $('gt-stage');
        canvas = $('gt-canvas');
        if (!stage || !canvas || !canvas.getContext) return;
        ctx = canvas.getContext('2d');
        hud = $('gt-hud');
        readout = $('gt-readout');
        pxFrame = $('gt-pxframe');
        pageReadout = $('gt-page-readout');
        speedPage = $('gt-speed');
        speedHud = $('gt-speed-hud');
        pauseBtn = $('gt-pause');
        startBtn = $('gt-start');
        live = $('gt-live');

        startBtn.addEventListener('click', start);
        $('gt-exit').addEventListener('click', exit);
        pauseBtn.addEventListener('click', function () { setPaused(!paused); });
        speedPage.addEventListener('change', function () { setSpeed(Number(speedPage.value)); });
        speedHud.addEventListener('change', function () { setSpeed(Number(speedHud.value)); showHud(); });
        stage.addEventListener('pointermove', showHud);
        stage.addEventListener('pointerdown', showHud);
        stage.addEventListener('dblclick', exit);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', function () { if (running) resize(); });
        document.addEventListener('fullscreenchange', function () {
            if (!document.fullscreenElement && wentFullscreen && running) exit();
        });
        document.addEventListener('visibilitychange', function () {
            if (!running) return;
            intervals = [];
            lastTs = 0;
            if (document.visibilityState === 'visible') requestWake();
        });
        setSpeed(speedIdx);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
