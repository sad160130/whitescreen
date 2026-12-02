/**
 * Chroma Key Studio on green-screen.html.
 * Presets publish an exact hex at 100% brightness.
 * Tracking markers are a separate overlay and do not recolor the canvas.
 * Screen Wake Lock is requested only while the studio is open and the toggle is on.
 */
(function () {
    'use strict';

    var PRESETS = [
        { id: 'broadcast', name: 'Broadcast Chroma Green', hex: '#00B140' },
        { id: 'digital', name: 'Pure Digital Green', hex: '#00FF00' },
        { id: 'chroma-blue', name: 'Chroma Blue', hex: '#0047BB' },
        { id: 'digital-blue', name: 'Pure Digital Blue', hex: '#0000FF' },
        { id: 'lime', name: 'Lime', hex: '#32CD32' }
    ];

    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;

    var presetIndex = 0;
    var brightness = 100;
    var markersOn = false;
    var markerSize = 56;
    var markerOpacity = 100;
    var wakeWanted = true;
    var wakeSentinel = null;
    var studioOn = false;
    var hideTimer = null;
    var lastPointerUp = 0;
    var lastFocus = null;

    var preview;
    var previewColor;
    var previewMarkers;
    var stage;
    var canvas;
    var stageMarkers;
    var hud;
    var live;

    function $(id) {
        return document.getElementById(id);
    }

    function currentPreset() {
        return PRESETS[presetIndex];
    }

    function scaleColor(hex, percent) {
        var value = parseInt(hex.slice(1), 16);
        var factor = Math.max(0, Math.min(100, percent)) / 100;
        var channels = [
            Math.round(((value >> 16) & 255) * factor),
            Math.round(((value >> 8) & 255) * factor),
            Math.round((value & 255) * factor)
        ];
        var next = '#' + channels.map(function (channel) {
            var byte = channel.toString(16).toUpperCase();
            return byte.length === 1 ? '0' + byte : byte;
        }).join('');
        return { hex: next, rgb: channels.join(', ') };
    }

    function showHud() {
        if (!hud) return;
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (studioOn) hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function setText(id, text) {
        var el = $(id);
        if (el) el.textContent = text;
    }

    function applyMarkerVars(el) {
        if (!el) return;
        el.style.setProperty('--marker-size', markerSize + 'px');
        el.style.setProperty('--marker-opacity', String(markerOpacity / 100));
    }

    function render() {
        var preset = currentPreset();
        var color = scaleColor(preset.hex, brightness);
        if (previewColor) previewColor.style.backgroundColor = color.hex;
        if (canvas) canvas.style.backgroundColor = color.hex;
        if (stage) stage.style.backgroundColor = color.hex;
        applyMarkerVars(preview);
        applyMarkerVars(stage);

        setText('cks-hex', color.hex);
        setText('cks-rgb', 'RGB ' + color.rgb);
        setText('cks-brightness-value', brightness + '%');
        setText('cks-hud-name', preset.name);
        setText('cks-hud-hex', color.hex);
        setText('cks-hud-rgb', 'RGB ' + color.rgb);
        setText('cks-hud-brightness-value', brightness + '%');

        ['cks-brightness', 'cks-hud-brightness'].forEach(function (id) {
            var slider = $(id);
            if (!slider) return;
            if (Number(slider.value) !== brightness) slider.value = String(brightness);
            slider.setAttribute('aria-valuenow', String(brightness));
        });
        ['cks-marker-size', 'cks-hud-marker-size'].forEach(function (id) {
            var slider = $(id);
            if (slider && Number(slider.value) !== markerSize) slider.value = String(markerSize);
        });
        ['cks-marker-opacity', 'cks-hud-marker-opacity'].forEach(function (id) {
            var slider = $(id);
            if (slider && Number(slider.value) !== markerOpacity) slider.value = String(markerOpacity);
        });
        setText('cks-marker-size-value', markerSize + ' px');
        setText('cks-hud-marker-size-value', markerSize + ' px');
        setText('cks-marker-opacity-value', markerOpacity + '%');
        setText('cks-hud-marker-opacity-value', markerOpacity + '%');

        document.querySelectorAll('[data-preset]').forEach(function (button) {
            var on = button.getAttribute('data-preset') === preset.id;
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (previewMarkers) previewMarkers.hidden = !markersOn;
        if (stageMarkers) stageMarkers.hidden = !markersOn;
        document.querySelectorAll('[data-markers]').forEach(function (button) {
            button.setAttribute('aria-pressed', markersOn ? 'true' : 'false');
        });
    }

    function setPreset(id, announce) {
        var next = PRESETS.findIndex(function (preset) { return preset.id === id; });
        if (next < 0) return;
        presetIndex = next;
        brightness = 100;
        render();
        if (announce !== false && live) {
            live.textContent = currentPreset().name + ', ' + currentPreset().hex + '. Brightness reset to 100%.';
        }
    }

    function stepPreset(delta) {
        presetIndex = (presetIndex + delta + PRESETS.length) % PRESETS.length;
        brightness = 100;
        render();
        if (live) live.textContent = currentPreset().name + ', ' + currentPreset().hex + '.';
    }

    function cycleBlue() {
        setPreset(currentPreset().id === 'chroma-blue' ? 'digital-blue' : 'chroma-blue');
    }

    function setMarkers(on) {
        markersOn = !!on;
        render();
        if (live) live.textContent = markersOn ? 'Tracking markers on. The key color is unchanged.' : 'Tracking markers off.';
    }

    function setBrightness(value) {
        brightness = Math.max(0, Math.min(100, Math.round(value)));
        render();
    }

    function setMarkerSize(value) {
        markerSize = Math.max(24, Math.min(120, Math.round(value)));
        render();
    }

    function setMarkerOpacity(value) {
        markerOpacity = Math.max(15, Math.min(100, Math.round(value)));
        render();
    }

    function setWakeStatus(pageText, hudText) {
        setText('cks-wake-status', pageText);
        setText('cks-hud-wake', hudText || pageText);
    }

    function wakeSupported() {
        return !!(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
    }

    function releaseWake() {
        var current = wakeSentinel;
        wakeSentinel = null;
        if (!current || typeof current.release !== 'function') return;
        try {
            var result = current.release();
            if (result && typeof result.catch === 'function') result.catch(function () {});
        } catch (err) {
            /* Already released. */
        }
    }

    function requestWake() {
        if (!studioOn || !wakeWanted) return;
        if (document.visibilityState !== 'visible') return;
        if (!wakeSupported()) {
            setWakeStatus('Screen Wake Lock is not supported in this browser. Turn off auto-brightness and the screen saver.', 'Wake Lock is not supported.');
            return;
        }
        if (wakeSentinel) return;
        var pending;
        try {
            pending = navigator.wakeLock.request('screen');
        } catch (err) {
            setWakeStatus('Screen Wake Lock was not granted. Turn off auto-brightness and the screen saver.', 'Wake Lock was not granted.');
            return;
        }
        if (!pending || typeof pending.then !== 'function') return;
        pending.then(function (sentinel) {
            if (!studioOn || !wakeWanted) {
                if (sentinel && typeof sentinel.release === 'function') {
                    var dropped = sentinel.release();
                    if (dropped && typeof dropped.catch === 'function') dropped.catch(function () {});
                }
                return;
            }
            wakeSentinel = sentinel;
            if (sentinel && typeof sentinel.addEventListener === 'function') {
                sentinel.addEventListener('release', function () {
                    if (wakeSentinel === sentinel) wakeSentinel = null;
                });
            }
            setWakeStatus('Screen Wake Lock is on. Also disable the display auto-brightness and screen saver.', 'Wake Lock is on.');
        }).catch(function () {
            if (studioOn && wakeWanted) {
                setWakeStatus('Screen Wake Lock was not granted. Turn off auto-brightness and the screen saver.', 'Wake Lock was not granted.');
            }
        });
    }

    function idleWakeStatus() {
        if (!wakeWanted) {
            setWakeStatus('Screen Wake Lock is off. The display can still sleep during a shoot.', 'Wake Lock is off.');
            return;
        }
        if (!wakeSupported()) {
            setWakeStatus('Screen Wake Lock is not supported in this browser. Turn off auto-brightness and the screen saver.', 'Wake Lock is not supported.');
            return;
        }
        setWakeStatus('Screen Wake Lock turns on in fullscreen when this browser supports it. Also disable the display auto-brightness and screen saver.', 'Wake Lock turns on in fullscreen.');
    }

    function setWakeWanted(on) {
        wakeWanted = !!on;
        document.querySelectorAll('[data-wake]').forEach(function (box) {
            box.checked = wakeWanted;
        });
        if (!studioOn) {
            idleWakeStatus();
            return;
        }
        if (wakeWanted) requestWake();
        else {
            releaseWake();
            setWakeStatus('Screen Wake Lock is off.', 'Wake Lock is off.');
        }
        showHud();
    }

    function setBackgroundInactive(on) {
        ['site-header', 'cks-main', 'site-footer'].forEach(function (id) {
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
            /* Already left fullscreen. */
        }
    }

    function enterStudio() {
        if (studioOn) {
            requestFs();
            showHud();
            return;
        }
        studioOn = true;
        lastFocus = document.activeElement && document.activeElement !== document.body
            ? document.activeElement
            : $('cks-start');
        stage.hidden = false;
        document.body.classList.add('cks-lock');
        setBackgroundInactive(true);
        showHud();
        requestFs();
        requestWake();
        if (live) live.textContent = currentPreset().name + ' fullscreen. ' + scaleColor(currentPreset().hex, brightness).hex + '.';
        stage.focus();
    }

    function exitStudio() {
        if (!studioOn) return;
        studioOn = false;
        if (hideTimer) clearTimeout(hideTimer);
        hud.classList.remove('is-idle');
        stage.hidden = true;
        document.body.classList.remove('cks-lock');
        setBackgroundInactive(false);
        releaseWake();
        exitBrowserFs();
        idleWakeStatus();
        if (live) live.textContent = 'Exited the chroma studio.';
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function typingTarget(event) {
        var target = event.target;
        if (!target || !target.tagName) return false;
        var tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    function onKeyDown(event) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (typingTarget(event)) {
            if (studioOn && event.key === 'Escape') {
                event.preventDefault();
                exitStudio();
            }
            return;
        }
        var key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if (event.repeat && key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'ArrowDown' && key !== 'ArrowUp') return;

        if (key === 'Escape') {
            if (!studioOn) return;
            event.preventDefault();
            exitStudio();
            return;
        }
        if (key === 'g') {
            event.preventDefault();
            setPreset('broadcast');
        } else if (key === 'd') {
            event.preventDefault();
            setPreset('digital');
        } else if (key === 'b') {
            event.preventDefault();
            cycleBlue();
        } else if (key === 'l') {
            event.preventDefault();
            setPreset('lime');
        } else if (key === 'm') {
            event.preventDefault();
            setMarkers(!markersOn);
        } else if (key === 'f') {
            event.preventDefault();
            enterStudio();
        } else if (studioOn && (key === 'ArrowRight' || key === 'ArrowDown')) {
            event.preventDefault();
            stepPreset(1);
        } else if (studioOn && (key === 'ArrowLeft' || key === 'ArrowUp')) {
            event.preventDefault();
            stepPreset(-1);
        } else {
            return;
        }
        if (studioOn) showHud();
    }

    function onStagePointerUp(event) {
        if (!studioOn) return;
        if (event.target && event.target.closest && event.target.closest('#cks-hud')) {
            lastPointerUp = 0;
            return;
        }
        var now = Date.now();
        if (now - lastPointerUp < DOUBLE_TAP_MS) {
            lastPointerUp = 0;
            exitStudio();
            return;
        }
        lastPointerUp = now;
    }

    function bindRange(id, handler) {
        var el = $(id);
        if (!el) return;
        el.addEventListener('input', function () {
            handler(Number(el.value));
            if (studioOn) showHud();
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
        preview = $('cks-preview');
        previewColor = $('cks-preview-color');
        previewMarkers = $('cks-preview-markers');
        stage = $('cks-stage');
        canvas = $('cks-canvas');
        stageMarkers = $('cks-markers');
        hud = $('cks-hud');
        live = $('cks-live');
        if (!preview || !stage || !canvas || !hud) return;

        $('cks-start').addEventListener('click', function () {
            lastFocus = $('cks-start');
            enterStudio();
        });
        $('cks-exit').addEventListener('click', exitStudio);
        $('cks-reset-brightness').addEventListener('click', function () {
            setBrightness(100);
            if (live) live.textContent = 'Brightness reset to 100%. Key color ' + currentPreset().hex + '.';
        });

        document.addEventListener('click', function (event) {
            var preset = event.target.closest && event.target.closest('[data-preset]');
            if (preset) {
                setPreset(preset.getAttribute('data-preset'));
                if (studioOn) showHud();
                return;
            }
            var markerBtn = event.target.closest && event.target.closest('[data-markers]');
            if (markerBtn) {
                setMarkers(!markersOn);
                if (studioOn) showHud();
            }
        });

        document.querySelectorAll('[data-wake]').forEach(function (box) {
            box.addEventListener('change', function () {
                setWakeWanted(box.checked);
            });
        });

        bindRange('cks-brightness', setBrightness);
        bindRange('cks-hud-brightness', setBrightness);
        bindRange('cks-marker-size', setMarkerSize);
        bindRange('cks-hud-marker-size', setMarkerSize);
        bindRange('cks-marker-opacity', setMarkerOpacity);
        bindRange('cks-hud-marker-opacity', setMarkerOpacity);

        stage.addEventListener('pointerdown', showHud);
        stage.addEventListener('pointermove', showHud);
        stage.addEventListener('pointerup', onStagePointerUp);
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('visibilitychange', function () {
            if (!studioOn || !wakeWanted) return;
            if (document.visibilityState === 'visible') {
                wakeSentinel = null;
                requestWake();
            }
        });

        render();
        idleWakeStatus();
        initNav();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
