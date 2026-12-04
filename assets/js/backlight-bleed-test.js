/**
 * Backlight bleed test.
 * Edge markers stay off until G or the marker module.
 * Wake Lock fails quietly when the browser does not provide it.
 * The fullscreen field is always ad-free.
 */
(function () {
    'use strict';

    var BLACK_PROMPT = 'Dim the room. Set brightness to your normal level, then look at the edges and corners.';
    var FIVE_PROMPT = 'About #0D0D0D. An sRGB code step, not a calibrated measurement. Clouding can show here that pure black hides.';
    var TEN_PROMPT = 'About #1A1A1A. Uniformity at a typical dark-scene level. Not a calibrated measurement.';
    var TWENTY_PROMPT = 'About #333333. Uniformity at a typical dark-scene level. Not a calibrated measurement.';
    var ANGLE_PROMPT = '1. Sit centered. 2. Move your head up, down, left, right. 3. Glow that moves or fades with angle = IPS glow. Bright spots that stay put = backlight bleed.';
    var ZONE_COPY = 'Zones: top-left, top-center, top-right, middle-left, center, middle-right, bottom-left, bottom-center, bottom-right.';

    var MODULE_NAMES = {
        1: 'Pure black',
        2: 'Dark gray 5%',
        3: 'Dark gray',
        4: 'Edge markers',
        5: 'Angle check'
    };

    var FIELDS = [
        { module: 1, level: 'Pure black', hex: '#000000', prompt: BLACK_PROMPT },
        { module: 2, level: '5% gray', hex: '#0D0D0D', prompt: FIVE_PROMPT },
        { module: 3, level: '10% gray', hex: '#1A1A1A', prompt: TEN_PROMPT },
        { module: 3, level: '20% gray', hex: '#333333', prompt: TWENTY_PROMPT },
        { module: 5, level: 'Angle check', hex: '#000000', prompt: ANGLE_PROMPT }
    ];

    var RESULTS = {
        none: 'Nothing visible at the brightness you actually use. No action. A dark room and a camera can still exaggerate light you do not see in normal use (ASUS, 2016).',
        glow: 'Glow that changes with angle is IPS glow. LG Canada and ASUS describe that as normal for IPS. Sit centered, and try a lower brightness.',
        fixed: 'Fixed bright spots or patches can be backlight bleed. Turn the marker overlay on, photograph those zones with manual exposure and no brightness boost, then use the manufacturer table and your seller return window. This page cannot tell you your warranty rights.'
    };

    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var EDGE_PX = 64;

    var index = 0;
    var pinned = 1;
    var active = false;
    var markersOn = false;
    var hideTimer = null;
    var wakeSentinel = null;
    var wakeHold = false;
    var intentionalRelease = false;
    var downX = 0;
    var downY = 0;
    var downAt = 0;
    var lastTap = 0;
    var lastFocus = null;

    var stage;
    var canvas;
    var markers;
    var hud;
    var moduleEl;
    var levelEl;
    var promptEl;
    var wakeEl;
    var markerBtn;
    var results;
    var guidance;
    var live;

    function $(id) {
        return document.getElementById(id);
    }

    function wakeSupported() {
        return !!(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
    }

    function setWake(text) {
        if (wakeEl) wakeEl.textContent = text;
    }

    function safeRelease(sentinel) {
        if (!sentinel || typeof sentinel.release !== 'function') return;
        try {
            var result = sentinel.release();
            if (result && typeof result.catch === 'function') result.catch(function () {});
        } catch (err) {
            /* Already released. */
        }
    }

    function releaseWake() {
        var current = wakeSentinel;
        wakeSentinel = null;
        if (current) intentionalRelease = true;
        safeRelease(current);
        if (!active) return;
        setWake(wakeSupported() ? 'Wake Lock off' : 'Wake Lock unavailable');
    }

    function requestWake() {
        if (!active || !wakeHold) return;
        if (document.visibilityState === 'hidden') return;
        if (!wakeSupported()) {
            setWake('Wake Lock unavailable');
            return;
        }
        if (wakeSentinel) return;
        var pending;
        try {
            pending = navigator.wakeLock.request('screen');
        } catch (err) {
            setWake('Wake Lock unavailable');
            return;
        }
        if (!pending || typeof pending.then !== 'function') {
            setWake('Wake Lock unavailable');
            return;
        }
        pending.then(function (sentinel) {
            if (!active || !wakeHold || document.visibilityState === 'hidden') {
                safeRelease(sentinel);
                return;
            }
            wakeSentinel = sentinel;
            if (sentinel && typeof sentinel.addEventListener === 'function') {
                sentinel.addEventListener('release', function () {
                    if (wakeSentinel === sentinel) wakeSentinel = null;
                    if (intentionalRelease) {
                        intentionalRelease = false;
                        return;
                    }
                    if (active && wakeHold && document.visibilityState === 'visible') requestWake();
                });
            }
            setWake('Wake Lock on');
        }).catch(function () {
            if (active && wakeHold) setWake('Wake Lock unavailable');
        });
    }

    function showHud() {
        if (!hud || (results && !results.hidden)) return;
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (active && results && results.hidden) hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function render() {
        var field = FIELDS[index];
        canvas.style.backgroundColor = field.hex;
        canvas.dataset.hex = field.hex;
        stage.dataset.module = String(pinned);
        stage.dataset.hex = field.hex;
        stage.dataset.markers = markersOn ? 'on' : 'off';
        markers.hidden = !markersOn;
        moduleEl.textContent = MODULE_NAMES[pinned] || '';
        levelEl.textContent = field.level;
        promptEl.textContent = field.prompt;
        if (markerBtn) markerBtn.setAttribute('aria-pressed', markersOn ? 'true' : 'false');
        var markerState = markersOn ? 'Edge markers on. ' + ZONE_COPY : 'Edge markers off.';
        live.textContent = (MODULE_NAMES[pinned] || '') + ', ' + field.level + ', ' + field.hex + '. ' + field.prompt + ' ' + markerState;
    }

    function goTo(nextIndex, pin) {
        if (nextIndex < 0 || nextIndex >= FIELDS.length) return;
        if (results && !results.hidden) closeResults();
        index = nextIndex;
        pinned = pin || FIELDS[index].module;
        if (active && !wakeHold) {
            wakeHold = true;
            requestWake();
        }
        render();
        showHud();
    }

    function goNext() {
        if (index >= FIELDS.length - 1) {
            openResults(false);
            showHud();
            return;
        }
        goTo(index + 1);
    }

    function goPrev() {
        if (index <= 0) {
            showHud();
            return;
        }
        goTo(index - 1);
    }

    function showMarkers() {
        markersOn = true;
        pinned = 4;
        if (results && !results.hidden) closeResults();
        render();
        showHud();
    }

    function toggleMarkers() {
        markersOn = !markersOn;
        pinned = markersOn ? 4 : FIELDS[index].module;
        if (results && !results.hidden) closeResults();
        render();
        showHud();
    }

    function openResults() {
        results.hidden = false;
        if (hud) hud.classList.add('is-idle', 'is-suppressed');
        guidance.hidden = true;
        guidance.textContent = '';
        var first = results.querySelector('[data-result]');
        if (first) first.focus();
        live.textContent = 'Results. Choose what you saw.';
    }

    function closeResults() {
        results.hidden = true;
        guidance.hidden = true;
        guidance.textContent = '';
        if (hud) hud.classList.remove('is-suppressed');
        showHud();
    }

    function chooseResult(key) {
        guidance.hidden = false;
        guidance.textContent = RESULTS[key] || '';
        live.textContent = guidance.textContent;
    }

    function setBackgroundInactive(on) {
        ['site-header', 'bbt-main', 'site-footer'].forEach(function (id) {
            var el = $(id);
            if (!el) return;
            if ('inert' in el) el.inert = on;
            if (on) el.setAttribute('aria-hidden', 'true');
            else el.removeAttribute('aria-hidden');
        });
    }

    function requestFs() {
        var el = document.documentElement;
        var req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
        if (!req) return;
        try {
            var result = req.call(el);
            if (result && typeof result.catch === 'function') result.catch(function () {});
        } catch (err) {
            /* Fullscreen can be denied. The fixed stage still covers the viewport. */
        }
    }

    function exitBrowserFs() {
        var current = document.fullscreenElement || document.webkitFullscreenElement;
        if (!current) return;
        var exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (!exit) return;
        try {
            var result = exit.call(document);
            if (result && typeof result.catch === 'function') result.catch(function () {});
        } catch (err) {
            /* Already leaving fullscreen. */
        }
    }

    function startTest() {
        if (active) return;
        lastFocus = document.activeElement;
        active = true;
        wakeHold = true;
        index = 0;
        pinned = 1;
        markersOn = false;
        closeResults();
        stage.hidden = false;
        document.body.classList.add('bbt-testing');
        setBackgroundInactive(true);
        render();
        requestFs();
        requestWake();
        stage.focus();
        showHud();
    }

    function exitTest() {
        if (!active) return;
        active = false;
        wakeHold = false;
        releaseWake();
        stage.hidden = true;
        document.body.classList.remove('bbt-testing');
        setBackgroundInactive(false);
        exitBrowserFs();
        closeResults();
        if (hideTimer) clearTimeout(hideTimer);
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function onKey(event) {
        if (!active) return;
        var key = event.key;
        if (event.target && event.target.closest && event.target.closest('button, a, input, textarea') && (key === ' ' || key === 'Enter')) {
            showHud();
            return;
        }
        var handled = true;
        if (key === '1') goTo(0, 1);
        else if (key === '2') goTo(1, 2);
        else if (key === '3') goTo(2, 3);
        else if (key === '4') showMarkers();
        else if (key === '5') goTo(4, 5);
        else if (key === ' ' || key === 'ArrowRight') goNext();
        else if (key === 'ArrowLeft') goPrev();
        else if (key === 'g' || key === 'G') toggleMarkers();
        else if (key === 'r' || key === 'R') openResults();
        else if (key === 'Escape') exitTest();
        else handled = false;
        if (handled) event.preventDefault();
        showHud();
    }

    function onPointerDown(event) {
        if (!active) return;
        downX = event.clientX;
        downY = event.clientY;
        downAt = Date.now();
        showHud();
    }

    function onPointerUp(event) {
        if (!active) return;
        if (event.target && event.target.closest && event.target.closest('#bbt-hud, #bbt-results, button, a')) {
            showHud();
            return;
        }
        var dx = event.clientX - downX;
        var dy = event.clientY - downY;
        var now = Date.now();
        var isTap = Math.abs(dx) < 20 && Math.abs(dy) < 20 && (now - downAt) < 400;
        if (isTap && (now - lastTap) < DOUBLE_TAP_MS) {
            lastTap = 0;
            exitTest();
            return;
        }
        lastTap = isTap ? now : 0;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) goNext();
            else goPrev();
            return;
        }
        if (isTap) {
            if (event.clientX <= EDGE_PX) goPrev();
            else if (event.clientX >= window.innerWidth - EDGE_PX) goNext();
        }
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
        stage = $('bbt-stage');
        canvas = $('bbt-canvas');
        markers = $('bbt-markers');
        hud = $('bbt-hud');
        moduleEl = $('bbt-module');
        levelEl = $('bbt-level');
        promptEl = $('bbt-prompt');
        wakeEl = $('bbt-wake');
        markerBtn = $('bbt-marker-btn');
        results = $('bbt-results');
        guidance = $('bbt-guidance');
        live = $('bbt-live');
        if (!stage || !canvas) return;

        $('bbt-start').addEventListener('click', startTest);
        $('bbt-exit').addEventListener('click', exitTest);
        $('bbt-prev').addEventListener('click', goPrev);
        $('bbt-next').addEventListener('click', goNext);
        markerBtn.addEventListener('click', toggleMarkers);
        $('bbt-results-btn').addEventListener('click', openResults);
        $('bbt-results-close').addEventListener('click', closeResults);
        $('bbt-back').addEventListener('click', exitTest);
        $('bbt-results-guide').addEventListener('click', exitTest);

        var choices = results.querySelectorAll('[data-result]');
        for (var c = 0; c < choices.length; c++) {
            choices[c].addEventListener('click', function (event) {
                chooseResult(event.currentTarget.getAttribute('data-result'));
            });
        }

        document.addEventListener('keydown', onKey);
        stage.addEventListener('pointerdown', onPointerDown);
        stage.addEventListener('pointerup', onPointerUp);
        stage.addEventListener('pointermove', function () {
            if (active) showHud();
        });
        document.addEventListener('visibilitychange', function () {
            if (!active) return;
            if (document.visibilityState === 'hidden') releaseWake();
            else if (wakeHold) requestWake();
        });
        window.addEventListener('pagehide', function () {
            wakeHold = false;
            releaseWake();
        });

        initNav();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
