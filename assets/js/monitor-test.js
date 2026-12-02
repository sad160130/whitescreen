/**
 * Monitor test: six fullscreen patterns.
 * The stuck-pixel fixer stays on /dead-pixel-test.html. This file does not flash.
 */
(function () {
    'use strict';

    var PIXEL_NOTE = 'Look for always-black (dead), always-white (hot), or locked red, green, or blue (stuck) pixels, especially at the edges and corners.';
    var GAMMA_NOTE = 'Approximate gamma 2.2 / sRGB code-value ramp. Visible stripes are banding. Steps that collapse into black are black crush. This browser page is not a calibrated colorimeter. The sRGB transfer function is defined in IEC 61966-2-1.';
    var SHARP_NOTE = 'ClearType and subpixel rendering are platform settings. This pattern only shows softness, ringing, or misconvergence.';
    var COLOR_NOTE = 'Reference patch for visual comparison, not a hardware calibration. sRGB is defined by IEC 61966-2-1 and is the default CSS color space in W3C CSS Color Module Level 4. ITU-R BT.709 defines the HD video primaries.';
    var BLEED_NOTE = 'Dim or darken the room, sit on-axis, and inspect the edges and corners for backlight bleed, clouding, or dirty-screen effect.';

    var MODULES = [
        {
            id: 'pixels',
            name: 'Dead / Stuck Pixel',
            patterns: [
                { id: 'black', name: 'Pure Black', kind: 'solid', hex: '#000000', note: PIXEL_NOTE + ' On black, hot and stuck pixels show as bright dots.' },
                { id: 'white', name: 'Pure White', kind: 'solid', hex: '#FFFFFF', note: PIXEL_NOTE + ' On white, dead pixels show as black dots.' },
                { id: 'red', name: 'Red', kind: 'solid', hex: '#FF0000', note: PIXEL_NOTE + ' On red, a green or blue speck is another subpixel stuck on.' },
                { id: 'green', name: 'Green', kind: 'solid', hex: '#00FF00', note: PIXEL_NOTE + ' On green, a red or blue speck is another subpixel stuck on.' },
                { id: 'blue', name: 'Blue', kind: 'solid', hex: '#0000FF', note: PIXEL_NOTE + ' On blue, a red or green speck is another subpixel stuck on.' },
                { id: 'cyan', name: 'Cyan', kind: 'solid', hex: '#00FFFF', note: PIXEL_NOTE + ' Optional cyan. A dark spot can be a missing red subpixel.' },
                { id: 'magenta', name: 'Magenta', kind: 'solid', hex: '#FF00FF', note: PIXEL_NOTE + ' Optional magenta. A dark spot can be a missing green subpixel.' },
                { id: 'yellow', name: 'Yellow', kind: 'solid', hex: '#FFFF00', note: PIXEL_NOTE + ' Optional yellow. A dark spot can be a missing blue subpixel.' }
            ]
        },
        {
            id: 'gamma',
            name: 'Grayscale & Gamma 2.2',
            patterns: [
                { id: 'ramp-h', name: 'Horizontal ramp', kind: 'ramp', dir: 'h', note: GAMMA_NOTE + ' This ramp runs left to right from code 0 to 255.' },
                { id: 'ramp-v', name: 'Vertical ramp', kind: 'ramp', dir: 'v', note: GAMMA_NOTE + ' Optional vertical ramp, from code 0 at the top to 255 at the bottom.' },
                { id: 'steps', name: '17-level gray chart', kind: 'steps', note: 'Seventeen gray steps from code 0 to 255, in increments of 16. If 16 and 32 collapse into 0, shadows are crushed. Each step should stay distinct from its neighbors. Approximate gamma 2.2 / sRGB, not a colorimeter reading. See IEC 61966-2-1.' }
            ]
        },
        {
            id: 'sharpness',
            name: 'Contrast & Sharpness',
            patterns: [
                { id: 'wedge', name: 'Resolution wedges', kind: 'wedge', note: 'High-contrast resolution wedges. Line frequency increases toward the far edge. Where the lines merge, the panel is past the detail it can hold. ' + SHARP_NOTE },
                { id: 'lines-1', name: '1-pixel line pairs', kind: 'lines', size: 1, note: '1-pixel black and white pairs, horizontal on the left and vertical on the right, drawn in device pixels. ' + SHARP_NOTE },
                { id: 'lines-2', name: '2-pixel line pairs', kind: 'lines', size: 2, note: '2-pixel black and white pairs, horizontal on the left and vertical on the right, drawn in device pixels. ' + SHARP_NOTE },
                { id: 'text-white', name: 'Text on white', kind: 'text', bg: '#FFFFFF', fg: '#000000', note: 'Mixed-size serif and sans text on white. ' + SHARP_NOTE },
                { id: 'text-black', name: 'Text on black', kind: 'text', bg: '#000000', fg: '#FFFFFF', note: 'Mixed-size serif and sans text on black. ' + SHARP_NOTE },
                { id: 'text-gray', name: 'Text on mid-gray', kind: 'text', bg: '#808080', split: true, note: 'Mixed-size serif and sans text on mid-gray (#808080), black type on the left and white type on the right. ' + SHARP_NOTE }
            ]
        },
        {
            id: 'color',
            name: 'Color Accuracy',
            patterns: [
                { id: 'red', name: 'sRGB red', kind: 'solid', hex: '#FF0000', note: COLOR_NOTE },
                { id: 'green', name: 'sRGB green', kind: 'solid', hex: '#00FF00', note: COLOR_NOTE },
                { id: 'blue', name: 'sRGB blue', kind: 'solid', hex: '#0000FF', note: COLOR_NOTE },
                { id: 'yellow', name: 'sRGB yellow', kind: 'solid', hex: '#FFFF00', note: COLOR_NOTE },
                { id: 'cyan', name: 'sRGB cyan', kind: 'solid', hex: '#00FFFF', note: COLOR_NOTE },
                { id: 'magenta', name: 'sRGB magenta', kind: 'solid', hex: '#FF00FF', note: COLOR_NOTE },
                { id: 'white', name: 'White', kind: 'solid', hex: '#FFFFFF', note: COLOR_NOTE },
                { id: 'black', name: 'Black', kind: 'solid', hex: '#000000', note: COLOR_NOTE },
                { id: 'chart', name: '24-patch reference', kind: 'chart', note: 'Twenty-four reference patches use widely published sRGB hex approximations for visual comparison, not a hardware calibration. ' + COLOR_NOTE }
            ]
        },
        {
            id: 'bleed',
            name: 'Backlight Bleed & Uniformity',
            patterns: [
                { id: 'g0', name: '0% black', kind: 'solid', hex: '#000000', note: 'Fullscreen 0% black (#000000). ' + BLEED_NOTE },
                { id: 'g5', name: '5% gray', kind: 'solid', hex: '#0D0D0D', note: 'Fullscreen 5% gray (#0D0D0D). ' + BLEED_NOTE },
                { id: 'g10', name: '10% gray', kind: 'solid', hex: '#1A1A1A', note: 'Fullscreen 10% gray (#1A1A1A). ' + BLEED_NOTE }
            ]
        },
        {
            id: 'motion',
            name: 'Motion / Ghosting',
            patterns: [
                { id: 'bar', name: 'Moving bar', kind: 'motion', note: '' }
            ]
        }
    ];

    var SPEEDS = [
        { label: 'Slow', px: 140 },
        { label: 'Medium', px: 420 },
        { label: 'Fast', px: 980 }
    ];

    var TEXT_SAMPLE = 'The monitor test checks text edges with serif and sans type. Look for soft strokes, colored fringes, or bright ringing beside the letters.';
    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var STEP_DELAY_MS = 320;

    var modIndex = 0;
    var patIndex = 0;
    var speedIndex = 1;
    var invert = false;
    var motionPaused = false;
    var active = false;
    var fsGranted = false;
    var hideTimer = null;
    var stepTimer = null;
    var lastPointerUp = 0;
    var lastFocus = null;
    var rafId = 0;
    var motionLast = 0;
    var motionPos = 0;

    var stage;
    var surface;
    var motionEl;
    var bar;
    var hud;
    var nameEl;
    var noteEl;
    var countEl;
    var live;
    var fixerLink;
    var speedRow;
    var playBtn;

    function $(id) {
        return document.getElementById(id);
    }

    function currentModule() {
        return MODULES[modIndex];
    }

    function currentPattern() {
        return currentModule().patterns[patIndex];
    }

    function prefersReducedMotion() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function motionNote() {
        var speed = SPEEDS[speedIndex];
        var state = motionPaused ? 'Paused. ' : '';
        return state + 'Optional moving bar for smearing and ghosting. Animation speed is ' + speed.label + ' (' + speed.px + ' CSS pixels per second). This is a speed setting, not a measured refresh rate or frame rate.';
    }

    function setBackgroundInactive(on) {
        ['site-header', 'mt-main', 'site-footer'].forEach(function (id) {
            var el = $(id);
            if (!el) return;
            if ('inert' in el) el.inert = on;
            if (on) el.setAttribute('aria-hidden', 'true');
            else el.removeAttribute('aria-hidden');
        });
    }

    function showHud() {
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function hideHudNow() {
        if (hideTimer) clearTimeout(hideTimer);
        hud.classList.add('is-idle');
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

    function stopMotion() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        motionEl.hidden = true;
    }

    function placeBar() {
        var width = stage.clientWidth || 1;
        var barW = bar.offsetWidth || width * 0.14;
        var span = width + barW;
        var x = (motionPos % span) - barW;
        bar.style.transform = 'translate3d(' + x + 'px, 0, 0)';
    }

    function motionTick(now) {
        if (!rafId) return;
        if (!motionLast) motionLast = now;
        var dt = Math.min(0.05, (now - motionLast) / 1000);
        motionLast = now;
        var width = stage.clientWidth || 1;
        var barW = bar.offsetWidth || width * 0.14;
        var span = width + barW;
        motionPos = (motionPos + SPEEDS[speedIndex].px * dt) % span;
        placeBar();
        rafId = requestAnimationFrame(motionTick);
    }

    function applyMotionColors() {
        surface.style.background = invert ? '#000000' : '#FFFFFF';
        bar.style.background = invert ? '#FFFFFF' : '#000000';
    }

    function syncPlayButton() {
        if (!playBtn) return;
        playBtn.textContent = motionPaused ? 'Play' : 'Pause';
        playBtn.setAttribute('aria-pressed', motionPaused ? 'false' : 'true');
    }

    function startMotion() {
        stopMotion();
        motionEl.hidden = false;
        applyMotionColors();
        motionLast = 0;
        placeBar();
        syncPlayButton();
        if (motionPaused) return;
        rafId = requestAnimationFrame(motionTick);
    }

    function hexByte(v) {
        var s = v.toString(16);
        return s.length === 1 ? '0' + s : s;
    }

    function buildRamp(dir) {
        var row = document.createElement('div');
        row.className = 'mt-ramp' + (dir === 'v' ? ' is-v' : '');
        row.setAttribute('role', 'img');
        row.setAttribute('aria-label', dir === 'v' ? 'Vertical grayscale ramp from code 0 at the top to 255 at the bottom' : 'Horizontal grayscale ramp from code 0 to 255');
        for (var i = 0; i < 256; i++) {
            var cell = document.createElement('i');
            var byte = hexByte(i);
            cell.style.background = '#' + byte + byte + byte;
            row.appendChild(cell);
        }
        return row;
    }

    function buildSteps() {
        var row = document.createElement('div');
        row.className = 'mt-steps';
        for (var s = 0; s <= 16; s++) {
            var value = s === 16 ? 255 : s * 16;
            var byte = hexByte(value);
            var cell = document.createElement('div');
            cell.className = 'mt-step';
            cell.style.background = '#' + byte + byte + byte;
            var label = document.createElement('span');
            label.textContent = String(value);
            label.style.color = value < 140 ? '#ffffff' : '#000000';
            cell.appendChild(label);
            row.appendChild(cell);
        }
        return row;
    }

    function lineBackground(el, size, axis) {
        var canvas = document.createElement('canvas');
        if (axis === 'h') {
            canvas.width = 1;
            canvas.height = size * 2;
        } else {
            canvas.width = size * 2;
            canvas.height = 1;
        }
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#ffffff';
        if (axis === 'h') ctx.fillRect(0, size, canvas.width, size);
        else ctx.fillRect(size, 0, size, canvas.height);
        var dpr = window.devicePixelRatio || 1;
        var period = (size * 2) / dpr;
        el.style.backgroundColor = '#000000';
        el.style.backgroundImage = 'url("' + canvas.toDataURL('image/png') + '")';
        el.style.backgroundRepeat = 'repeat';
        el.style.backgroundSize = axis === 'h' ? 'auto ' + period + 'px' : period + 'px auto';
    }

    function buildLines(size) {
        var wrap = document.createElement('div');
        wrap.className = 'mt-split';
        wrap.setAttribute('role', 'img');
        wrap.setAttribute('aria-label', size + '-pixel black and white line pairs, horizontal and vertical');
        var horizontal = document.createElement('div');
        var vertical = document.createElement('div');
        lineBackground(horizontal, size, 'h');
        lineBackground(vertical, size, 'v');
        wrap.appendChild(horizontal);
        wrap.appendChild(vertical);
        return wrap;
    }

    function drawChirp(canvas, axis) {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var rect = canvas.getBoundingClientRect();
        var w = Math.max(2, Math.round(rect.width * dpr));
        var h = Math.max(2, Math.round(rect.height * dpr));
        if (w > 1600) {
            h = Math.max(2, Math.round(h * 1600 / w));
            w = 1600;
        }
        if (h > 1000) {
            w = Math.max(2, Math.round(w * 1000 / h));
            h = 1000;
        }
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#000000';
        var phase = 0;
        var span = (axis === 'h' ? w : h) - 1;
        var i;
        for (i = 0; i < (axis === 'h' ? w : h); i++) {
            var freq = 0.015 + Math.pow(i / span, 1.7) * 0.48;
            phase += freq;
            if ((phase % 1) < 0.5) {
                if (axis === 'h') ctx.fillRect(i, 0, 1, h);
                else ctx.fillRect(0, i, w, 1);
            }
        }
    }

    function buildWedge() {
        var wrap = document.createElement('div');
        wrap.className = 'mt-chirp-wrap';
        wrap.setAttribute('role', 'img');
        wrap.setAttribute('aria-label', 'Resolution wedges with line frequency increasing toward the far edge');
        var horizontal = document.createElement('canvas');
        var vertical = document.createElement('canvas');
        wrap.appendChild(horizontal);
        wrap.appendChild(vertical);
        requestAnimationFrame(function () {
            if (!horizontal.isConnected) return;
            drawChirp(horizontal, 'h');
            drawChirp(vertical, 'v');
        });
        return wrap;
    }

    function textBlock(bg, fg) {
        var el = document.createElement('div');
        el.className = 'mt-text';
        el.style.background = bg;
        el.style.color = fg;
        var sizes = [12, 16, 21, 32, 48];
        var families = ['mt-sans', 'mt-serif'];
        sizes.forEach(function (size) {
            families.forEach(function (family) {
                var p = document.createElement('p');
                p.className = family;
                p.style.fontSize = size + 'px';
                p.textContent = size + ' px ' + (family === 'mt-serif' ? 'serif' : 'sans') + '. ' + TEXT_SAMPLE;
                el.appendChild(p);
            });
        });
        return el;
    }

    function buildText(pat) {
        if (!pat.split) return textBlock(pat.bg, pat.fg);
        var wrap = document.createElement('div');
        wrap.className = 'mt-text-split';
        wrap.style.background = pat.bg;
        var dark = textBlock(pat.bg, '#000000');
        var light = textBlock(pat.bg, '#FFFFFF');
        wrap.appendChild(dark);
        wrap.appendChild(light);
        return wrap;
    }

    function buildChart() {
        var source = $('mt-chart-source');
        var grid = document.createElement('div');
        grid.className = 'mt-chart-full';
        if (!source) return grid;
        var patches = source.querySelectorAll('.mt-patch');
        for (var i = 0; i < patches.length; i++) {
            var cell = document.createElement('div');
            cell.className = 'mt-patch';
            cell.style.background = patches[i].getAttribute('data-hex');
            var label = document.createElement('span');
            label.textContent = patches[i].getAttribute('data-name');
            cell.appendChild(label);
            grid.appendChild(cell);
        }
        return grid;
    }

    function syncModuleButtons() {
        var buttons = document.querySelectorAll('#mt-hud [data-module]');
        for (var i = 0; i < buttons.length; i++) {
            var on = Number(buttons[i].getAttribute('data-module')) === modIndex;
            buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
    }

    function syncSpeedButtons() {
        var buttons = speedRow.querySelectorAll('[data-speed]');
        for (var i = 0; i < buttons.length; i++) {
            var on = Number(buttons[i].getAttribute('data-speed')) === speedIndex;
            buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        var invertBtn = $('mt-invert');
        if (invertBtn) invertBtn.setAttribute('aria-pressed', invert ? 'true' : 'false');
        syncPlayButton();
    }

    function render() {
        var mod = currentModule();
        var pat = currentPattern();
        stopMotion();
        surface.replaceChildren();
        surface.style.background = '';
        stage.setAttribute('data-module', mod.id);
        stage.setAttribute('data-pattern', pat.id);
        if (pat.hex) stage.setAttribute('data-hex', pat.hex);
        else stage.removeAttribute('data-hex');
        if (pat.kind === 'motion') stage.setAttribute('data-speed', String(SPEEDS[speedIndex].px));
        else stage.removeAttribute('data-speed');

        nameEl.textContent = mod.name + ' — ' + pat.name;
        countEl.textContent = (patIndex + 1) + ' / ' + mod.patterns.length + ' · module ' + (modIndex + 1) + ' / 6';
        noteEl.textContent = pat.kind === 'motion' ? motionNote() : pat.note;
        live.textContent = nameEl.textContent + '. ' + noteEl.textContent;
        fixerLink.hidden = mod.id !== 'pixels';
        speedRow.hidden = mod.id !== 'motion';
        syncModuleButtons();
        syncSpeedButtons();

        if (pat.kind === 'solid') {
            surface.style.background = pat.hex;
        } else if (pat.kind === 'ramp') {
            surface.appendChild(buildRamp(pat.dir));
        } else if (pat.kind === 'steps') {
            surface.appendChild(buildSteps());
        } else if (pat.kind === 'lines') {
            surface.appendChild(buildLines(pat.size));
        } else if (pat.kind === 'wedge') {
            surface.appendChild(buildWedge());
        } else if (pat.kind === 'text') {
            surface.appendChild(buildText(pat));
        } else if (pat.kind === 'chart') {
            surface.appendChild(buildChart());
        } else if (pat.kind === 'motion') {
            startMotion();
        }
    }

    function step(delta) {
        var count = currentModule().patterns.length;
        var next = patIndex + delta;
        if (next >= count) {
            modIndex = (modIndex + 1) % MODULES.length;
            patIndex = 0;
        } else if (next < 0) {
            modIndex = (modIndex - 1 + MODULES.length) % MODULES.length;
            patIndex = MODULES[modIndex].patterns.length - 1;
        } else {
            patIndex = next;
        }
        render();
    }

    function goModule(index) {
        if (index < 0 || index >= MODULES.length) return;
        modIndex = index;
        patIndex = 0;
        if (active) {
            render();
            showHud();
        }
    }

    function enterTest() {
        active = true;
        if (stage.hidden) {
            stage.hidden = false;
            document.body.style.overflow = 'hidden';
            setBackgroundInactive(true);
            requestFs();
        }
        render();
        showHud();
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
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        stopMotion();
        hud.classList.remove('is-idle');
        stage.hidden = true;
        setBackgroundInactive(false);
        document.body.style.overflow = '';
        exitBrowserFs();
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function goChecklist(event) {
        if (event) event.preventDefault();
        exitTest();
        var target = $('checklist');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function onStagePointerUp(event) {
        if (!active) return;
        if (event.target.closest && event.target.closest('#mt-hud')) return;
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
            if (active) step(1);
        }, STEP_DELAY_MS);
    }

    function onKeyDown(event) {
        if (!active) return;
        showHud();
        var inControl = event.target && event.target.closest && event.target.closest('#mt-hud button, #mt-hud a');
        if (event.key === 'Escape') {
            event.preventDefault();
            exitTest();
            return;
        }
        if (event.key === 'ArrowRight') {
            event.preventDefault();
            step(1);
            return;
        }
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            step(-1);
            return;
        }
        if (event.key === ' ' || event.key === 'Spacebar' || event.key === 'Enter') {
            if (inControl) return;
            event.preventDefault();
            step(1);
            return;
        }
        if (event.key >= '1' && event.key <= '6') {
            event.preventDefault();
            goModule(Number(event.key) - 1);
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
        stage = $('mt-stage');
        surface = $('mt-surface');
        motionEl = $('mt-motion');
        bar = $('mt-bar');
        hud = $('mt-hud');
        nameEl = $('mt-name');
        noteEl = $('mt-note');
        countEl = $('mt-count');
        live = $('mt-live');
        fixerLink = $('mt-fixer');
        speedRow = $('mt-speed');
        playBtn = $('mt-play');
        if (!stage || !surface || !hud) return;

        motionPaused = prefersReducedMotion();

        $('mt-start').addEventListener('click', function () {
            lastFocus = $('mt-start');
            enterTest();
        });
        document.addEventListener('click', function (event) {
            var opener = event.target.closest('[data-start]');
            if (opener) {
                lastFocus = opener;
                goModule(Number(opener.getAttribute('data-start')));
                enterTest();
                return;
            }
            var moduleButton = event.target.closest('#mt-hud [data-module]');
            if (moduleButton && active) {
                goModule(Number(moduleButton.getAttribute('data-module')));
                return;
            }
            var speedButton = event.target.closest('#mt-speed [data-speed]');
            if (speedButton) {
                speedIndex = Number(speedButton.getAttribute('data-speed'));
                syncSpeedButtons();
                if (active && currentPattern().kind === 'motion') {
                    noteEl.textContent = motionNote();
                    stage.setAttribute('data-speed', String(SPEEDS[speedIndex].px));
                    live.textContent = nameEl.textContent + '. ' + noteEl.textContent;
                }
                if (active) showHud();
            }
        });
        $('mt-prev').addEventListener('click', function () { step(-1); showHud(); });
        $('mt-next').addEventListener('click', function () { step(1); showHud(); });
        $('mt-exit').addEventListener('click', exitTest);
        $('mt-hide').addEventListener('click', hideHudNow);
        $('mt-checklist').addEventListener('click', goChecklist);
        fixerLink.addEventListener('click', function (event) {
            event.preventDefault();
            var href = fixerLink.getAttribute('href');
            exitTest();
            window.location.href = href;
        });
        $('mt-invert').addEventListener('click', function () {
            invert = !invert;
            syncSpeedButtons();
            if (active && currentPattern().kind === 'motion') applyMotionColors();
            showHud();
        });
        playBtn.addEventListener('click', function () {
            motionPaused = !motionPaused;
            syncPlayButton();
            if (active && currentPattern().kind === 'motion') {
                noteEl.textContent = motionNote();
                live.textContent = nameEl.textContent + '. ' + noteEl.textContent;
                if (motionPaused) {
                    if (rafId) cancelAnimationFrame(rafId);
                    rafId = 0;
                } else {
                    motionLast = 0;
                    rafId = requestAnimationFrame(motionTick);
                }
            }
            showHud();
        });

        stage.addEventListener('pointerup', onStagePointerUp);
        stage.addEventListener('pointermove', function () {
            if (active) showHud();
        });
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('fullscreenchange', onFullscreenChange);
        document.addEventListener('webkitfullscreenchange', onFullscreenChange);
        window.addEventListener('resize', function () {
            if (!active) return;
            var kind = currentPattern().kind;
            if (kind === 'lines' || kind === 'wedge') render();
        });
        document.addEventListener('visibilitychange', function () {
            if (document.hidden && rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            } else if (!document.hidden && active && currentPattern().kind === 'motion' && !motionPaused && !rafId) {
                motionLast = 0;
                rafId = requestAnimationFrame(motionTick);
            }
        });

        initNav();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
