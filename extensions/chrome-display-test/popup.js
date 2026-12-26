(function () {
  var buttons = document.querySelectorAll("[data-mode]");
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener("click", function (event) {
      var mode = event.currentTarget.getAttribute("data-mode");
      chrome.tabs.create({ url: chrome.runtime.getURL("test.html") + "?mode=" + mode });
    });
  }
})();
