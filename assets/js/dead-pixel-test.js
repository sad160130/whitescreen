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
        if (diagnosticOpen()) return;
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
        if (diagnosticOpen()) return;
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

    function diagnosticOpen() {
        var overlay = document.getElementById('dpt-diag');
        return overlay && !overlay.hidden;
    }

    function onKeyDown(event) {
        if (diagnosticOpen()) return;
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

/**
 * Guided 60-second display defect diagnostic.
 * Separate overlay from the existing fullscreen test. Does not start the fixer.
 */
(function () {
    'use strict';

    var STEPS = [
        { id: 1, name: 'Primary RGB subpixel sweep' },
        { id: 2, name: 'Dead and hot pixel sweep' },
        { id: 3, name: 'Greyscale uniformity and OLED banding sweep' },
        { id: 4, name: 'IPS backlight bleed and glow check' },
        { id: 5, name: 'Results and Warranty Claim Checklist summary' }
    ];

    var PATTERNS = [
        { step: 1, name: 'Red', hex: '#FF0000', ms: 4000, lightBg: false },
        { step: 1, name: 'Green', hex: '#00FF00', ms: 4000, lightBg: true },
        { step: 1, name: 'Blue', hex: '#0000FF', ms: 4000, lightBg: false },
        { step: 2, name: 'White', hex: '#FFFFFF', ms: 6000, lightBg: true },
        { step: 2, name: 'Black', hex: '#000000', ms: 6000, lightBg: false },
        { step: 3, name: '5% gray', hex: '#0D0D0D', ms: 3000, lightBg: false },
        { step: 3, name: '10% gray', hex: '#1A1A1A', ms: 3000, lightBg: false },
        { step: 3, name: '25% gray', hex: '#404040', ms: 3000, lightBg: false },
        { step: 3, name: '50% gray', hex: '#808080', ms: 3000, lightBg: true },
        { step: 4, name: 'Black', hex: '#000000', ms: 12000, lightBg: false }
    ];

    var COMPARE_LINE = 'Compare this count with the maker statement below. The warranty for your exact model and country is the one that counts.';
    var MSI_NOTE = 'MSI\'s official monitor warranty page could not be read on Dec 28, 2026. No MSI bright-dot or dark-dot number is published here as verified today. Check https://www.msi.com/page/warranty/monitor for the model and region.';

    var POLICIES = {
        Apple: {
            tiers: false,
            numeric: false,
            bright: 'Apple\'s support page describes dark and bright pixel anomalies and says to take the product in for closer examination. It does not publish a fixed numeric bright-dot or dark-dot threshold.',
            dark: 'Apple\'s support page describes dark and bright pixel anomalies and says to take the product in for closer examination. It does not publish a fixed numeric bright-dot or dark-dot threshold.',
            notes: 'If you are concerned about pixel anomalies on your display, take your Apple product in for closer examination at an Apple Store, Apple Authorized Service Provider, or an Independent Repair Provider. There may be a charge for the evaluation.',
            source: 'https://support.apple.com/en-us/102187'
        },
        Dell: {
            tiers: true,
            numeric: true,
            bright: 'Premium Panel Exchange: Bright pixels: Zero allowed. Bright subpixels: Zero allowed. Standard monitors without Premium Panel Exchange use the model rows in the notes.',
            dark: 'Premium Panel Exchange: Dark subpixels: Up to 5 allowed (varies by model). Match the model row in the notes.',
            notes: 'Dell publishes tier rows. Match the model. Premium Panel Exchange monitors: Alienware except AW5520QF, AW3926QW, AW2726DL and AW2526HL: bright 0, dark up to 5, total up to 5. Alienware AW5520QF and AW3926QW: bright 0, dark up to 12, total up to 12. C-series/P-series Conferencing Monitors (24 to 34 inches), Dell S (S series, 2020+), Dell Pro P (P series), Gaming (G series), UltraSharp (U series), UltraSharp PremierColor (UP series): bright 0, dark up to 5, total up to 5. Standard monitors without Premium Panel Exchange: Alienware AW2526HL and AW2726DL: bright up to 2, dark up to 5, total up to 5. C-series/Large format (43 inches and larger): bright up to 5, dark up to 12 to 15, total up to 12 to 15. D series: bright up to 5, dark up to 8, total up to 8. Dell SE, IN, S2716DG, S2417DG, and Dell Pro E-Series: bright up to 5, dark up to 5, total up to 5. Laptops HD+ (1600 x 900) or higher: bright 0, dark up to 5, total up to 5. HD (1366 x 768) or lower: bright up to 2, dark up to 5, total up to 5. All-in-one Premium Panel: bright 0, dark up to 5. Standard Display: bright up to 5, dark up to 5. Without Premium Panel Exchange, coverage applies only if you have more than 5 total stuck pixels/subpixels.',
            source: 'https://www.dell.com/support/kbdoc/en-us/000126004/dell-display-pixel-guidelines'
        },
        LG: {
            tiers: true,
            numeric: true,
            bright: 'LG LCD Monitor Pixel Policy Table 1 lists allowed bright sub-pixels by resolution. The PDF table has no 4K row.',
            dark: 'LG LCD Monitor Pixel Policy Table 1 lists allowed dark sub-pixels by resolution. The PDF table has no 4K row.',
            notes: 'The PDF says it applies to all LG Electronics LCD monitors. PDF metadata creation date is May 23, 2012. A newer model or country policy can differ. Table 1: SXGA 1280x1024: 4 bright, 4 dark. Wide XGA+ 1440x900: 4 and 4. Wide XGA 1366x768: 3 and 3. Wide HD+ 1600x900: 3 and 3. UXGA 1600x1200: 6 and 6. Wide Full HD 1920x1080: 6 and 6. Wide SXGA+ 1680x1050: 5 and 5. SXGA 1920x1080: 5 and 5. Wide Full HD (16:10) 1920x1200: 7 and 7. Wide QXGA+ 2560x1600: 12 and 12. The two 1920x1080 rows differ: Wide Full HD says 6, and the row labeled SXGA at 1920x1080 says 5. US troubleshooting article, kept separate from Table 1: After displaying the screen in black background, if there are bright spots then ask for help at the seller. If there are 6 or more dark spots including all red/green/blue colors, then ask for help at the seller. The same article says the guide was created for all models, so content may differ from the product.',
            source: 'https://www.lg.com/content/dam/channel/wcms/ca_en/products/documents/LG%20LCD%20Monitor%20Pixel%20Policy.pdf'
        },
        Samsung: {
            tiers: true,
            numeric: false,
            bright: 'Germany class II: 2 constantly lit pixels per 1 million pixels. Singapore: Zero Bright-Dot Warranty, 1-to-1 exchange for the monitor. No US numeric threshold found.',
            dark: 'Germany class II: 2 constantly black pixels per 1 million pixels. Singapore monitor section checked on Dec 28, 2026 does not publish a dark-dot count.',
            notes: 'Germany page last update 23.04.2025. The detailed resolution table does not print a class name beside the rows. 1920 x 1080: 4 constantly lit pixels, 4 constantly black pixels, and 20 defective sub-pixels. 3840 x 2160: 16, 16, 80. 2560 x 1440: 8, 8, 40. 1366 x 768: 2, 2, 10. Cluster: two or more faults inside an area of 5 x 5 pixels. A cluster pixel fault creates a warranty claim. Singapore monitor warranty period listed: 36 months. The page checked on Dec 28, 2026 does not state a 7-day Zero Bright-Dot window.',
            source: 'https://www.samsung.com/de/support/displays/pixelfehler-monitore/'
        },
        ASUS: {
            tiers: false,
            numeric: false,
            bright: 'Zero Bright Dot on select LCD displays. No numeric bright-dot count is stated in the article text.',
            dark: 'Dark dots are not included in the ZBD program. No numeric dark-dot threshold is stated.',
            notes: 'ASUS backs select LCD displays with a Zero Bright Dot guarantee. If your select LCD display performance falls outside of the Pixel Acceptance Detail (see below), ASUS may repair or replace the unit. The article text checked on Dec 28, 2026 does not include a numeric Pixel Acceptance Detail table. Covered models: refer to the product warranty card or contact ASUS. Last Update on the page: 2017/05/17.',
            source: 'https://www.asus.com/us/support/article/696/'
        },
        MSI: {
            tiers: false,
            numeric: false,
            msi: true,
            bright: MSI_NOTE,
            dark: MSI_NOTE,
            notes: MSI_NOTE + ' Official MSI news dated February 06, 2024 says MSI guarantees a 3-year warranty on listed OLED panels and that this warranty includes protection against burn-in. That burn-in statement is not a dead-pixel threshold.',
            source: 'https://www.msi.com/page/warranty/monitor'
        },
        BenQ: {
            tiers: true,
            numeric: true,
            bright: 'ZBD models: Even if only one bright pixel is found, a free monitor exchange is guaranteed during the Limited Warranty period. Models exclusive of ZBD: see the resolution rows in the notes.',
            dark: 'ZBD applicable models are PV/SW/PD, not including PD2500Q, PD2710QC, PD3200U and SW271. Models exclusive of ZBD: smaller than 1920x1080 dark sub-pixel 3; Full HD, Quad HD and Ultra HD dark sub-pixel 5.',
            notes: 'ZBD applicable models: PV/SW/PD models, not including PD2500Q, PD2710QC, PD3200U and SW271. ZBD warranty period stated in that criteria block: 30 days from date of purchase. Usage conditions: ambient illuminance more than 200 lux, viewing distance more than 35 cm. Models exclusive of ZBD: Smaller than 1920x1080: bright 3, dark 3, total 5. Full HD 1920x1080: bright 2, dark 5, total 5. Quad HD 2560x1440: bright 2, dark 5, total 5. Ultra HD 3840x2160: bright 2, dark 5, total 5. Specification is subject to change without notice and may vary from different regions.',
            source: 'https://www.benq.com/en-us/support/registration-warranty/warranty-information/monitor.html'
        },
        Acer: {
            tiers: true,
            numeric: true,
            bright: 'General policy: Bright Sub-Pixel < 2. Premium Model Policy for BM Series and ConceptD CP3, CP5, CP7 and CM3: Bright Sub-Pixel 0.',
            dark: 'General policy: Dark Sub-Pixel < 5. Premium Model Policy: Dark Sub-Pixel < 5.',
            notes: 'Keep the printed inequalities. General policy for SXGA, HD, HD+, FHD, WUXGA, WFHD, QHD, WQHD, WQHD+ and UHD: Bright Sub-Pixel < 2, Dark Sub-Pixel < 5, Total Sub-Pixel < 5. Premium Model Policy for BM Series and ConceptD CP3, CP5, CP7 and CM3: Bright Sub-Pixel 0, Dark Sub-Pixel < 5, Total Sub-Pixel < 5. A sub-pixel less than or equal to 0.5 of a sub-pixel is excluded. Warranty duration and specification may vary by region.',
            source: 'https://community.acer.com/en/kb/articles/581-defective-or-stuck-pixels'
        }
    };

    var overlay;
    var fill;
    var hud;
    var chooser;
    var results;
    var markersLayer;
    var patternIndex = 0;
    var remaining = 0;
    var paused = false;
    var pausedBeforeChooser = false;
    var running = false;
    var tickTimer = null;
    var lastTick = 0;
    var markers = [];
    var pending = null;
    var markersHidden = false;
    var lastFocus = null;
    var testDate = '';

    function $(id) {
        return document.getElementById(id);
    }

    function currentPattern() {
        return PATTERNS[patternIndex] || null;
    }

    function currentStepId() {
        if (!results.hidden) return 5;
        var p = currentPattern();
        return p ? p.step : 1;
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

    function firstPatternOfStep(stepId) {
        for (var i = 0; i < PATTERNS.length; i++) {
            if (PATTERNS[i].step === stepId) return i;
        }
        return 0;
    }

    function stopTick() {
        if (tickTimer) {
            clearInterval(tickTimer);
            tickTimer = null;
        }
    }

    function startTick() {
        stopTick();
        lastTick = Date.now();
        tickTimer = setInterval(onTick, 200);
    }

    function onTick() {
        if (!running || paused || pending || !results.hidden) return;
        var now = Date.now();
        remaining -= (now - lastTick);
        lastTick = now;
        if (remaining <= 0) advancePattern(1);
        else renderHud();
    }

    function paintPattern() {
        var p = currentPattern();
        if (!p) return;
        overlay.style.backgroundColor = p.hex;
        fill.style.backgroundColor = p.hex;
        overlay.setAttribute('data-hex', p.hex);
        overlay.setAttribute('data-pattern', p.name);
        overlay.classList.toggle('is-light-bg', p.lightBg);
        remaining = p.ms;
        paused = false;
        renderHud();
        renderCorners();
    }

    function renderHud() {
        var stepId = currentStepId();
        var step = STEPS[stepId - 1];
        var p = currentPattern();
        $('dpt-diag-step').textContent = 'Step ' + stepId + ' of 5: ' + step.name;
        if (stepId === 5) {
            $('dpt-diag-pattern').textContent = 'Results';
            $('dpt-diag-hex').textContent = '';
            $('dpt-diag-time').textContent = 'Results do not auto-advance.';
            $('dpt-diag-prompt').hidden = true;
        } else {
            $('dpt-diag-pattern').textContent = p.name;
            $('dpt-diag-hex').textContent = p.hex;
            $('dpt-diag-time').textContent = Math.max(0, Math.ceil(remaining / 1000)) + 's left on this pattern';
            $('dpt-diag-prompt').hidden = false;
        }
        $('dpt-diag-pause').textContent = paused ? 'Resume' : 'Pause';
        var jumps = overlay.querySelectorAll('[data-diag-step]');
        for (var i = 0; i < jumps.length; i++) {
            var n = Number(jumps[i].getAttribute('data-diag-step'));
            jumps[i].setAttribute('aria-pressed', n === stepId ? 'true' : 'false');
        }
        $('dpt-diag-corners-toggle').hidden = stepId !== 4;
    }

    function renderCorners() {
        var show = currentStepId() === 4 && $('dpt-diag-corners-toggle').getAttribute('aria-pressed') === 'true';
        var guides = overlay.querySelectorAll('.dpt-corner-guide');
        for (var i = 0; i < guides.length; i++) guides[i].hidden = !show;
    }

    function renderMarkers() {
        markersLayer.innerHTML = '';
        overlay.classList.toggle('markers-hidden', markersHidden);
        markers.forEach(function (m, idx) {
            var ring = document.createElement('div');
            ring.className = 'dpt-marker';
            ring.style.left = m.x + 'px';
            ring.style.top = m.y + 'px';
            ring.textContent = String(idx + 1);
            ring.setAttribute('data-marker', String(idx + 1));
            markersLayer.appendChild(ring);
        });
        $('dpt-diag-hide').hidden = markersHidden;
        $('dpt-diag-show').hidden = !markersHidden;
    }

    function showChooser(x, y) {
        pending = { x: x, y: y };
        pausedBeforeChooser = paused;
        paused = true;
        chooser.hidden = false;
        var left = Math.min(Math.max(8, x + 16), Math.max(8, overlay.clientWidth - 240));
        var top = Math.min(Math.max(8, y + 16), Math.max(8, overlay.clientHeight - 180));
        chooser.style.left = left + 'px';
        chooser.style.top = top + 'px';
        chooser.querySelector('button').focus();
        renderHud();
    }

    function hideChooser() {
        pending = null;
        chooser.hidden = true;
    }

    function classifyPending(tag) {
        if (!pending) return;
        var p = currentPattern();
        markers.push({
            n: markers.length + 1,
            x: pending.x,
            y: pending.y,
            tag: tag,
            pattern: p ? p.name : '',
            hex: p ? p.hex : overlay.getAttribute('data-hex')
        });
        hideChooser();
        paused = pausedBeforeChooser;
        lastTick = Date.now();
        renderMarkers();
        renderHud();
    }

    function showResults() {
        stopTick();
        hideChooser();
        results.hidden = false;
        overlay.classList.add('is-results');
        overlay.style.backgroundColor = '#F7F6FB';
        fill.style.backgroundColor = '#F7F6FB';
        overlay.classList.add('is-light-bg');
        overlay.setAttribute('data-hex', '');
        overlay.setAttribute('data-pattern', 'Results');
        buildChecklist($('dpt-diag-claim'));
        renderHud();
        renderCorners();
    }

    function hideResults() {
        results.hidden = true;
        overlay.classList.remove('is-results');
    }

    function goToStep(stepId) {
        hideChooser();
        if (stepId >= 5) {
            showResults();
            return;
        }
        hideResults();
        patternIndex = firstPatternOfStep(stepId);
        paintPattern();
        startTick();
    }

    function advancePattern(delta) {
        hideChooser();
        if (!results.hidden) {
            if (delta < 0) {
                hideResults();
                patternIndex = PATTERNS.length - 1;
                paintPattern();
                startTick();
            }
            return;
        }
        var next = patternIndex + delta;
        if (next >= PATTERNS.length) {
            showResults();
            return;
        }
        if (next < 0) next = 0;
        patternIndex = next;
        paintPattern();
    }

    function localDateString() {
        var d = new Date();
        var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    }

    function counts() {
        var out = { Dead: 0, Stuck: 0, Hot: 0 };
        markers.forEach(function (m) {
            if (out[m.tag] !== undefined) out[m.tag] += 1;
        });
        return out;
    }

    function markerLines() {
        if (!markers.length) return 'No spots marked.';
        return markers.map(function (m, idx) {
            return (idx + 1) + '. ' + m.tag + ' at x ' + m.x + ', y ' + m.y + ' on ' + m.pattern + ' ' + m.hex;
        }).join('\n');
    }

    function comparisonHtml(brand) {
        var policy = POLICIES[brand];
        var c = counts();
        var html = '<p>' + COMPARE_LINE + '</p>';
        html += '<p>Marked Dead: ' + c.Dead + '. Marked Stuck: ' + c.Stuck + '. Marked Hot: ' + c.Hot + '.</p>';
        html += '<p>Guide mapping only: Dead marks are compared with dark-dot wording. Stuck plus Hot marks are compared with bright-dot wording. A marked spot is the visitor\'s classification, not a lab measurement.</p>';
        if (!policy) return html;
        if (policy.msi) {
            html += '<p>' + MSI_NOTE + '</p>';
            html += '<p>No numeric comparison is computed for MSI.</p>';
            return html;
        }
        html += '<p><strong>Bright-dot threshold:</strong> ' + policy.bright + '</p>';
        html += '<p><strong>Dark-dot threshold:</strong> ' + policy.dark + '</p>';
        html += '<p><strong>Notes:</strong> ' + policy.notes + '</p>';
        if (policy.tiers) html += '<p>This brand has tiers. Match the model.</p>';
        if (!policy.numeric) html += '<p>This maker publishes no fixed number for this comparison. The official sentence is shown above. No pass or fail is computed.</p>';
        html += '<p>Primary source: <a href="' + policy.source + '" rel="noopener noreferrer">' + policy.source + '</a></p>';
        return html;
    }

    function summaryText(brand) {
        var c = counts();
        var policy = POLICIES[brand] || {};
        var lines = [
            'Warranty Claim Checklist',
            'WhiteScreen.wiki does not repair dead or stuck pixels and does not guarantee a pixel fix or a warranty replacement.',
            'Detected screen resolution: ' + screen.width + ' x ' + screen.height,
            'devicePixelRatio: ' + window.devicePixelRatio,
            'Test date: ' + testDate,
            'Marked Dead: ' + c.Dead,
            'Marked Stuck: ' + c.Stuck,
            'Marked Hot: ' + c.Hot,
            markerLines(),
            'Brand: ' + (brand || ''),
            COMPARE_LINE,
            'Guide mapping only: Dead marks against dark-dot wording. Stuck plus Hot marks against bright-dot wording. A marked spot is the visitor\'s classification, not a lab measurement.'
        ];
        if (policy.msi) {
            lines.push(MSI_NOTE);
            lines.push('No numeric comparison is computed for MSI.');
        } else if (brand) {
            lines.push('Bright-dot threshold: ' + policy.bright);
            lines.push('Dark-dot threshold: ' + policy.dark);
            lines.push('Notes: ' + policy.notes);
            if (policy.tiers) lines.push('This brand has tiers. Match the model.');
            if (!policy.numeric) lines.push('No pass or fail is computed.');
            lines.push('Primary source: ' + policy.source);
        }
        var boxes = document.querySelectorAll('#dpt-claim-print input[type="checkbox"], .dpt-claim-host input[type="checkbox"]');
        var host = document.querySelector('.dpt-claim-host');
        if (host) boxes = host.querySelectorAll('input[type="checkbox"]');
        lines.push('RMA documentation checklist:');
        var labels = [
            'Invoice or order date',
            'Serial number',
            'Macro photo of the spot, with a coin or ruler in the frame',
            'Room-light note: lights on or off, and whether the spot was visible at normal viewing distance',
            'Return-window check: confirm the seller or maker return window before it closes'
        ];
        for (var i = 0; i < labels.length; i++) {
            var checked = boxes[i] && boxes[i].checked ? 'yes' : 'no';
            lines.push((i + 1) + '. ' + labels[i] + ' [' + checked + ']');
        }
        return lines.join('\n');
    }

    function buildChecklist(host) {
        if (!host) return;
        if (!testDate) testDate = localDateString();
        var c = counts();
        host.classList.add('dpt-claim-host');
        host.innerHTML = '';
        var wrap = document.createElement('div');
        wrap.className = 'dpt-claim-panel';
        wrap.innerHTML =
            '<h3>Warranty Claim Checklist</h3>' +
            '<p>WhiteScreen.wiki does not repair dead or stuck pixels and does not guarantee a pixel fix or a warranty replacement.</p>' +
            '<p>Detected screen resolution: ' + screen.width + ' x ' + screen.height + '</p>' +
            '<p>devicePixelRatio: ' + window.devicePixelRatio + '</p>' +
            '<p>Test date: ' + testDate + '</p>' +
            '<p>Marked Dead: ' + c.Dead + '. Marked Stuck: ' + c.Stuck + '. Marked Hot: ' + c.Hot + '.</p>' +
            '<pre class="dpt-marker-list"></pre>' +
            '<label for="' + host.id + '-brand">Brand</label>' +
            '<select id="' + host.id + '-brand">' +
            '<option value="">Select a brand</option>' +
            '<option>Apple</option><option>Dell</option><option>LG</option><option>Samsung</option>' +
            '<option>ASUS</option><option>MSI</option><option>BenQ</option><option>Acer</option>' +
            '</select>' +
            '<div class="dpt-claim-compare"></div>' +
            '<h4>RMA documentation checklist</h4>' +
            '<ol class="dpt-rma-list">' +
            '<li><label><input type="checkbox"> Invoice or order date</label></li>' +
            '<li><label><input type="checkbox"> Serial number</label></li>' +
            '<li><label><input type="checkbox"> Macro photo of the spot, with a coin or ruler in the frame</label></li>' +
            '<li><label><input type="checkbox"> Room-light note: lights on or off, and whether the spot was visible at normal viewing distance</label></li>' +
            '<li><label><input type="checkbox"> Return-window check: confirm the seller or maker return window before it closes</label></li>' +
            '</ol>' +
            '<div class="dpt-claim-actions no-print">' +
            '<button type="button" class="dpt-copy-summary">Copy summary</button> ' +
            '<button type="button" class="dpt-print-summary">Print summary</button>' +
            '</div>' +
            '<label class="no-print" for="' + host.id + '-copy">Summary text</label>' +
            '<textarea class="dpt-claim-copy no-print" id="' + host.id + '-copy" readonly></textarea>' +
            '<p class="dpt-copy-status no-print" hidden></p>';
        wrap.querySelector('.dpt-marker-list').textContent = markerLines();
        host.appendChild(wrap);
        if (host.id === 'dpt-diag-claim') {
            var pageHost = $('dpt-page-claim');
            if (pageHost) {
                pageHost.hidden = false;
            }
        }
        var select = wrap.querySelector('select');
        var compare = wrap.querySelector('.dpt-claim-compare');
        var area = wrap.querySelector('.dpt-claim-copy');
        function refresh() {
            var brand = select.value;
            compare.innerHTML = brand ? comparisonHtml(brand) : '<p>' + COMPARE_LINE + '</p>';
            area.value = summaryText(brand);
        }
        select.addEventListener('change', refresh);
        wrap.querySelectorAll('input[type="checkbox"]').forEach(function (box) {
            box.addEventListener('change', refresh);
        });
        wrap.querySelector('.dpt-copy-summary').addEventListener('click', function () {
            refresh();
            copyText(area.value, wrap.querySelector('.dpt-copy-status'), area);
        });
        wrap.querySelector('.dpt-print-summary').addEventListener('click', function () {
            refresh();
            printSummary(wrap);
        });
        refresh();
    }

    function copyText(text, statusEl, area) {
        function done(ok) {
            if (!statusEl) return;
            statusEl.hidden = false;
            statusEl.textContent = ok ? 'Summary copied.' : 'Copy the summary from the text box.';
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () {
                fallbackCopy(text, area, done);
            });
        } else {
            fallbackCopy(text, area, done);
        }
    }

    function fallbackCopy(text, area, done) {
        try {
            area.value = text;
            area.focus();
            area.select();
            var ok = document.execCommand('copy');
            done(!!ok);
        } catch (err) {
            done(false);
        }
    }

    function rmaState(wrap) {
        var labels = [
            'Invoice or order date',
            'Serial number',
            'Macro photo of the spot, with a coin or ruler in the frame',
            'Room-light note: lights on or off, and whether the spot was visible at normal viewing distance',
            'Return-window check: confirm the seller or maker return window before it closes'
        ];
        var boxes = wrap ? wrap.querySelectorAll('input[type="checkbox"]') : [];
        return labels.map(function (label, i) {
            return { label: label, checked: !!(boxes[i] && boxes[i].checked) };
        });
    }

    function fillPrintRoot(wrap) {
        var root = $('dpt-claim-print-root');
        if (!root) return;
        if (!testDate) testDate = localDateString();
        var select = wrap ? wrap.querySelector('select') : null;
        var brand = select ? select.value : '';
        var c = counts();
        var rma = rmaState(wrap);
        var html = '<div class="dpt-claim-panel" id="dpt-claim-print">' +
            '<h1>Warranty Claim Checklist</h1>' +
            '<p>WhiteScreen.wiki does not repair dead or stuck pixels and does not guarantee a pixel fix or a warranty replacement.</p>' +
            '<p>Detected screen resolution: ' + screen.width + ' x ' + screen.height + '</p>' +
            '<p>devicePixelRatio: ' + window.devicePixelRatio + '</p>' +
            '<p>Test date: ' + testDate + '</p>' +
            '<p>Marked Dead: ' + c.Dead + '. Marked Stuck: ' + c.Stuck + '. Marked Hot: ' + c.Hot + '.</p>' +
            '<pre class="dpt-marker-list"></pre>' +
            '<p>Brand: ' + (brand || 'None selected') + '</p>' +
            '<div class="dpt-claim-compare">' + (brand ? comparisonHtml(brand) : '<p>' + COMPARE_LINE + '</p>') + '</div>' +
            '<h2>RMA documentation checklist</h2><ol class="dpt-rma-list">';
        rma.forEach(function (item) {
            html += '<li>' + (item.checked ? '[x] ' : '[ ] ') + item.label + '</li>';
        });
        html += '</ol></div>';
        root.innerHTML = html;
        root.querySelector('.dpt-marker-list').textContent = markerLines();
        root.hidden = true;
    }

    function cleanupPrintClaim() {
        document.body.classList.remove('dpt-printing-claim');
    }

    function printSummary(wrap) {
        fillPrintRoot(wrap);
        document.body.classList.add('dpt-printing-claim');
        window.print();
        setTimeout(cleanupPrintClaim, 1000);
    }

    function openDiagnostic() {
        lastFocus = document.activeElement;
        testDate = localDateString();
        markers = [];
        markersHidden = false;
        pending = null;
        running = true;
        overlay.hidden = false;
        overlay.classList.add('is-open');
        setBackgroundInactive(true);
        document.body.style.overflow = 'hidden';
        hideResults();
        hideChooser();
        patternIndex = 0;
        paintPattern();
        renderMarkers();
        startTick();
        overlay.focus();
        var stage = $('dpt-stage');
        if (stage && !stage.hidden) {
            var exitBtn = $('dpt-exit');
            if (exitBtn) exitBtn.click();
        }
    }

    function closeDiagnostic() {
        running = false;
        stopTick();
        hideChooser();
        hideResults();
        overlay.classList.remove('is-open');
        overlay.hidden = true;
        setBackgroundInactive(false);
        document.body.style.overflow = '';
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function onOverlayPointer(event) {
        if (!running || !results.hidden || pending) return;
        if (event.target.closest('.dpt-diag-hud, #dpt-diag-chooser, #dpt-diag-results')) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        var rect = overlay.getBoundingClientRect();
        var x = Math.round(event.clientX - rect.left);
        var y = Math.round(event.clientY - rect.top);
        showChooser(x, y);
    }

    function onKey(event) {
        if (!running) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDiagnostic();
            return;
        }
        if (pending) return;
        var inField = event.target && (event.target.tagName === 'SELECT' || event.target.tagName === 'TEXTAREA' || event.target.tagName === 'INPUT');
        if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'Spacebar') {
            if (inField && event.key !== 'ArrowRight') return;
            if (inField && event.key === 'ArrowRight') return;
            event.preventDefault();
            advancePattern(1);
            return;
        }
        if (event.key === 'ArrowLeft') {
            if (inField) return;
            event.preventDefault();
            advancePattern(-1);
        }
    }

    function initDiagnostic() {
        overlay = $('dpt-diag');
        fill = $('dpt-diag-fill');
        hud = $('dpt-diag-hud');
        chooser = $('dpt-diag-chooser');
        results = $('dpt-diag-results');
        markersLayer = $('dpt-diag-markers');
        if (!overlay || !fill || !hud || !chooser || !results || !markersLayer) return;

        $('dpt-start-diagnostic').addEventListener('click', openDiagnostic);
        $('dpt-build-claim').addEventListener('click', function () {
            if (!testDate) testDate = localDateString();
            var host = $('dpt-page-claim');
            host.hidden = false;
            buildChecklist(host);
            host.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        $('dpt-diag-pause').addEventListener('click', function () {
            if (!results.hidden) return;
            paused = !paused;
            lastTick = Date.now();
            renderHud();
        });
        $('dpt-diag-next').addEventListener('click', function () { advancePattern(1); });
        $('dpt-diag-prev').addEventListener('click', function () { advancePattern(-1); });
        $('dpt-diag-exit').addEventListener('click', closeDiagnostic);
        $('dpt-diag-results-exit').addEventListener('click', closeDiagnostic);
        $('dpt-diag-undo').addEventListener('click', function () {
            markers.pop();
            renderMarkers();
        });
        $('dpt-diag-clear').addEventListener('click', function () {
            markers = [];
            renderMarkers();
        });
        $('dpt-diag-hide').addEventListener('click', function () {
            markersHidden = true;
            renderMarkers();
        });
        $('dpt-diag-show').addEventListener('click', function () {
            markersHidden = false;
            renderMarkers();
        });
        $('dpt-diag-corners-toggle').addEventListener('click', function () {
            var on = this.getAttribute('aria-pressed') === 'true';
            this.setAttribute('aria-pressed', on ? 'false' : 'true');
            renderCorners();
        });
        overlay.querySelectorAll('[data-diag-step]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                goToStep(Number(btn.getAttribute('data-diag-step')));
            });
        });
        $('dpt-diag-results-prev').addEventListener('click', function () { advancePattern(-1); });
        chooser.querySelectorAll('[data-tag]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                classifyPending(btn.getAttribute('data-tag'));
            });
        });
        overlay.addEventListener('pointerup', onOverlayPointer);
        document.addEventListener('keydown', onKey);
        window.addEventListener('afterprint', cleanupPrintClaim);
        $('dpt-diag-show').hidden = true;
        $('dpt-diag-corners-toggle').hidden = true;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDiagnostic);
    } else {
        initDiagnostic();
    }
})();
