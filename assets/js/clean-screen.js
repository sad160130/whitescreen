/* Clean screen: a fullscreen white, black or gray field for spotting dust,
   smudges and streaks before and after cleaning. Keys: W, B, G switch the
   color, Esc exits. The controls hide after a few seconds. */
(function () {
    'use strict';

    var COLORS = {
        white: { hex: '#ffffff', label: 'White', note: 'Shows dust and dark specks.' },
        black: { hex: '#000000', label: 'Black', note: 'Shows smudges, streaks and fingerprints.' },
        gray: { hex: '#808080', label: 'Gray', note: 'Shows streaks and wipe marks.' }
    };
    var IDLE_MS = 2500;

    var stage, hud, nameEl, noteEl, live, lastStart;
    var running = false, current = 'white', idleTimer = 0, wakeLock = null, wentFullscreen = false;

    function $(id) { return document.getElementById(id); }

    function setColor(name) {
        if (!COLORS[name]) return;
        current = name;
        var c = COLORS[name];
        stage.style.backgroundColor = c.hex;
        stage.setAttribute('data-color', name);
        nameEl.textContent = c.label + ' screen';
        noteEl.textContent = c.note;
        var btns = stage.querySelectorAll('[data-cs-color]');
        for (var i = 0; i < btns.length; i++) {
            btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-cs-color') === name ? 'true' : 'false');
        }
        live.textContent = c.label + ' screen';
    }

    function showHud() {
        hud.classList.remove('is-idle');
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(function () { hud.classList.add('is-idle'); }, IDLE_MS);
    }

    function requestWake() {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        navigator.wakeLock.request('screen').then(function (lock) { wakeLock = lock; }).catch(function () { wakeLock = null; });
    }

    function releaseWake() {
        if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    }

    function start(name, opener) {
        lastStart = opener || null;
        stage.hidden = false;
        document.body.classList.add('tp-testing');
        running = true;
        setColor(name);
        showHud();
        if (stage.requestFullscreen) {
            stage.requestFullscreen().then(function () { wentFullscreen = true; }).catch(function () { wentFullscreen = false; });
        }
        requestWake();
        stage.focus();
    }

    function exit() {
        if (!running) return;
        running = false;
        window.clearTimeout(idleTimer);
        releaseWake();
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
        wentFullscreen = false;
        stage.hidden = true;
        document.body.classList.remove('tp-testing');
        if (lastStart) lastStart.focus();
    }

    function onKey(e) {
        if (!running) return;
        var k = e.key.toLowerCase();
        if (e.key === 'Escape') { exit(); return; }
        if (k === 'w') setColor('white');
        else if (k === 'b') setColor('black');
        else if (k === 'g') setColor('gray');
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
        stage = $('cs-stage');
        if (!stage) return;
        hud = $('cs-hud');
        nameEl = $('cs-name');
        noteEl = $('cs-note');
        live = $('cs-live');

        var starters = document.querySelectorAll('[data-cs-start]');
        for (var i = 0; i < starters.length; i++) {
            starters[i].addEventListener('click', function (e) {
                start(e.currentTarget.getAttribute('data-cs-start'), e.currentTarget);
            });
        }
        var switches = stage.querySelectorAll('[data-cs-color]');
        for (var j = 0; j < switches.length; j++) {
            switches[j].addEventListener('click', function (e) {
                setColor(e.currentTarget.getAttribute('data-cs-color'));
                showHud();
            });
        }
        $('cs-exit').addEventListener('click', exit);
        stage.addEventListener('pointermove', showHud);
        stage.addEventListener('pointerdown', showHud);
        stage.addEventListener('dblclick', exit);
        document.addEventListener('keydown', onKey);
        document.addEventListener('fullscreenchange', function () {
            if (!document.fullscreenElement && wentFullscreen && running) exit();
        });
        document.addEventListener('visibilitychange', function () {
            if (running && document.visibilityState === 'visible') requestWake();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
