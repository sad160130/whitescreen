/**
 * Zoom lighting controls. Kelvin math lives in zoom-lighting-kelvin.js.
 * The fullscreen light field is always ad-free.
 * The optional camera preview is local only: it is never recorded, uploaded, or stored.
 */
(function () {
    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var STORAGE_KEY = 'zl-kelvin-brightness';
    var PRESETS = [
        { key: '1', k: 2700, name: 'Warm lamp' },
        { key: '2', k: 3200, name: 'Warm indoor' },
        { key: '3', k: 4000, name: 'Neutral' },
        { key: '4', k: 5000, name: 'Neutral-cool' },
        { key: '5', k: 5600, name: 'Daylight-style' },
        { key: '6', k: 6500, name: 'Screen white' }
    ];

    var kelvin = 4500;
    var brightness = 100;
    var active = false;
    var cameraOn = false;
    var cameraToken = 0;
    var stream = null;
    var wakeSentinel = null;
    var wakeHold = false;
    var intentionalRelease = false;
    var hideTimer = 0;
    var lastTap = 0;
    var downX = 0;
    var downY = 0;
    var downAt = 0;
    var lastFocus = null;

    var stage;
    var field;
    var hud;
    var preview;
    var pageCamera;
    var stageCamera;
    var kelvinInputs;
    var brightnessInputs;
    var presetButtons;
    var pageCameraInput;
    var hudCameraButton;
    var wakeEls;
    var readoutEls;
    var live;
    var cameraStatus;

    function $(id) {
        return document.getElementById(id);
    }

    function snapKelvin(value) {
        var n = Math.round(Number(value) / 100) * 100;
        if (!isFinite(n)) return 4500;
        if (n < 2700) return 2700;
        if (n > 6500) return 6500;
        return n;
    }

    function snapBrightness(value) {
        var n = Math.round(Number(value) / 5) * 5;
        if (!isFinite(n)) return 100;
        if (n < 10) return 10;
        if (n > 100) return 100;
        return n;
    }

    function bandName(k) {
        var i;
        for (i = 0; i < PRESETS.length; i++) {
            if (PRESETS[i].k === k) return PRESETS[i].name.toLowerCase();
        }
        if (k <= 2900) return 'warm lamp';
        if (k <= 3600) return 'warm indoor';
        if (k < 4800) return 'neutral';
        if (k <= 5300) return 'neutral-cool';
        if (k <= 6100) return 'daylight-style';
        return 'cool';
    }

    function loadSettings() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            var data = JSON.parse(raw);
            if (!data || typeof data !== 'object') return;
            if (typeof data.kelvin === 'number') kelvin = snapKelvin(data.kelvin);
            if (typeof data.brightness === 'number') brightness = snapBrightness(data.brightness);
        } catch (err) {
            /* Storage can be blocked. Defaults still work. */
        }
    }

    function saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                kelvin: kelvin,
                brightness: brightness
            }));
        } catch (err) {
            /* Nothing else is stored. Camera state is never written. */
        }
    }

    function setText(nodes, text) {
        var i;
        for (i = 0; i < nodes.length; i++) nodes[i].textContent = text;
    }

    function render() {
        var color = window.ZoomLightingKelvin.colorAtKelvin(kelvin, brightness / 100);
        var name = bandName(kelvin);
        var i;
        if (preview) preview.style.backgroundColor = color.hex;
        if (field) field.style.backgroundColor = color.hex;
        if (stage) stage.style.backgroundColor = color.hex;
        for (i = 0; i < kelvinInputs.length; i++) {
            kelvinInputs[i].value = String(kelvin);
            kelvinInputs[i].setAttribute('aria-valuetext', kelvin + ' kelvin, ' + name);
        }
        for (i = 0; i < brightnessInputs.length; i++) {
            brightnessInputs[i].value = String(brightness);
            brightnessInputs[i].setAttribute('aria-valuetext', brightness + ' percent');
        }
        for (i = 0; i < presetButtons.length; i++) {
            var match = Number(presetButtons[i].getAttribute('data-kelvin')) === kelvin;
            presetButtons[i].setAttribute('aria-pressed', match ? 'true' : 'false');
        }
        setText(readoutEls, kelvin + ' K · ' + name + ' · ' + brightness + '% · ' + color.hex);
        if (live) {
            live.textContent = kelvin + ' kelvin, ' + name + ', ' + brightness + ' percent, ' + color.hex + '.';
        }
    }

    function setKelvin(value) {
        kelvin = snapKelvin(value);
        render();
        saveSettings();
    }

    function setBrightness(value) {
        brightness = snapBrightness(value);
        render();
        saveSettings();
    }

    function wakeSupported() {
        return !!(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
    }

    function setWake(text) {
        setText(wakeEls, text);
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
        setWake(wakeSupported() ? 'Wake Lock off' : 'Screen may sleep: wake lock unavailable');
    }

    function requestWake() {
        if (!active || !wakeHold) return;
        if (document.visibilityState === 'hidden') return;
        if (!wakeSupported()) {
            setWake('Screen may sleep: wake lock unavailable');
            return;
        }
        if (wakeSentinel) return;
        var pending;
        try {
            pending = navigator.wakeLock.request('screen');
        } catch (err) {
            setWake('Screen may sleep: wake lock unavailable');
            return;
        }
        if (!pending || typeof pending.then !== 'function') {
            setWake('Screen may sleep: wake lock unavailable');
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
            /* MDN: the request can be rejected in power-save or on a low battery. */
            if (active && wakeHold) setWake('Screen may sleep: wake lock unavailable');
        });
    }

    function stopTracks(media) {
        if (!media || typeof media.getTracks !== 'function') return;
        media.getTracks().forEach(function (track) {
            try {
                track.stop();
            } catch (err) {
                /* Track already stopped. */
            }
        });
    }

    function clearCameraElements() {
        [pageCamera, stageCamera].forEach(function (video) {
            if (!video) return;
            video.srcObject = null;
            video.hidden = true;
        });
    }

    function stopCamera() {
        cameraToken += 1;
        var current = stream;
        stream = null;
        stopTracks(current);
        clearCameraElements();
        cameraOn = false;
        if (pageCameraInput) pageCameraInput.checked = false;
        if (hudCameraButton) hudCameraButton.setAttribute('aria-pressed', 'false');
    }

    function setCameraStatus(text) {
        if (!cameraStatus) return;
        cameraStatus.textContent = text;
    }

    function setCamera(on) {
        if (!on) {
            stopCamera();
            setCameraStatus('Camera preview is off. Nothing was recorded or uploaded.');
            return;
        }
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            stopCamera();
            setCameraStatus('Camera preview is unavailable in this browser. The light still works.');
            return;
        }
        cameraToken += 1;
        var token = cameraToken;
        cameraOn = true;
        if (pageCameraInput) pageCameraInput.checked = true;
        if (hudCameraButton) hudCameraButton.setAttribute('aria-pressed', 'true');
        setCameraStatus('The preview stays on this device. It is not recorded, uploaded, or stored.');
        var pending;
        try {
            pending = navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'user' },
                audio: false
            });
        } catch (err) {
            stopCamera();
            setCameraStatus('Camera preview was blocked. The light still works.');
            return;
        }
        pending.then(function (media) {
            if (!cameraOn || token !== cameraToken || document.visibilityState === 'hidden') {
                stopTracks(media);
                return;
            }
            stream = media;
            [pageCamera, stageCamera].forEach(function (video) {
                if (!video) return;
                video.srcObject = media;
                video.hidden = false;
                var play = video.play();
                if (play && typeof play.catch === 'function') play.catch(function () {});
            });
        }).catch(function () {
            if (token !== cameraToken) return;
            stopCamera();
            setCameraStatus('Camera permission was denied. The light still works.');
        });
    }

    function showHud() {
        if (!hud || !active) return;
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (!active) return;
            if (hud.contains(document.activeElement)) {
                showHud();
                return;
            }
            hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function setBackgroundInactive(on) {
        ['site-header', 'zl-main', 'site-footer'].forEach(function (id) {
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
            /* Fullscreen can be denied. The fixed light still covers the viewport. */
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

    function enterLight() {
        if (active) {
            requestFs();
            showHud();
            return;
        }
        active = true;
        wakeHold = true;
        lastFocus = document.activeElement && document.activeElement !== document.body
            ? document.activeElement
            : $('zl-start');
        stage.hidden = false;
        document.body.classList.add('zl-on');
        setBackgroundInactive(true);
        showHud();
        requestFs();
        requestWake();
        stage.focus();
    }

    function exitLight() {
        if (!active) return;
        active = false;
        wakeHold = false;
        if (hideTimer) clearTimeout(hideTimer);
        hud.classList.remove('is-idle');
        stage.hidden = true;
        document.body.classList.remove('zl-on');
        setBackgroundInactive(false);
        releaseWake();
        setWake('Wake Lock off');
        stopCamera();
        setCameraStatus('The preview stays on this device. It is not recorded, uploaded, or stored.');
        exitBrowserFs();
        if (live) live.textContent = 'Exited the fill light.';
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function typingTarget(event) {
        var target = event.target;
        if (!target || !target.tagName) return false;
        var tag = target.tagName;
        return tag === 'INPUT' && target.type !== 'range' && target.type !== 'checkbox'
            || tag === 'TEXTAREA'
            || tag === 'SELECT'
            || target.isContentEditable;
    }

    function onKeyDown(event) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (typingTarget(event)) {
            if (active && event.key === 'Escape') {
                event.preventDefault();
                exitLight();
            }
            return;
        }
        var key = event.key;
        if (key === 'Escape') {
            if (!active) return;
            event.preventDefault();
            exitLight();
            return;
        }
        if (event.repeat && key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown') return;

        if (key >= '1' && key <= '6') {
            event.preventDefault();
            setKelvin(PRESETS[Number(key) - 1].k);
            showHud();
            return;
        }
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
            event.preventDefault();
            var step = event.shiftKey ? 500 : 100;
            setKelvin(kelvin + (key === 'ArrowRight' ? step : -step));
            showHud();
            return;
        }
        if (key === 'ArrowUp' || key === 'ArrowDown') {
            event.preventDefault();
            setBrightness(brightness + (key === 'ArrowUp' ? 5 : -5));
            showHud();
            return;
        }
        if (key === 'c' || key === 'C') {
            event.preventDefault();
            setCamera(!cameraOn);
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
        if (event.target && event.target.closest && event.target.closest('#zl-hud, button, a, input, label')) {
            showHud();
            return;
        }
        var dx = event.clientX - downX;
        var dy = event.clientY - downY;
        var now = Date.now();
        var isTap = Math.abs(dx) < 24 && Math.abs(dy) < 24 && (now - downAt) < 400;
        if (isTap && (now - lastTap) < DOUBLE_TAP_MS) {
            lastTap = 0;
            exitLight();
            return;
        }
        lastTap = isTap ? now : 0;
    }

    function bindRange(inputs, setter) {
        var i;
        for (i = 0; i < inputs.length; i++) {
            inputs[i].addEventListener('input', function (event) {
                setter(event.target.value);
                showHud();
            });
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
        if (!window.ZoomLightingKelvin) return;
        stage = $('zl-stage');
        field = $('zl-field');
        hud = $('zl-hud');
        preview = $('zl-preview');
        pageCamera = $('zl-page-camera');
        stageCamera = $('zl-stage-camera');
        pageCameraInput = $('zl-camera');
        hudCameraButton = $('zl-hud-camera');
        cameraStatus = $('zl-camera-status');
        live = $('zl-live');
        kelvinInputs = Array.prototype.slice.call(document.querySelectorAll('[data-zl-kelvin]'));
        brightnessInputs = Array.prototype.slice.call(document.querySelectorAll('[data-zl-brightness]'));
        presetButtons = Array.prototype.slice.call(document.querySelectorAll('[data-kelvin]'));
        readoutEls = Array.prototype.slice.call(document.querySelectorAll('[data-zl-readout]'));
        wakeEls = Array.prototype.slice.call(document.querySelectorAll('[data-zl-wake]'));
        if (!stage || !preview) return;

        loadSettings();
        render();
        setWake('Wake Lock turns on while the light is fullscreen, when this browser allows it.');

        $('zl-start').addEventListener('click', enterLight);
        $('zl-exit').addEventListener('click', exitLight);
        $('zl-back').addEventListener('click', exitLight);
        bindRange(kelvinInputs, setKelvin);
        bindRange(brightnessInputs, setBrightness);
        presetButtons.forEach(function (button) {
            button.addEventListener('click', function () {
                setKelvin(button.getAttribute('data-kelvin'));
                showHud();
            });
        });
        if (pageCameraInput) {
            pageCameraInput.addEventListener('change', function () {
                setCamera(pageCameraInput.checked);
            });
        }
        if (hudCameraButton) {
            hudCameraButton.addEventListener('click', function () {
                setCamera(!cameraOn);
                showHud();
            });
        }

        document.addEventListener('keydown', onKeyDown);
        stage.addEventListener('pointerdown', onPointerDown);
        stage.addEventListener('pointerup', onPointerUp);
        stage.addEventListener('pointermove', function () {
            if (active) showHud();
        });
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') {
                if (active) releaseWake();
                if (cameraOn || stream) {
                    stopCamera();
                    setCameraStatus('Camera preview stopped because the tab is hidden. Nothing was uploaded.');
                }
                return;
            }
            if (active && wakeHold) requestWake();
        });
        window.addEventListener('pagehide', function () {
            wakeHold = false;
            releaseWake();
            stopCamera();
        });
        initNav();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
