/**
 * OLED burn-in test.
 * The refresher starts only from the Start control.
 * The location grid stays off until G or the location-grid module.
 * Wake Lock fails quietly when the browser does not provide it.
 */
(function () {
    'use strict';

    var GRAY_PROMPT = 'Look for faint shapes: logos, taskbars, game HUDs, keyboard outlines, or status bars.';
    var COLOR_PROMPT = 'A shape that looks darker or tinted in one color usually means uneven sub-pixel wear in that area.';
    var BLACK_PROMPT = 'True black. Look for pixels that stay lit. This is also a rest screen between fields.';
    var REFRESH_COPY = 'This may help temporary image retention fade. It cannot repair permanent burn-in. For that, run your display\'s own Pixel Refresh / Pixel Cleaning and check your warranty.';
    var GRID_ZONES = 'Zones: top-left, top-center, top-right, middle-left, center, middle-right, bottom-left, bottom-center, bottom-right.';

    var MODULE_NAMES = {
        1: 'Gray uniformity',
        2: 'Sub-pixel color',
        3: 'Location grid',
        4: 'Black field',
        5: 'Image-retention refresher'
    };

    var FIELDS = [
        { module: 1, level: '5% gray', hex: '#0D0D0D', prompt: GRAY_PROMPT },
        { module: 1, level: '10% gray', hex: '#1A1A1A', prompt: GRAY_PROMPT },
        { module: 1, level: '20% gray', hex: '#333333', prompt: GRAY_PROMPT },
        { module: 1, level: '30% gray', hex: '#4D4D4D', prompt: GRAY_PROMPT },
        { module: 1, level: '50% gray', hex: '#808080', prompt: GRAY_PROMPT },
        { module: 2, level: 'Red', hex: '#FF0000', prompt: COLOR_PROMPT },
        { module: 2, level: 'Green', hex: '#00FF00', prompt: COLOR_PROMPT },
        { module: 2, level: 'Blue', hex: '#0000FF', prompt: COLOR_PROMPT },
        { module: 2, level: 'White', hex: '#FFFFFF', prompt: COLOR_PROMPT },
        { module: 2, level: 'Cyan', hex: '#00FFFF', prompt: COLOR_PROMPT },
        { module: 2, level: 'Magenta', hex: '#FF00FF', prompt: COLOR_PROMPT },
        { module: 2, level: 'Yellow', hex: '#FFFF00', prompt: COLOR_PROMPT },
        { module: 4, level: 'True black', hex: '#000000', prompt: BLACK_PROMPT },
        { module: 5, level: 'Not started', hex: '#1A1A1A', prompt: REFRESH_COPY, refresher: true }
    ];

    var RED_INDEX = 5;
    var GRAY50_INDEX = 4;
    var BLACK_INDEX = 12;
    var REFRESH_INDEX = 13;
    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var EDGE_PX = 64;

    var RESULTS = {
        none: 'No action needed. These fields did not show a repeated ghost.',
        faded: 'Likely temporary image retention. Run the Pixel Refresh or Pixel Cleaning in the OEM Panel Care table, then check the same fields again.',
        visible: 'Likely burn-in. Photograph the mark with the location grid, use the OEM Panel Care table, and check your warranty.'
    };

    var index = 0;
    var pinned = 1;
    var active = false;
    var gridOn = false;
    var minutes = 20;
    var refresherRunning = false;
    var refresherEndsAt = 0;
    var tickTimer = null;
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
    var drift;
    var grid;
    var hud;
    var moduleEl;
    var levelEl;
    var promptEl;
    var wakeEl;
    var countdownEl;
    var blackLink;
    var refreshPanel;
    var results;
    var resultsNote;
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
        if (!hud || results && !results.hidden) return;
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (active && results && results.hidden) hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function formatClock(ms) {
        var total = Math.ceil(ms / 1000);
        if (total < 0) total = 0;
        var mins = Math.floor(total / 60);
        var secs = total % 60;
        var mm = mins < 10 ? '0' + mins : String(mins);
        var ss = secs < 10 ? '0' + secs : String(secs);
        return mm + ':' + ss;
    }

    function selectedMinutes() {
        var pressed = document.querySelector('#obit-presets [data-minutes][aria-pressed="true"]');
        var value = pressed ? Number(pressed.getAttribute('data-minutes')) : 20;
        if (!isFinite(value) || value <= 0) value = 20;
        return value;
    }

    function setMinutes(value) {
        minutes = value;
        var buttons = document.querySelectorAll('#obit-presets [data-minutes]');
        for (var i = 0; i < buttons.length; i++) {
            var match = Number(buttons[i].getAttribute('data-minutes')) === value;
            buttons[i].setAttribute('aria-pressed', match ? 'true' : 'false');
        }
        if (!refresherRunning && countdownEl) {
            countdownEl.textContent = formatClock(value * 60 * 1000);
        }
    }

    function stopDrift() {
        refresherRunning = false;
        if (tickTimer) {
            clearInterval(tickTimer);
            tickTimer = null;
        }
        if (drift) drift.hidden = true;
        if (stage) stage.classList.remove('is-drifting');
        FIELDS[REFRESH_INDEX].level = 'Not started';
        FIELDS[REFRESH_INDEX].hex = '#1A1A1A';
    }

    function render() {
        var field = FIELDS[index];
        var showGrid = gridOn && !refresherRunning;
        canvas.style.backgroundColor = field.hex;
        canvas.dataset.hex = field.hex;
        stage.dataset.module = String(pinned);
        stage.dataset.hex = field.hex;
        stage.dataset.grid = showGrid ? 'on' : 'off';
        stage.dataset.running = refresherRunning ? 'true' : 'false';
        grid.hidden = !showGrid;
        moduleEl.textContent = MODULE_NAMES[pinned] || '';
        levelEl.textContent = field.refresher && refresherRunning ? 'Running' : field.level;
        promptEl.textContent = field.prompt;
        blackLink.hidden = field.module !== 4;
        refreshPanel.hidden = pinned !== 5 && !field.refresher;
        var gridBtn = $('obit-grid-btn');
        if (gridBtn) gridBtn.setAttribute('aria-pressed', showGrid ? 'true' : 'false');
        if (!refresherRunning) countdownEl.textContent = formatClock(minutes * 60 * 1000);
        var gridState = showGrid ? 'Location grid on. ' + GRID_ZONES : 'Location grid off.';
        live.textContent = (MODULE_NAMES[pinned] || '') + ', ' + field.level + ', ' + field.hex + '. ' + field.prompt + ' ' + gridState;
    }

    function goTo(nextIndex, pin) {
        if (nextIndex < 0 || nextIndex >= FIELDS.length) return;
        if (results && !results.hidden) closeResults();
        if (refresherRunning && nextIndex !== REFRESH_INDEX) stopDrift();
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

    function showGridModule() {
        if (refresherRunning) {
            live.textContent = 'The location grid stays off while the refresher is moving.';
            showHud();
            return;
        }
        gridOn = true;
        if (FIELDS[index].refresher) index = GRAY50_INDEX;
        pinned = 3;
        render();
        showHud();
    }

    function toggleGrid() {
        if (refresherRunning) {
            live.textContent = 'The location grid stays off while the refresher is moving.';
            showHud();
            return;
        }
        gridOn = !gridOn;
        if (gridOn) {
            pinned = 3;
        } else {
            pinned = FIELDS[index].module;
        }
        if (results && !results.hidden) closeResults();
        render();
        showHud();
    }

    function openResults(fromTimer) {
        results.hidden = false;
        if (hud) hud.classList.add('is-idle', 'is-suppressed');
        resultsNote.hidden = !fromTimer;
        if (fromTimer) resultsNote.textContent = 'The refresher has stopped.';
        var first = results.querySelector('[data-result]');
        if (first) first.focus();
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
    }

    function finishRefresher() {
        if (!refresherRunning) return;
        stopDrift();
        wakeHold = false;
        releaseWake();
        index = REFRESH_INDEX;
        pinned = 5;
        FIELDS[REFRESH_INDEX].level = 'Finished';
        FIELDS[REFRESH_INDEX].hex = '#808080';
        render();
        countdownEl.textContent = '00:00';
        openResults(true);
        live.textContent = 'The refresher stopped. Wake Lock off. Choose a result.';
    }

    function tick() {
        if (!refresherRunning) return;
        var left = refresherEndsAt - Date.now();
        if (left <= 0) {
            finishRefresher();
            return;
        }
        countdownEl.textContent = formatClock(left);
    }

    function startRefresher() {
        if (!active || refresherRunning) return;
        minutes = selectedMinutes();
        if (!wakeHold) {
            wakeHold = true;
            requestWake();
        }
        gridOn = false;
        index = REFRESH_INDEX;
        pinned = 5;
        refresherRunning = true;
        refresherEndsAt = Date.now() + minutes * 60 * 1000;
        drift.hidden = false;
        stage.classList.add('is-drifting');
        FIELDS[REFRESH_INDEX].level = 'Running';
        render();
        levelEl.textContent = 'Running';
        tick();
        tickTimer = setInterval(tick, 200);
        showHud();
        live.textContent = 'Image-retention refresher running for ' + String(minutes) + ' minutes. ' + REFRESH_COPY;
    }

    function setBackgroundInactive(on) {
        ['site-header', 'obit-main', 'site-footer'].forEach(function (id) {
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
        gridOn = false;
        stopDrift();
        closeResults();
        stage.hidden = false;
        document.body.classList.add('obit-testing');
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
        stopDrift();
        releaseWake();
        stage.hidden = true;
        stage.classList.remove('is-drifting');
        document.body.classList.remove('obit-testing');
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
        else if (key === '2') goTo(RED_INDEX, 2);
        else if (key === '3') showGridModule();
        else if (key === '4') goTo(BLACK_INDEX, 4);
        else if (key === '5') goTo(REFRESH_INDEX, 5);
        else if (key === ' ' || key === 'ArrowRight') goNext();
        else if (key === 'ArrowLeft') goPrev();
        else if (key === 'g' || key === 'G') toggleGrid();
        else if (key === 'r' || key === 'R') openResults(false);
        else if (key === 'Escape') exitTest();
        else handled = false;
        if (handled) {
            event.preventDefault();
            showHud();
        } else {
            showHud();
        }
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
        if (event.target && event.target.closest && event.target.closest('#obit-hud, #obit-results, button, a')) {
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
        stage = $('obit-stage');
        canvas = $('obit-canvas');
        drift = $('obit-drift');
        grid = $('obit-grid');
        hud = $('obit-hud');
        moduleEl = $('obit-module');
        levelEl = $('obit-level');
        promptEl = $('obit-prompt');
        wakeEl = $('obit-wake');
        countdownEl = $('obit-countdown');
        blackLink = $('obit-black-link');
        refreshPanel = $('obit-refresh-panel');
        results = $('obit-results');
        resultsNote = $('obit-results-note');
        guidance = $('obit-guidance');
        live = $('obit-live');
        if (!stage || !canvas) return;

        $('obit-start').addEventListener('click', startTest);
        $('obit-exit').addEventListener('click', exitTest);
        $('obit-prev').addEventListener('click', goPrev);
        $('obit-next').addEventListener('click', goNext);
        $('obit-grid-btn').addEventListener('click', toggleGrid);
        $('obit-results-btn').addEventListener('click', function () { openResults(false); });
        $('obit-start-refresh').addEventListener('click', startRefresher);
        $('obit-results-close').addEventListener('click', closeResults);
        $('obit-back').addEventListener('click', exitTest);
        $('obit-results-guide').addEventListener('click', exitTest);

        var presets = document.querySelectorAll('#obit-presets [data-minutes]');
        for (var i = 0; i < presets.length; i++) {
            presets[i].addEventListener('click', function (event) {
                if (refresherRunning) return;
                setMinutes(Number(event.currentTarget.getAttribute('data-minutes')));
                showHud();
            });
        }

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

        setMinutes(20);
        initNav();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
