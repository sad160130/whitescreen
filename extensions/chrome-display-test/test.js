(function () {
  var MODES = {
    "dead-pixel": {
      title: "Dead pixel sweep",
      copy: "Look for a dot that stays the wrong color. Right arrow or click changes the color. ESC leaves fullscreen.",
      colors: ["#FF0000", "#00FF00", "#0000FF", "#FFFFFF", "#000000"],
      cycle: true
    },
    bleed: {
      title: "Backlight bleed",
      copy: "Use a pure black screen. A dim room makes edge glow easier to see. ESC leaves fullscreen.",
      colors: ["#000000"],
      cycle: false
    },
    gray: {
      title: "Gray uniformity",
      copy: "Compare the gray across the screen. Right arrow or click changes the shade. ESC leaves fullscreen.",
      colors: ["#333333", "#808080", "#CCCCCC"],
      cycle: true
    },
    "fill-light": {
      title: "Video call fill light",
      copy: "Pick a warm, neutral, or cool fill, set brightness, then enter fullscreen. ESC leaves fullscreen.",
      colors: ["#FFE4B5", "#FFF8E7", "#E8F4FF"],
      cycle: true
    }
  };

  var surface = document.getElementById("test-surface");
  var panel = document.getElementById("control-panel");
  var titleEl = document.getElementById("mode-title");
  var copyEl = document.getElementById("mode-copy");
  var hexEl = document.getElementById("current-hex");
  var fillControls = document.getElementById("fill-controls");
  var brightnessSlider = document.getElementById("brightness-slider");
  var brightnessValue = document.getElementById("brightness-value");
  var enterBtn = document.getElementById("enter-fullscreen");
  var blockedEl = document.getElementById("fullscreen-blocked");

  var params = new URLSearchParams(window.location.search);
  var requested = params.get("mode");
  var modeName = MODES[requested] ? requested : "dead-pixel";
  var mode = MODES[modeName];
  var step = 0;
  var brightness = 100;

  function hexToRgb(hex) {
    var value = hex.replace("#", "");
    return {
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16)
    };
  }

  function channelAtBrightness(channel, level) {
    return Math.round(channel * (level / 100));
  }

  function paint() {
    var hex = mode.colors[step];
    if (modeName === "fill-light" && brightness < 100) {
      var rgb = hexToRgb(hex);
      var r = channelAtBrightness(rgb.r, brightness);
      var g = channelAtBrightness(rgb.g, brightness);
      var b = channelAtBrightness(rgb.b, brightness);
      surface.style.backgroundColor = "rgb(" + r + ", " + g + ", " + b + ")";
    } else {
      surface.style.backgroundColor = hex;
    }
    updatePanelMeta();
  }

  function updatePanelMeta() {
    if (modeName === "gray") {
      hexEl.textContent = mode.colors[step];
      hexEl.hidden = isFullscreen();
    } else {
      hexEl.hidden = true;
    }
    if (modeName === "fill-light") {
      brightnessValue.textContent = String(brightness);
    }
  }

  function isFullscreen() {
    return document.fullscreenElement === document.documentElement;
  }

  function setPanelVisible(visible) {
    panel.hidden = !visible;
    if (visible) {
      panel.classList.remove("is-hidden");
    } else {
      panel.classList.add("is-hidden");
    }
    updatePanelMeta();
  }

  function wrapStep(next) {
    var len = mode.colors.length;
    return ((next % len) + len) % len;
  }

  function advance() {
    if (!mode.cycle) {
      return;
    }
    step = wrapStep(step + 1);
    paint();
  }

  function goBack() {
    if (!mode.cycle) {
      return;
    }
    step = wrapStep(step - 1);
    paint();
  }

  titleEl.textContent = mode.title;
  copyEl.textContent = mode.copy;
  document.title = mode.title;

  if (modeName === "fill-light") {
    fillControls.hidden = false;
  }

  paint();

  enterBtn.addEventListener("click", function () {
    var request = document.documentElement.requestFullscreen();
    if (!request || typeof request.then !== "function") {
      blockedEl.hidden = false;
      document.body.classList.add("tab-fill");
      return;
    }
    request.then(function () {
      blockedEl.hidden = true;
      setPanelVisible(false);
    }).catch(function () {
      blockedEl.hidden = false;
      document.body.classList.add("tab-fill");
      setPanelVisible(true);
    });
  });

  document.addEventListener("fullscreenchange", function () {
    if (isFullscreen()) {
      setPanelVisible(false);
    } else {
      setPanelVisible(true);
    }
  });

  surface.addEventListener("click", function () {
    advance();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      advance();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goBack();
    } else if (event.key === "Escape") {
      if (document.fullscreenElement) {
        var exit = document.exitFullscreen();
        if (exit && typeof exit.then === "function") {
          exit.then(function () {
            setPanelVisible(true);
          }).catch(function () {
            setPanelVisible(true);
          });
        } else {
          setPanelVisible(true);
        }
      } else {
        setPanelVisible(true);
      }
    }
  });

  var fillButtons = document.querySelectorAll("[data-fill-index]");
  for (var i = 0; i < fillButtons.length; i++) {
    fillButtons[i].addEventListener("click", function (event) {
      step = parseInt(event.currentTarget.getAttribute("data-fill-index"), 10);
      paint();
    });
  }

  brightnessSlider.addEventListener("input", function () {
    brightness = parseInt(brightnessSlider.value, 10);
    if (brightness > 100) {
      brightness = 100;
    }
    if (brightness < 10) {
      brightness = 10;
    }
    paint();
  });
})();
