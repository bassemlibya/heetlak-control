// Android shell glue for heetlak. The web preview ignores this file because Capacitor is absent.
(function () {
  var C = window.Capacitor;
  if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return;

  var plugins = C.Plugins || {};

  function dark() {
    var t = document.documentElement.getAttribute('data-theme');
    return t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function paintSystemBars() {
    var style = dark() ? 'DARK' : 'LIGHT';
    if (plugins.SystemBars && plugins.SystemBars.setStyle) {
      plugins.SystemBars.setStyle({ style: style }).catch(function () {});
    } else if (plugins.StatusBar && plugins.StatusBar.setStyle) {
      plugins.StatusBar.setStyle({ style: style }).catch(function () {});
    }
    var bg = dark() ? '#191724' : '#F5F3FA';
    if (plugins.StatusBar && plugins.StatusBar.setBackgroundColor) {
      plugins.StatusBar.setBackgroundColor({ color: bg }).catch(function () {});
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
  }

  paintSystemBars();
  new MutationObserver(paintSystemBars).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) mq.addEventListener('change', paintSystemBars);

  // Hardware back: step back inside the app, exit only from the home tab or sign-in.
  if (plugins.App && plugins.App.addListener) {
    plugins.App.addListener('backButton', function () {
      var handled = window.heetlak && typeof window.heetlak.back === 'function' ? window.heetlak.back() : false;
      if (!handled && plugins.App.exitApp) plugins.App.exitApp();
    });
  }

  // Native splash hands over to the in-app animated splash.
  if (plugins.SplashScreen && plugins.SplashScreen.hide) {
    plugins.SplashScreen.hide().catch(function () {});
  }
})();
