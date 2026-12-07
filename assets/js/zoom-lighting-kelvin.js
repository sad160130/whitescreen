/**
 * Kelvin to screen color for the zoom-lighting page.
 *
 * Engineering spec (approximate tint on an uncalibrated display, not a
 * calibrated measurement):
 * 1. CIE 1931 xy of a blackbody at T, using the Kim et al. Planckian-locus
 *    approximation (valid across 2700 K–6500 K).
 * 2. xyY with Y = 1, then the IEC 61966-2-1 linear sRGB matrix (D65).
 * 3. Divide each linear channel by the same computation at 6500 K, so
 *    6500 K is the screen's native white (#FFFFFF).
 * 4. Clamp negatives, then divide by the max channel so the max channel is 1.
 * 5. Apply sRGB gamma encoding, then multiply by brightness (0–1).
 *
 * brightness is a fraction after gamma, matching "encode, then scale".
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ZoomLightingKelvin = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function chromaticity(kelvin) {
        var t = kelvin;
        var x;
        var y;
        if (t <= 4000) {
            x = (-0.2661239e9 / (t * t * t)) + (-0.2343589e6 / (t * t)) + (0.8776956e3 / t) + 0.179910;
        } else {
            x = (-3.0258469e9 / (t * t * t)) + (2.1070379e6 / (t * t)) + (0.2226347e3 / t) + 0.240390;
        }
        if (t <= 2222) {
            y = (-1.1063814 * x * x * x) + (-1.34811020 * x * x) + (2.18555832 * x) - 0.20219683;
        } else if (t <= 4000) {
            y = (-0.9549476 * x * x * x) + (-1.37418593 * x * x) + (2.09137015 * x) - 0.16748867;
        } else {
            y = (3.0817580 * x * x * x) + (-5.87338670 * x * x) + (3.75112997 * x) - 0.37001483;
        }
        return { x: x, y: y };
    }

    function linearSrgb(kelvin) {
        var xy = chromaticity(kelvin);
        var y = xy.y || 1;
        var bigY = 1;
        var bigX = (xy.x / y) * bigY;
        var bigZ = ((1 - xy.x - y) / y) * bigY;
        return {
            r: (3.2404542 * bigX) + (-1.5371385 * bigY) + (-0.4985314 * bigZ),
            g: (-0.9692660 * bigX) + (1.8760108 * bigY) + (0.0415560 * bigZ),
            b: (0.0556434 * bigX) + (-0.2040259 * bigY) + (1.0572252 * bigZ)
        };
    }

    function gammaEncode(channel) {
        /* 1.055 - 0.055 is not exactly 1 in binary floating point. Snap the
           white point so 6500 K stays #FFFFFF at every brightness step. */
        if (channel >= 1 - 1e-12) return 1;
        if (channel <= 0) return 0;
        if (channel <= 0.0031308) return 12.92 * channel;
        return (1.055 * Math.pow(channel, 1 / 2.4)) - 0.055;
    }

    var reference6500 = linearSrgb(6500);

    function colorAtKelvin(kelvin, brightness) {
        var linear = linearSrgb(kelvin);
        var channels = [
            linear.r / reference6500.r,
            linear.g / reference6500.g,
            linear.b / reference6500.b
        ];
        var i;
        for (i = 0; i < channels.length; i++) {
            if (!(channels[i] > 0)) channels[i] = 0;
        }
        var maxChannel = Math.max(channels[0], channels[1], channels[2], 1e-6);
        var gain = typeof brightness === 'number' && isFinite(brightness) ? brightness : 1;
        if (gain < 0) gain = 0;
        if (gain > 1) gain = 1;
        var encoded = [];
        for (i = 0; i < channels.length; i++) {
            encoded.push(gammaEncode(channels[i] / maxChannel) * gain);
        }
        var rgb = encoded.map(function (channel) {
            var value = Math.round(channel * 255);
            if (value < 0) return 0;
            if (value > 255) return 255;
            return value;
        });
        var hex = '#' + rgb.map(function (value) {
            var pair = value.toString(16).toUpperCase();
            return pair.length === 1 ? '0' + pair : pair;
        }).join('');
        return { r: rgb[0], g: rgb[1], b: rgb[2], hex: hex };
    }

    return {
        chromaticity: chromaticity,
        colorAtKelvin: colorAtKelvin
    };
});
