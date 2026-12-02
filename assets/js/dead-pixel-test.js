/**
 * Dead pixel test: fullscreen color cycle and stuck-pixel fixer.
 * The fixer never starts without the on-page seizure confirmation.
 */
(function () {
    'use strict';

    var COLORS = [
        { name: 'Pure Black', hex: '#000000', note: 'Hot and stuck pixels show as bright dots.', lightBg: false },
        { name: 'Pure White', hex: '#FFFFFF', note: 'Dead pixels show as black dots.', lightBg: true },
        { name: 'Red', hex: '#FF0000', note: 'A green or blue dot is a stuck subpixel.', lightBg: false },
        { name: 'Green', hex: '#00FF00', note: 'A red or blue dot is a stuck subpixel.', lightBg: true },
        { name: 'Blue', hex: '#0000FF', note: 'A red or green dot is a stuck subpixel.', lightBg: false },
        { name: 'Cyan', hex: '#00FFFF', note: 'Optional. A dark spot can be a missing red subpixel.', lightBg: true },
        { name: 'Magenta', hex: '#FF00FF', note: 'Optional. A dark spot can be a missing green subpixel.', lightBg: false },
        { name: 'Yellow', hex: '#FFFF00', note: 'Optional. A dark spot can be a missing blue subpixel.', lightBg: true },
        { name: '5% Dark Gray', hex: '#0D0D0D', note: 'Optional. Near-black uniformity and glow.', lightBg: false },
        { name: '10% Dark Gray', hex: '#1A1A1A', note: 'Optional. Slightly lighter uniformity check.', lightBg: false }
    ];

    var FLASH = ['#FF0000', '#00FF00', '#0000FF'];
    var FLASH_MS = 50;
    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var STEP_DELAY_MS = 320;

    var index = 0;
    var active = false;
    var cycleMs = 0;
    var cycleTimer = null;
    var hideTimer = null;
    var stepTimer = null;
    var flashTimer = null;
    var countdownTimer = null;
    var flashIndex = 0;
    var fixerRunning = false;
    var fixerEndsAt = 0;
    var lastPointerUp = 0;
    var lastFocus = null;
    var lastModalFocus = null;
    var drag = null;
    var resize = null;
    var fsGranted = false;

    var stage;
    var canvas;
    var hud;
    var fixer;
    var flashEl;
    var fixerTime;
    var warn;
    var warnCard;
    var warnOk;
    var warnStart;
    var nameEl;
    var hexEl;
    var noteEl;
    var countEl;
    var live;

    function $(id) {
        return document.getElementById(id);
    }

    function clamp(n, min, max) {
        return Math.max(min, Math.min(max, n));
    }

    function setBackgroundInactive(on) {
        ['site-header', 'dpt-main', 'site-footer'].forEach(function (id) {
            var el = $(id);
            if (!el) return;
            if ('inert' in el) el.inert = on;
            if (on) el.setAttribute('aria-hidden', 'true');
            else el.removeAttribute('aria-hidden');
        });
    }

    function renderColor() {
        var color = COLORS[index];
        canvas.style.backgroundColor = color.hex;
        stage.style.backgroundColor = color.hex;
        stage.setAttribute('data-color', color.hex);
        stage.classList.toggle('is-light-bg', color.lightBg);
        nameEl.textContent = color.name;
        hexEl.textContent = color.hex;
        noteEl.textContent = color.note;
        countEl.textContent = (index + 1) + ' / ' + COLORS.length;
        live.textContent = color.name + ', ' + color.hex + '. ' + color.note;
    }

    function step(delta) {
        index = (index + delta + COLORS.length) % COLORS.length;
        renderColor();
    }

    function restartCycle() {
        if (cycleTimer) {
            clearInterval(cycleTimer);
            cycleTimer = null;
        }
        if (active && cycleMs > 0) {
            cycleTimer = setInterval(function () {
                step(1);
            }, cycleMs);
        }
    }

    function manualStep(delta) {
        step(delta);
        restartCycle();
    }

    function setCycle(ms) {
        cycleMs = ms;
        var buttons = document.querySelectorAll('[data-cycle]');
        for (var i = 0; i < buttons.length; i++) {
            var pressed = Number(buttons[i].getAttribute('data-cycle')) === ms;
            buttons[i].setAttribute('aria-pressed', pressed ? 'true' : 'false');
        }
        restartCycle();
    }

    function showHud() {
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (warn.hidden) hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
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
            /* Already left fullscreen. */
        }
    }

    function stopFlash() {
        if (flashTimer) {
            clearInterval(flashTimer);
            flashTimer = null;
        }
    }

    function startFlash() {
        stopFlash();
        flashTimer = setInterval(function () {
            flashEl.style.backgroundColor = FLASH[flashIndex];
            flashIndex = (flashIndex + 1) % FLASH.length;
        }, FLASH_MS);
    }

    function stopFixer() {
        fixerRunning = false;
        stopFlash();
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        flashEl.style.backgroundColor = 'transparent';
        fixer.hidden = true;
        fixer.setAttribute('data-state', 'off');
        drag = null;
        resize = null;
    }

    function finishFixer() {
        fixerRunning = false;
        stopFlash();
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        flashEl.style.backgroundColor = 'transparent';
        fixerTime.textContent = 'Done';
        fixer.setAttribute('data-state', 'done');
        live.textContent = 'Stuck pixel fixer finished. Recheck the solid colors.';
    }

    function placeDefault() {
        var size = 100;
        fixer.style.width = size + 'px';
        fixer.style.height = size + 'px';
        var sw = stage.clientWidth || window.innerWidth;
        var sh = stage.clientHeight || window.innerHeight;
        fixer.style.left = Math.max(0, Math.round((sw - size) / 2)) + 'px';
        fixer.style.top = Math.max(0, Math.round((sh - size) / 2)) + 'px';
    }

    function keepInside() {
        var rect = stage.getBoundingClientRect();
        var maxLeft = Math.max(0, rect.width - fixer.offsetWidth);
        var maxTop = Math.max(0, rect.height - fixer.offsetHeight);
        var left = parseFloat(fixer.style.left) || 0;
        var top = parseFloat(fixer.style.top) || 0;
        fixer.style.left = clamp(left, 0, maxLeft) + 'px';
        fixer.style.top = clamp(top, 0, maxTop) + 'px';
    }

    function tickCountdown() {
        var left = Math.max(0, Math.round((fixerEndsAt - Date.now()) / 1000));
        var minutes = Math.floor(left / 60);
        var seconds = left % 60;
        fixerTime.textContent = minutes + ':' + String(seconds).padStart(2, '0');
        if (left <= 0) finishFixer();
    }

    function startFixer(minutes) {
        stopFixer();
        fixer.hidden = false;
        fixerRunning = true;
        fixer.setAttribute('data-state', 'running');
        placeDefault();
        flashIndex = 0;
        flashEl.style.backgroundColor = FLASH[0];
        startFlash();
        fixerEndsAt = Date.now() + minutes * 60 * 1000;
        tickCountdown();
        countdownTimer = setInterval(tickCountdown, 250);
        live.textContent = 'Stuck pixel fixer running. Drag the square onto the stuck pixel.';
    }

    function enterTest() {
        if (active) {
            showHud();
            stage.focus();
            return;
        }
        active = true;
        renderColor();
        stage.hidden = false;
        stage.classList.add('is-open');
        setBackgroundInactive(true);
        document.body.style.overflow = 'hidden';
        showHud();
        restartCycle();
        requestFs();
        stage.focus();
    }

    function exitTest() {
        if (!active && stage.hidden) return;
        active = false;
        fsGranted = false;
        if (stepTimer) {
            clearTimeout(stepTimer);
            stepTimer = null;
        }
        if (cycleTimer) {
            clearInterval(cycleTimer);
            cycleTimer = null;
        }
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        stopFixer();
        stage.classList.remove('is-open');
        stage.hidden = true;
        hud.classList.remove('is-idle');
        setBackgroundInactive(false);
        document.body.style.overflow = '';
        exitBrowserFs();
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function openWarn() {
        lastModalFocus = document.activeElement;
        warnOk.checked = false;
        warnStart.disabled = true;
        warn.hidden = false;
        warnOk.focus();
    }

    function closeWarn() {
        warn.hidden = true;
        if (lastModalFocus && typeof lastModalFocus.focus === 'function') lastModalFocus.focus();
    }

    function confirmFixer() {
        if (!warnOk.checked) return;
        var picked = document.querySelector('input[name="dpt-minutes"]:checked');
        var minutes = picked ? Number(picked.value) : 10;
        if (minutes !== 5 && minutes !== 10) minutes = 10;
        closeWarn();
        enterTest();
        startFixer(minutes);
    }

    function onCanvasPointerUp(event) {
        if (!active || !warn.hidden) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        showHud();
        var now = Date.now();
        if (now - lastPointerUp < DOUBLE_TAP_MS) {
            lastPointerUp = 0;
            if (stepTimer) {
                clearTimeout(stepTimer);
                stepTimer = null;
            }
            exitTest();
            return;
        }
        lastPointerUp = now;
        if (stepTimer) clearTimeout(stepTimer);
        stepTimer = setTimeout(function () {
            stepTimer = null;
            if (active) manualStep(1);
        }, STEP_DELAY_MS);
    }

    function onKeyDown(event) {
        if (!warn.hidden) {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeWarn();
            } else if (event.key === 'Tab') {
                trapFocus(event);
            }
            return;
        }
        if (!active) return;

        var inChrome = event.target && event.target.closest && event.target.closest('#dpt-hud, #dpt-fixer');
        if (event.key === 'Escape') {
            event.preventDefault();
            exitTest();
            return;
        }
        if (event.key === 'ArrowRight') {
            event.preventDefault();
            manualStep(1);
            return;
        }
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            manualStep(-1);
            return;
        }
        if (event.key === ' ' || event.key === 'Spacebar') {
            if (inChrome) return;
            event.preventDefault();
            manualStep(1);
        }
    }

    function trapFocus(event) {
        var nodes = warnCard.querySelectorAll('button, input, a, [tabindex]:not([tabindex="-1"])');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            if (!nodes[i].disabled && nodes[i].offsetParent !== null) list.push(nodes[i]);
        }
        if (!list.length) return;
        var first = list[0];
        var last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function onFullscreenChange() {
        var current = document.fullscreenElement || document.webkitFullscreenElement;
        if (current) {
            if (!active) {
                fsGranted = false;
                exitBrowserFs();
                return;
            }
            fsGranted = true;
            return;
        }
        if (active && fsGranted) exitTest();
    }

    function capturePointer(event) {
        try {
            fixer.setPointerCapture(event.pointerId);
        } catch (err) {
            /* Pointer capture is optional. Drag still tracks pointermove. */
        }
    }

    function onFixerPointerDown(event) {
        if (event.target.closest('#dpt-fixer-stop')) return;
        var rect = stage.getBoundingClientRect();
        if (event.target.closest('#dpt-resize')) {
            resize = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                w: fixer.offsetWidth,
                h: fixer.offsetHeight,
                max: Math.min(480, Math.floor(Math.min(rect.width, rect.height) * 0.85))
            };
            capturePointer(event);
            event.preventDefault();
            return;
        }
        var box = fixer.getBoundingClientRect();
        drag = {
            id: event.pointerId,
            dx: event.clientX - box.left,
            dy: event.clientY - box.top
        };
        fixer.classList.add('is-dragging');
        capturePointer(event);
        event.preventDefault();
    }

    function onFixerPointerMove(event) {
        var rect = stage.getBoundingClientRect();
        if (resize && event.pointerId === resize.id) {
            var width = clamp(resize.w + (event.clientX - resize.x), 64, resize.max);
            var height = clamp(resize.h + (event.clientY - resize.y), 64, resize.max);
            fixer.style.width = width + 'px';
            fixer.style.height = height + 'px';
            keepInside();
            return;
        }
        if (!drag || event.pointerId !== drag.id) return;
        var x = event.clientX - rect.left - drag.dx;
        var y = event.clientY - rect.top - drag.dy;
        fixer.style.left = clamp(x, 0, rect.width - fixer.offsetWidth) + 'px';
        fixer.style.top = clamp(y, 0, rect.height - fixer.offsetHeight) + 'px';
    }

    function onFixerPointerUp(event) {
        if (drag && event.pointerId === drag.id) drag = null;
        if (resize && event.pointerId === resize.id) resize = null;
        fixer.classList.remove('is-dragging');
    }

    function initFaq() {
        var questions = document.querySelectorAll('.faq-question');
        questions.forEach(function (question) {
            question.addEventListener('click', function () {
                var expanded = question.getAttribute('aria-expanded') === 'true';
                questions.forEach(function (other) {
                    if (other === question) return;
                    other.setAttribute('aria-expanded', 'false');
                    if (other.nextElementSibling) other.nextElementSibling.hidden = true;
                });
                question.setAttribute('aria-expanded', expanded ? 'false' : 'true');
                if (question.nextElementSibling) question.nextElementSibling.hidden = expanded;
            });
        });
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
        nav.addEventListener('click', function (event) {
            if (!event.target.closest('a')) return;
            toggle.setAttribute('aria-expanded', 'false');
            toggle.classList.remove('active');
            nav.classList.remove('active');
        });
    }

    function init() {
        stage = $('dpt-stage');
        canvas = $('dpt-canvas');
        hud = $('dpt-hud');
        fixer = $('dpt-fixer');
        flashEl = $('dpt-flash');
        fixerTime = $('dpt-fixer-time');
        warn = $('dpt-warn');
        warnCard = $('dpt-warn-card');
        warnOk = $('dpt-warn-ok');
        warnStart = $('dpt-warn-start');
        nameEl = $('dpt-name');
        hexEl = $('dpt-hex');
        noteEl = $('dpt-note');
        countEl = $('dpt-count');
        live = $('dpt-live');

        if (!stage || !canvas || !hud || !fixer || !warn) return;

        $('dpt-start').addEventListener('click', function () {
            lastFocus = $('dpt-start');
            enterTest();
        });
        $('dpt-open-fixer').addEventListener('click', function () {
            lastFocus = $('dpt-open-fixer');
            openWarn();
        });
        $('dpt-hud-fixer').addEventListener('click', function () {
            lastFocus = $('dpt-hud-fixer');
            openWarn();
        });
        $('dpt-prev').addEventListener('click', function () { manualStep(-1); showHud(); });
        $('dpt-next').addEventListener('click', function () { manualStep(1); showHud(); });
        $('dpt-exit').addEventListener('click', exitTest);
        $('dpt-fixer-stop').addEventListener('click', function () {
            stopFixer();
            live.textContent = 'Stuck pixel fixer stopped.';
        });
        $('dpt-warn-cancel').addEventListener('click', closeWarn);
        warnStart.addEventListener('click', confirmFixer);
        warnOk.addEventListener('change', function () {
            warnStart.disabled = !warnOk.checked;
        });

        document.addEventListener('click', function (event) {
            var button = event.target.closest('[data-cycle]');
            if (!button) return;
            setCycle(Number(button.getAttribute('data-cycle')));
            if (active) showHud();
        });

        canvas.addEventListener('pointerup', onCanvasPointerUp);
        stage.addEventListener('pointerdown', showHud);
        stage.addEventListener('pointermove', showHud);
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('fullscreenchange', onFullscreenChange);
        document.addEventListener('webkitfullscreenchange', onFullscreenChange);
        document.addEventListener('visibilitychange', function () {
            if (!fixerRunning) return;
            if (document.hidden) stopFlash();
            else startFlash();
        });

        fixer.addEventListener('pointerdown', onFixerPointerDown);
        fixer.addEventListener('pointermove', onFixerPointerMove);
        fixer.addEventListener('pointerup', onFixerPointerUp);
        fixer.addEventListener('pointercancel', onFixerPointerUp);

        setCycle(0);
        renderColor();
        initFaq();
        initNav();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
