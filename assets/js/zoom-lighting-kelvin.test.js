/**
 * Node check for the Kelvin screen-color spec.
 * Run: node assets/js/zoom-lighting-kelvin.test.js
 */
var kelvin = require('./zoom-lighting-kelvin.js');
var failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log('ok - ' + message);
        return;
    }
    failed += 1;
    console.error('FAIL - ' + message);
}

var white = kelvin.colorAtKelvin(6500, 1);
assert(white.hex === '#FFFFFF', '6500 K at full brightness is #FFFFFF (got ' + white.hex + ')');
assert(white.r === 255 && white.g === 255 && white.b === 255, '6500 K channels are 255');

var warm = kelvin.colorAtKelvin(2700, 1);
assert(warm.r === 255, '2700 K red channel is 255 (got ' + warm.r + ')');
assert(warm.g < warm.r && warm.b < warm.r, '2700 K green and blue are strictly below red');
assert(warm.b < warm.g, '2700 K blue is the lowest channel (got ' + warm.g + ', ' + warm.b + ')');

var previousBlue = -1;
var kelvinValue;
for (kelvinValue = 2700; kelvinValue <= 6500; kelvinValue += 1) {
    var color = kelvin.colorAtKelvin(kelvinValue, 1);
    if (color.b < previousBlue) {
        assert(false, 'blue channel decreased at ' + kelvinValue + ' K (' + previousBlue + ' to ' + color.b + ')');
        break;
    }
    previousBlue = color.b;
}
if (kelvinValue > 6500) {
    assert(true, 'blue channel never decreases from 2700 K through 6500 K');
}

var half = kelvin.colorAtKelvin(6500, 0.5);
assert(half.r === 128 && half.g === 128 && half.b === 128, '6500 K at 50% brightness is 128 (got ' + half.hex + ')');

var dimWarm = kelvin.colorAtKelvin(2700, 0.1);
assert(dimWarm.r < warm.r && dimWarm.g < warm.g && dimWarm.b < warm.b, '10% brightness is darker than full brightness at 2700 K');

if (failed) {
    console.error(failed + ' failed');
    process.exit(1);
}
console.log('all kelvin checks passed');
