/**
 * Refresh rate test.
 * The frame loop starts only after the Start button. Moving bars start only
 * after that, and only on modules 2 and 3. Reduced motion asks again first.
 * Nothing here flashes the full screen.
 */
(function () {
    'use strict';

    var COMMON_RATES = [24, 30, 48, 50, 60, 75, 90, 100, 120, 144, 165, 170, 180, 200, 240, 280, 300, 360, 480, 500, 540];
    var SPEEDS = [480, 960, 1920];
    var WARMUP_FRAMES = 30;
    var WINDOW_SIZE = 120;
    var READY_SAMPLES = 20;
    var HUD_IDLE_MS = 2000;
    var DOUBLE_TAP_MS = 350;
    var MODULES = {
        1: '1. Live hertz estimate',
        2: '2. Moving-bar ghosting check',
        3: '3. Frame-step comparison',
        4: '4. Pursuit photo guide'
    };
    var PROMPTS = {
        1: 'Move this window to the screen you want to test.',
        2: 'Follow the bar with your eyes. Trails or a dark or bright shadow behind it are ghosting or overshoot. A soft smear is motion blur. This is a visual check only.',
        3: 'If the top bar looks smoother, your screen is really running above the bottom bar\'s rate. This is a visual comparison, not a hertz estimate.',
        4: 'This guide is still. It does not move the bar. Pan a camera with the bar during the moving-bar check if you want a photo.'
    };

    var speedIndex = 1;
    var moduleIndex = 1;
    var pendingModule = 2;
    var active = false;
    var userPaused = false;
    var motionArmed = false;
    var resultsOpen = false;
    var intervals = [];
    var warmup = 0;
    var lastTs = 0;
    var rafId = 0;
    var barX = -40;
    var barXHalf = -40;
    var halfFrame = 0;
    var halfCarry = 0;
    var cssW = 0;
    var cssH = 0;
    var dpr = 1;
    var wakeSentinel = null;
    var wakeHold = false;
    var intentionalRelease = false;
    var hideTimer = null;
    var lastTap = 0;
    var downX = 0;
    var downY = 0;
    var downAt = 0;
    var lastFocus = null;
    var lastLive = '';
    var lastRateText = '';

    var stage;
    var canvas;
    var ctx;
    var hud;
    var moduleEl;
    var rateEl;
    var statsEl;
    var speedEl;
    var promptEl;
    var wakeEl;
    var pauseBtn;
    var results;
    var resultsRate;
    var guidance;
    var confirmEl;
    var confirmOk;
    var confirmStart;
    var live;

    function $(id) {
        return document.getElementById(id);
    }

    function prefersReducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function quantile(sorted, p) {
        if (!sorted.length) return 0;
        if (sorted.length === 1) return sorted[0];
        var pos = (sorted.length - 1) * (p / 100);
        var lo = Math.floor(pos);
        var hi = Math.ceil(pos);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    function summarize(samples) {
        if (!samples.length) return null;
        var sorted = samples.slice().sort(function (a, b) { return a - b; });
        var med = quantile(sorted, 50);
        if (!(med > 0)) return null;
        var hz = 1000 / med;
        var raw = Math.round(hz * 10) / 10;
        var best = null;
        var bestDist = Infinity;
        var i;
        for (i = 0; i < COMMON_RATES.length; i++) {
            var rate = COMMON_RATES[i];
            var dist = Math.abs(hz - rate);
            if (dist / rate <= 0.03 && dist < bestDist) {
                best = rate;
                bestDist = dist;
            }
        }
        var dropped = 0;
        for (i = 0; i < samples.length; i++) {
            if (samples[i] > med * 1.5) dropped++;
        }
        return {
            label: best === null ? String(raw) : String(best),
            jitter: quantile(sorted, 95) - quantile(sorted, 5),
            dropped: dropped,
            median: med,
            ready: samples.length >= READY_SAMPLES
        };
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

    function resetSample() {
        intervals = [];
        warmup = 0;
        lastTs = 0;
        lastRateText = '';
    }

    function pushInterval(dt) {
        intervals.push(dt);
        if (intervals.length > WINDOW_SIZE) intervals.shift();
    }

    function isMotionModule() {
        return moduleIndex === 2 || moduleIndex === 3;
    }

    function motionRunning() {
        return active && isMotionModule() && motionArmed && !userPaused && !resultsOpen && document.visibilityState !== 'hidden';
    }

    function showHud() {
        if (!hud || resultsOpen || (confirmEl && !confirmEl.hidden)) return;
        hud.classList.remove('is-idle');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            if (active && !resultsOpen && confirmEl && confirmEl.hidden) hud.classList.add('is-idle');
        }, HUD_IDLE_MS);
    }

    function rateSentence(summary) {
        if (document.visibilityState === 'hidden') return 'Paused in the background';
        if (userPaused) return 'Paused';
        if (!summary || !summary.ready) return 'Settling…';
        return 'Your browser is drawing at ≈ ' + summary.label + ' Hz';
    }

    function statsSentence(summary) {
        if (!summary || !summary.ready || document.visibilityState === 'hidden') {
            return 'Frame-time jitter n/a · Dropped frames n/a';
        }
        return 'Frame-time jitter ' + summary.jitter.toFixed(1) + ' ms · Dropped frames ' + summary.dropped + ' · Median interval ' + summary.median.toFixed(1) + ' ms';
    }

    function syncChrome() {
        var summary = summarize(intervals);
        var rate = rateSentence(summary);
        var stats = statsSentence(summary);
        var speed = SPEEDS[speedIndex];
        if (moduleEl) moduleEl.textContent = MODULES[moduleIndex];
        if (rateEl) rateEl.textContent = rate;
        if (statsEl) statsEl.textContent = stats;
        if (speedEl) speedEl.textContent = 'Speed ' + speed + ' px/s';
        if (promptEl) {
            var extra = '';
            if (prefersReducedMotion() && !motionArmed) {
                extra = ' Reduced motion is on. Moving bars stay off until you confirm.';
            }
            promptEl.textContent = PROMPTS[moduleIndex] + extra;
        }
        if (pauseBtn) pauseBtn.textContent = userPaused ? 'Resume' : 'Pause';
        var speedButtons = hud ? hud.querySelectorAll('[data-speed]') : [];
        var s;
        for (s = 0; s < speedButtons.length; s++) {
            var on = Number(speedButtons[s].getAttribute('data-speed')) === speed;
            speedButtons[s].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        var modButtons = hud ? hud.querySelectorAll('[data-mod]') : [];
        for (s = 0; s < modButtons.length; s++) {
            var current = Number(modButtons[s].getAttribute('data-mod')) === moduleIndex;
            modButtons[s].setAttribute('aria-pressed', current ? 'true' : 'false');
        }
        if (stage) {
            stage.dataset.module = String(moduleIndex);
            stage.dataset.motion = motionRunning() ? 'on' : 'off';
            stage.dataset.paused = userPaused ? 'yes' : 'no';
            stage.dataset.barX = String(Math.round(barX * 10) / 10);
            stage.dataset.barXHalf = String(Math.round(barXHalf * 10) / 10);
        }
        if (rate !== lastRateText) {
            lastRateText = rate;
            say(rate + '. ' + stats + '. ' + PROMPTS[moduleIndex]);
        }
    }

    function say(text) {
        if (!live || text === lastLive) return;
        lastLive = text;
        live.textContent = text;
    }

    function resizeCanvas() {
        if (!stage || !canvas) return;
        var rect = stage.getBoundingClientRect();
        cssW = Math.max(1, rect.width);
        cssH = Math.max(1, rect.height);
        dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(cssW * dpr));
        canvas.height = Math.max(1, Math.round(cssH * dpr));
    }

    function roundRect(context, x, y, w, h, r) {
        var radius = Math.min(r, w / 2, h / 2);
        context.beginPath();
        context.moveTo(x + radius, y);
        context.arcTo(x + w, y, x + w, y + h, radius);
        context.arcTo(x + w, y + h, x, y + h, radius);
        context.arcTo(x, y + h, x, y, radius);
        context.arcTo(x, y, x + w, y, radius);
        context.closePath();
    }

    function wrapX(x) {
        var span = cssW + 80;
        if (!(span > 0)) return x;
        var m = (x + 40) % span;
        if (m < 0) m += span;
        return m - 40;
    }

    function readoutValue(summary) {
        if (userPaused) return 'Paused';
        if (!summary || !summary.ready) return 'Settling…';
        return '≈ ' + summary.label + ' Hz';
    }

    function fillWrap(context, text, x, y, maxWidth, lineHeight) {
        var words = text.split(' ');
        var line = '';
        var yy = y;
        var i;
        for (i = 0; i < words.length; i++) {
            var test = line ? line + ' ' + words[i] : words[i];
            if (context.measureText(test).width > maxWidth && line) {
                context.fillText(line, x, yy);
                line = words[i];
                yy += lineHeight;
            } else {
                line = test;
            }
        }
        if (line) context.fillText(line, x, yy);
        return yy + lineHeight;
    }

    function drawMark(context, x, laneTop, laneH, lightMark) {
        var w = 26;
        var h = Math.max(36, laneH * 0.42);
        var y = laneTop + (laneH - h) / 2;
        context.fillStyle = lightMark ? '#f4f1ea' : '#1a1a1a';
        roundRect(context, x, y, w, h, 5);
        context.fill();
        context.beginPath();
        context.moveTo(x + w - 2, y + h * 0.3);
        context.lineTo(x + w + 12, y + h * 0.5);
        context.lineTo(x + w - 2, y + h * 0.7);
        context.closePath();
        context.fill();
    }

    function drawLanes(context, count) {
        var lanes = count === 3
            ? [{ color: '#161616', light: true }, { color: '#8d8d8d', light: false }, { color: '#e7e2da', light: false }]
            : [{ color: '#1c1c1c', light: true }, { color: '#d9d4cc', light: false }];
        var laneH = cssH / lanes.length;
        var i;
        for (i = 0; i < lanes.length; i++) {
            context.fillStyle = lanes[i].color;
            context.fillRect(0, i * laneH, cssW, laneH + 1);
        }
        return { lanes: lanes, laneH: laneH };
    }

    function fillPausedMessage(context) {
        context.fillStyle = '#f7f4ef';
        context.font = '600 28px Inter, sans-serif';
        context.fillText('Paused in the background', 32, Math.max(64, cssH * 0.2));
    }

    function draw() {
        if (!ctx || !cssW || !cssH) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);
        var summary = summarize(intervals);
        var hidden = document.visibilityState === 'hidden';

        if (moduleIndex === 1 || hidden) {
            ctx.fillStyle = '#3c3c3c';
            ctx.fillRect(0, 0, cssW, cssH);
            ctx.fillStyle = '#f7f4ef';
            ctx.textBaseline = 'top';
            if (hidden) {
                fillPausedMessage(ctx);
            } else {
                var top = Math.max(48, cssH * 0.22);
                ctx.font = '600 20px Inter, sans-serif';
                ctx.fillText('Your browser is drawing at', 32, top);
                ctx.font = '700 56px Inter, sans-serif';
                ctx.fillText(readoutValue(summary), 32, top + 36);
                ctx.font = '400 18px Inter, sans-serif';
                var next = fillWrap(ctx, statsSentence(summary), 32, top + 112, cssW - 64, 26);
                next = fillWrap(ctx, 'Move this window to the screen you want to test.', 32, next, cssW - 64, 26);
                if (prefersReducedMotion() && !motionArmed) {
                    fillWrap(ctx, 'Reduced motion is on. Moving bars stay off until you confirm.', 32, next, cssW - 64, 26);
                }
            }
        } else if (moduleIndex === 2 && motionArmed) {
            var three = drawLanes(ctx, 3);
            var x = wrapX(barX);
            var n;
            for (n = 0; n < three.lanes.length; n++) {
                drawMark(ctx, x, n * three.laneH, three.laneH, three.lanes[n].light);
            }
        } else if (moduleIndex === 3 && motionArmed) {
            var two = drawLanes(ctx, 2);
            drawMark(ctx, wrapX(barX), 0, two.laneH, true);
            drawMark(ctx, wrapX(barXHalf), two.laneH, two.laneH, false);
            ctx.fillStyle = '#f7f4ef';
            ctx.font = '600 16px Inter, sans-serif';
            ctx.textBaseline = 'top';
            ctx.fillText('Every frame', 16, 12);
            ctx.fillStyle = '#1a1a1a';
            ctx.fillText('Every 2nd frame', 16, two.laneH + 12);
        } else if (moduleIndex === 4) {
            ctx.fillStyle = '#2b2d42';
            ctx.fillRect(0, 0, cssW, cssH);
            ctx.fillStyle = '#f7f4ef';
            ctx.textBaseline = 'top';
            ctx.font = '700 32px Inter, sans-serif';
            var guideY = fillWrap(ctx, 'Pursuit photo guide', 32, 48, cssW - 64, 40);
            ctx.font = '400 20px Inter, sans-serif';
            var lines = [
                'This screen does not move.',
                'Run the moving bar, then pan a camera so the bar stays put in the frame.',
                'The background should streak.',
                'A trail that stays on the bar is on the display.',
                'A trail you do not see when your eyes follow the bar can be the camera.',
                'This is a visual check only. It does not certify a logo or time a response.'
            ];
            var line;
            for (line = 0; line < lines.length; line++) {
                guideY = fillWrap(ctx, lines[line], 32, guideY, cssW - 64, 28);
            }
        } else {
            ctx.fillStyle = '#3c3c3c';
            ctx.fillRect(0, 0, cssW, cssH);
            ctx.fillStyle = '#f7f4ef';
            ctx.font = '600 24px Inter, sans-serif';
            ctx.textBaseline = 'top';
            ctx.fillText('Moving bars are off.', 32, cssH * 0.4);
        }

        if (userPaused && !hidden && moduleIndex !== 4) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            ctx.fillRect(0, 0, cssW, 64);
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 22px Inter, sans-serif';
            ctx.textBaseline = 'top';
            ctx.fillText('Paused', 32, 18);
        }
        syncChrome();
    }

    function advance(dt) {
        var dx = SPEEDS[speedIndex] * (dt / 1000);
        barX += dx;
        if (moduleIndex === 3) {
            halfFrame += 1;
            halfCarry += dx;
            if (halfFrame % 2 === 0) {
                barXHalf += halfCarry;
                halfCarry = 0;
            }
        }
    }

    function stopLoop() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        lastTs = 0;
    }

    function startLoop() {
        if (rafId || !active || userPaused || document.visibilityState === 'hidden') return;
        lastTs = 0;
        rafId = requestAnimationFrame(onFrame);
    }

    function onFrame(ts) {
        rafId = 0;
        if (!active || userPaused || document.visibilityState === 'hidden') return;
        var dt = 0;
        if (lastTs > 0) dt = ts - lastTs;
        lastTs = ts;
        if (dt > 0 && isFinite(dt)) {
            if (warmup < WARMUP_FRAMES) warmup += 1;
            else pushInterval(dt);
            if (motionRunning()) advance(dt);
        }
        var nextDpr = window.devicePixelRatio || 1;
        if (nextDpr !== dpr) {
            resizeCanvas();
            resetSample();
        }
        draw();
        rafId = requestAnimationFrame(onFrame);
    }

    function paintHidden() {
        if (!ctx) return;
        resizeCanvas();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#3c3c3c';
        ctx.fillRect(0, 0, cssW, cssH);
        fillPausedMessage(ctx);
        syncChrome();
    }

    function setBackgroundInactive(on) {
        ['site-header', 'rrt-main', 'site-footer'].forEach(function (id) {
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

    function closeResults() {
        if (!results) return;
        results.hidden = true;
        resultsOpen = false;
        if (guidance) guidance.hidden = true;
        if (hud) hud.classList.remove('is-suppressed');
        showHud();
        draw();
    }

    function openResults() {
        if (!results) return;
        closeMotionConfirm();
        results.hidden = false;
        resultsOpen = true;
        if (hud) hud.classList.add('is-idle', 'is-suppressed');
        if (guidance) {
            guidance.hidden = true;
            guidance.textContent = '';
        }
        var summary = summarize(intervals);
        if (resultsRate) resultsRate.textContent = rateSentence(summary);
        var first = results.querySelector('[data-result]');
        if (first) first.focus();
        say('Results. Does the estimate match your monitor spec?');
    }

    function chooseResult(key) {
        if (!guidance) return;
        guidance.hidden = false;
        if (key === 'low') {
            guidance.textContent = 'If the estimate is lower than the rate in your display settings, use the Why does it say 60 Hz table. Check the system setting, the cable and port, and power saving, then estimate again with this tab in front.';
        } else {
            guidance.textContent = 'If it matches the rate in your display settings, the browser is drawing near that setting. This is still an estimate, not a certification of the panel.';
        }
        say(guidance.textContent);
    }

    function closeMotionConfirm() {
        if (!confirmEl) return;
        confirmEl.hidden = true;
        if (confirmOk) confirmOk.checked = false;
        if (confirmStart) confirmStart.disabled = true;
        if (hud) hud.classList.remove('is-suppressed');
    }

    function openMotionConfirm() {
        if (!confirmEl) return;
        closeResults();
        confirmEl.hidden = false;
        if (hud) hud.classList.add('is-idle', 'is-suppressed');
        if (confirmOk) confirmOk.focus();
        say('Reduced motion is on. Confirm before the moving bars start, or keep them off.');
    }

    function setModule(n) {
        if (resultsOpen) closeResults();
        if ((n === 2 || n === 3) && prefersReducedMotion() && !motionArmed) {
            pendingModule = n;
            openMotionConfirm();
            showHud();
            return;
        }
        if (n === 2 || n === 3) {
            motionArmed = true;
            barX = -40;
            barXHalf = -40;
            halfFrame = 0;
            halfCarry = 0;
        }
        moduleIndex = n;
        showHud();
        draw();
    }

    function changeSpeed(step) {
        var next = speedIndex + step;
        if (next < 0) next = 0;
        if (next > SPEEDS.length - 1) next = SPEEDS.length - 1;
        speedIndex = next;
        showHud();
        syncChrome();
    }

    function togglePause() {
        userPaused = !userPaused;
        if (userPaused) {
            stopLoop();
            draw();
        } else if (document.visibilityState !== 'hidden') {
            startLoop();
        }
        showHud();
    }

    function toggleResults() {
        if (resultsOpen) closeResults();
        else openResults();
    }

    function startTest() {
        if (active || !stage) return;
        lastFocus = document.activeElement;
        active = true;
        userPaused = false;
        motionArmed = false;
        resultsOpen = false;
        moduleIndex = 1;
        speedIndex = 1;
        barX = -40;
        barXHalf = -40;
        halfFrame = 0;
        halfCarry = 0;
        resetSample();
        closeMotionConfirm();
        closeResults();
        stage.hidden = false;
        document.body.classList.add('rrt-testing');
        setBackgroundInactive(true);
        resizeCanvas();
        wakeHold = true;
        requestFs();
        requestWake();
        if (stage.focus) stage.focus();
        startLoop();
        draw();
        showHud();
    }

    function exitTest() {
        if (!active) return;
        active = false;
        userPaused = false;
        motionArmed = false;
        wakeHold = false;
        stopLoop();
        releaseWake();
        closeMotionConfirm();
        closeResults();
        exitBrowserFs();
        stage.hidden = true;
        document.body.classList.remove('rrt-testing');
        setBackgroundInactive(false);
        if (lastFocus && lastFocus.focus) lastFocus.focus();
        else {
            var start = $('rrt-start');
            if (start) start.focus();
        }
    }

    function confirmMotion() {
        if (!confirmOk || !confirmOk.checked) return;
        motionArmed = true;
        moduleIndex = pendingModule;
        barX = -40;
        barXHalf = -40;
        halfFrame = 0;
        halfCarry = 0;
        closeMotionConfirm();
        showHud();
        if (!userPaused && document.visibilityState !== 'hidden') startLoop();
        draw();
    }

    function onKey(event) {
        if (!active) return;
        var key = event.key;
        if (key === 'Escape') {
            event.preventDefault();
            exitTest();
            return;
        }
        if (confirmEl && !confirmEl.hidden) {
            if (key === ' ' || key === 'Spacebar') {
                var tag = event.target && event.target.tagName;
                if (tag !== 'INPUT' && tag !== 'BUTTON' && tag !== 'A' && tag !== 'LABEL') event.preventDefault();
            }
            return;
        }
        if (key === ' ' || key === 'Spacebar') {
            event.preventDefault();
            if (resultsOpen) return;
            togglePause();
            return;
        }
        if (key === '1' || key === '2' || key === '3' || key === '4') {
            event.preventDefault();
            setModule(Number(key));
            return;
        }
        if (key === 'ArrowRight' || key === 'ArrowUp') {
            event.preventDefault();
            changeSpeed(1);
            return;
        }
        if (key === 'ArrowLeft' || key === 'ArrowDown') {
            event.preventDefault();
            changeSpeed(-1);
            return;
        }
        if (key === 'r' || key === 'R') {
            event.preventDefault();
            toggleResults();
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
        if (event.target && event.target.closest && event.target.closest('#rrt-hud, #rrt-results, #rrt-motion-confirm, button, a, label, input')) {
            showHud();
            return;
        }
        var now = Date.now();
        var dx = event.clientX - downX;
        var dy = event.clientY - downY;
        var isTap = Math.abs(dx) < 24 && Math.abs(dy) < 24 && (now - downAt) < 500;
        if (isTap && (now - lastTap) < DOUBLE_TAP_MS) {
            lastTap = 0;
            exitTest();
            return;
        }
        lastTap = isTap ? now : 0;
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
        stage = $('rrt-stage');
        canvas = $('rrt-canvas');
        hud = $('rrt-hud');
        moduleEl = $('rrt-module');
        rateEl = $('rrt-rate');
        statsEl = $('rrt-stats');
        speedEl = $('rrt-speed');
        promptEl = $('rrt-prompt');
        wakeEl = $('rrt-wake');
        pauseBtn = $('rrt-pause');
        results = $('rrt-results');
        resultsRate = $('rrt-results-rate');
        guidance = $('rrt-guidance');
        confirmEl = $('rrt-motion-confirm');
        confirmOk = $('rrt-motion-ok');
        confirmStart = $('rrt-motion-start');
        live = $('rrt-live');
        if (!stage || !canvas) return;
        ctx = canvas.getContext('2d');

        $('rrt-start').addEventListener('click', startTest);
        $('rrt-exit').addEventListener('click', exitTest);
        pauseBtn.addEventListener('click', togglePause);
        $('rrt-results-btn').addEventListener('click', toggleResults);
        $('rrt-results-close').addEventListener('click', closeResults);
        $('rrt-back').addEventListener('click', exitTest);
        $('rrt-results-guide').addEventListener('click', exitTest);
        $('rrt-motion-start').addEventListener('click', confirmMotion);
        $('rrt-motion-cancel').addEventListener('click', function () {
            closeMotionConfirm();
            moduleIndex = 1;
            showHud();
            draw();
        });
        confirmOk.addEventListener('change', function () {
            confirmStart.disabled = !confirmOk.checked;
        });

        var modButtons = hud.querySelectorAll('[data-mod]');
        var m;
        for (m = 0; m < modButtons.length; m++) {
            modButtons[m].addEventListener('click', function (event) {
                setModule(Number(event.currentTarget.getAttribute('data-mod')));
            });
        }
        var speedButtons = hud.querySelectorAll('[data-speed]');
        for (m = 0; m < speedButtons.length; m++) {
            speedButtons[m].addEventListener('click', function (event) {
                var value = Number(event.currentTarget.getAttribute('data-speed'));
                var index = SPEEDS.indexOf(value);
                if (index >= 0) speedIndex = index;
                showHud();
                syncChrome();
            });
        }
        var choices = results.querySelectorAll('[data-result]');
        for (m = 0; m < choices.length; m++) {
            choices[m].addEventListener('click', function (event) {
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
            if (document.visibilityState === 'hidden') {
                stopLoop();
                releaseWake();
                resetSample();
                paintHidden();
            } else if (wakeHold) {
                requestWake();
                if (!userPaused) startLoop();
            }
        });
        window.addEventListener('pagehide', function () {
            wakeHold = false;
            releaseWake();
        });
        window.addEventListener('resize', function () {
            if (!active) return;
            var prevW = cssW;
            var prevH = cssH;
            resizeCanvas();
            if (cssW !== prevW || cssH !== prevH) resetSample();
            draw();
        });
        document.addEventListener('fullscreenchange', function () {
            if (!active) return;
            resizeCanvas();
            resetSample();
            draw();
        });

        if (window.matchMedia) {
            var media = window.matchMedia('(prefers-reduced-motion: reduce)');
            var onMotionPref = function () {
                if (!active) return;
                if (prefersReducedMotion()) {
                    motionArmed = false;
                    if (isMotionModule()) {
                        pendingModule = moduleIndex;
                        moduleIndex = 1;
                        openMotionConfirm();
                    }
                    draw();
                }
            };
            if (media.addEventListener) media.addEventListener('change', onMotionPref);
            else if (media.addListener) media.addListener(onMotionPref);
        }

        initNav();
        setWake(wakeSupported() ? 'Wake Lock off' : 'Wake Lock unavailable');
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
