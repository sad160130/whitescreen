/* Lite YouTube embed for <figure class="video-explainer" data-video-id="...">.
   Shows the thumbnail first and loads the youtube-nocookie iframe only on click.
   A figure without a video ID is removed, so nothing visible renders. */
(function () {
    'use strict';

    var ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

    function upgrade(figure) {
        var id = (figure.getAttribute('data-video-id') || '').trim();
        if (!ID_RE.test(id)) {
            figure.remove();
            return;
        }
        var button = figure.querySelector('.video-explainer-play');
        if (!button) return;
        button.addEventListener('click', function () {
            var frame = document.createElement('iframe');
            frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0';
            frame.title = button.getAttribute('aria-label') || 'Video';
            frame.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';
            frame.allowFullscreen = true;
            button.replaceWith(frame);
            frame.focus();
        }, { once: true });
    }

    function init() {
        Array.prototype.forEach.call(document.querySelectorAll('.video-explainer'), upgrade);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
