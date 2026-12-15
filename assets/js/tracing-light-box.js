/* Tracing light box: a fullscreen white field with a brightness slider and a
   screen lock. The lock is a full overlay that swallows taps and strokes so
   paper and pencil do not press anything. Unlock by holding the unlock button
   for 2 seconds, or press U on a keyboard. A browser cannot block the home
   gesture or the side button: use Guided Access (iPhone, iPad) or app pinning
   (Android) for that. */
(function () {
    'use strict';

    var IDLE_MS = 2500;
    var HOLD_MS = 2000;

    var stage, dim, hud, slider, sliderPage, valueEl, lockLayer, unlockBtn, unlockFill, live, startBtn;
    var running = false, locked = false, brightness = 100;
    var idleTimer = 0, holdTimer = 0, holdStart = 0, holdRaf = 0, wakeLock = null, wentFullscreen = false;

    function $(id) { return document.getElementById(id); }

    function setBrightness(v) {
        brightness = Math.max(20, Math.min(100, Math.round(Number(v) || 100)));
        // a black layer over the white field; opacity 0 is full white
        dim.style.opacity = String((100 - brightness) / 100);
        slider.value = String(brightness);
        sliderPage.value = String(brightness);
        valueEl.textContent = brightness + '%';
    }

    function showHud() {
        if (locked) return;
        hud.classList.remove('is-idle');
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(function () { hud.classList.add('is-idle'); }, IDLE_MS);
    }

    function block(e) {
        if (!locked) return;
        if (e.target === unlockBtn || unlockBtn.contains(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
    }

    function lock() {
        locked = true;
        lockLayer.hidden = false;
        hud.classList.add('is-idle');
        stage.setAttribute('data-locked', 'true');
        live.textContent = 'Screen locked. Hold the unlock button for 2 seconds, or press U.';
    }

    function unlock() {
        locked = false;
        cancelHold();
        lockLayer.hidden = true;
        stage.removeAttribute('data-locked');
        live.textContent = 'Screen unlocked.';
        showHud();
    }

    function holdTick() {
        var p = Math.min(1, (Date.now() - holdStart) / HOLD_MS);
        unlockFill.style.transform = 'scaleX(' + p + ')';
        if (p >= 1) { unlock(); return; }
        holdRaf = window.requestAnimationFrame(holdTick);
    }

    function startHold(e) {
        e.preventDefault();
        if (!locked) return;
        holdStart = Date.now();
        window.cancelAnimationFrame(holdRaf);
        holdRaf = window.requestAnimationFrame(holdTick);
    }

    function cancelHold() {
        window.cancelAnimationFrame(holdRaf);
        holdStart = 0;
        unlockFill.style.transform = 'scaleX(0)';
    }

    function requestWake() {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }).catch(function () { wakeLock = null; });
    }

    function releaseWake() {
        if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    }

    function start() {
        stage.hidden = false;
        document.body.classList.add('tp-testing');
        running = true;
        setBrightness(sliderPage.value);
        showHud();
        if (stage.requestFullscreen) {
            stage.requestFullscreen().then(function () { wentFullscreen = true; }).catch(function () { wentFullscreen = false; });
        }
        requestWake();
        stage.focus();
    }

    function exit() {
        if (!running) return;
        if (locked) unlock();
        running = false;
        window.clearTimeout(idleTimer);
        releaseWake();
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
        wentFullscreen = false;
        stage.hidden = true;
        document.body.classList.remove('tp-testing');
        startBtn.focus();
    }

    function onKey(e) {
        if (!running) return;
        var k = e.key.toLowerCase();
        if (locked) {
            if (k === 'u') unlock();
            else e.preventDefault();
            return;
        }
        if (e.key === 'Escape') { exit(); return; }
        if (k === 'l') { lock(); return; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setBrightness(brightness + 5); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setBrightness(brightness - 5); }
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
        stage = $('tl-stage');
        if (!stage) return;
        dim = $('tl-dim');
        hud = $('tl-hud');
        slider = $('tl-brightness-hud');
        sliderPage = $('tl-brightness');
        valueEl = $('tl-brightness-value');
        lockLayer = $('tl-lock');
        unlockBtn = $('tl-unlock');
        unlockFill = $('tl-unlock-fill');
        live = $('tl-live');
        startBtn = $('tl-start');

        startBtn.addEventListener('click', start);
        $('tl-lock-btn').addEventListener('click', lock);
        $('tl-exit').addEventListener('click', exit);
        slider.addEventListener('input', function () { setBrightness(slider.value); showHud(); });
        sliderPage.addEventListener('input', function () { setBrightness(sliderPage.value); });
        stage.addEventListener('pointermove', showHud);
        stage.addEventListener('pointerdown', showHud);

        ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchmove', 'wheel'].forEach(function (t) {
            lockLayer.addEventListener(t, block, { passive: false });
        });
        unlockBtn.addEventListener('pointerdown', startHold);
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { unlockBtn.addEventListener(t, cancelHold); });
        unlockBtn.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') unlock(); });

        document.addEventListener('keydown', onKey);
        document.addEventListener('fullscreenchange', function () {
            if (!document.fullscreenElement && wentFullscreen && running) exit();
        });
        document.addEventListener('visibilitychange', function () {
            if (running && document.visibilityState === 'visible') requestWake();
        });
        setBrightness(sliderPage.value);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
