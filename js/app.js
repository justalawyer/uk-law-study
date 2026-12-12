/*
  app.js: starts the app and moves between screens.

  What happens at start:
    1. The database is opened and the personal data is read into memory.
    2. The stored packs are read, and the first screen is drawn at once, so
       the app is usable offline straight away.
    3. In the background, the published list of packs is checked and the
       screen is redrawn if anything changed.
    4. The service worker is registered, which is what makes the app work
       offline and offers "Update available" when a new version is ready.

  Moving between screens uses the part of the address after the # sign, for
  example #/library/deals. That keeps the phone's Back button working and
  needs nothing from the host.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var ui = Study.ui;
  var el = ui.el;

  var app = {
    version: null,        // the app version, as reported by the service worker
    offlineReady: false   // true once the service worker controls the page
  };

  var cleanups = [];      // things to tidy up when the current screen is left
  var lastHash = null;
  var lastScreen = null;

  // The screens, by the first word of the address. "nav" is the bottom navigation entry to mark.
  var SCREENS = {
    today: { nav: 'today', draw: function () { Study.views.today(); } },
    review: { nav: 'today', draw: function () { Study.review.show(); } },
    library: { nav: 'library', draw: function (parts) { Study.views.library(parts); } },
    search: { nav: 'library', draw: function (parts) { Study.views.search(parts.slice(1).join('/')); } },
    interview: { nav: 'interview', draw: function (parts) { Study.views.interview(parts); } },
    progress: { nav: 'progress', draw: function () { Study.views.progress(); } },
    settings: { nav: 'settings', draw: function () { Study.views.settings(); } }
  };

  app.main = function () {
    return document.getElementById('main');
  };

  /*
    Sets up the frame around a screen.
      title    the heading in the top bar
      back     an address for a back arrow, or nothing
      action   something to show at the right of the top bar, or nothing
      nav      false hides the bottom navigation (the review session does this)
      ribbon   a number from 0 to 1 draws the progress line, or nothing
  */
  app.frame = function (options) {
    document.getElementById('screen-title').textContent = options.title;
    document.title = options.title + ' | UK Tech Law Study';

    var back = document.getElementById('top-back');
    back.hidden = !options.back;
    if (options.back) back.setAttribute('href', options.back);

    ui.add(ui.clear(document.getElementById('top-action')), options.action || null);
    document.body.classList.toggle('no-nav', options.nav === false);

    var ribbon = document.getElementById('ribbon');
    var show = typeof options.ribbon === 'number';
    ribbon.hidden = !show;
    if (show) ribbon.firstElementChild.style.width = Math.round(options.ribbon * 100) + '%';
  };

  // Fills the bar of main actions at the bottom of the screen, or hides it.
  app.actions = function (nodes) {
    var bar = document.getElementById('actions');
    var inner = ui.clear(bar.firstElementChild);
    var has = !!(nodes && nodes.length);
    if (has) ui.add(inner, nodes);
    bar.hidden = !has;
    document.body.classList.toggle('has-actions', has);
  };

  app.onLeave = function (tidy) {
    cleanups.push(tidy);
  };

  app.go = function (hash) {
    if (location.hash === hash) draw();
    else location.hash = hash;
  };

  app.redraw = function () {
    draw();
  };

  function draw() {
    cleanups.splice(0).forEach(function (tidy) {
      try { tidy(); } catch (problem) { /* a tidy-up must never stop the next screen */ }
    });

    var hash = location.hash || '#/today';
    var parts;
    try {
      parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    } catch (problem) {
      parts = ['today'];
    }
    var name = SCREENS[parts[0]] ? parts[0] : 'today';
    var screen = SCREENS[name];

    // Leaving a review part-way: record any grade that was decided but not yet saved.
    if (lastScreen === 'review' && name !== 'review') Study.review.settle();

    Array.prototype.forEach.call(document.querySelectorAll('#nav a'), function (linkNode) {
      if (linkNode.getAttribute('data-nav') === screen.nav) linkNode.setAttribute('aria-current', 'page');
      else linkNode.removeAttribute('aria-current');
    });

    ui.clear(app.main());
    app.actions(null);
    try {
      screen.draw(parts);
    } catch (problem) {
      // One broken screen must not take the whole app down.
      app.frame({ title: 'Something went wrong' });
      app.actions(null);
      ui.clear(app.main()).appendChild(el('div', { class: 'notice caution' }, [
        el('p', { text: 'This screen could not be shown (' + (problem && problem.message ? problem.message : 'unknown error') +
          '). Your data is not affected. Try another screen, or reload the page.' })
      ]));
    }

    // A new address starts at the top of the page; a redraw of the same one stays put.
    if (hash !== lastHash) {
      window.scrollTo(0, 0);
      if (lastHash !== null) app.main().focus({ preventScroll: true });
    }
    lastHash = hash;
    lastScreen = name;
  }

  /* ---------- the service worker ---------- */

  function offerUpdate(registration) {
    var bar = document.getElementById('update-bar');
    bar.hidden = false;
    document.getElementById('update-reload').onclick = function () {
      app.reloadWhenReady = true;
      if (registration.waiting) registration.waiting.postMessage({ type: 'activate' });
      else location.reload();
    };
  }

  function askVersion(registration) {
    if (!registration.active || typeof MessageChannel !== 'function') return;
    var channel = new MessageChannel();
    channel.port1.onmessage = function (event) {
      app.version = event.data && event.data.version ? String(event.data.version) : null;
      app.offlineReady = true;
      if (lastScreen === 'settings') draw();
    };
    registration.active.postMessage({ type: 'version' }, [channel.port2]);
  }

  function registerWorker() {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (registration) {
      function watch(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          // A new version has been downloaded while an older one is running.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(registration);
        });
      }
      if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration);
      watch(registration.installing);
      registration.addEventListener('updatefound', function () { watch(registration.installing); });

      // Look for a new version whenever the app comes back to the front.
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') registration.update().catch(function () {});
      });
    }).catch(function () { /* no offline support here; the app still works online */ });

    navigator.serviceWorker.ready.then(askVersion).catch(function () {});

    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (app.reloadWhenReady && !reloading) {
        reloading = true;
        location.reload();
      }
    });
  }

  /* ---------- start ---------- */

  function start() {
    Study.app = app;
    Study.store.open()
      .then(Study.store.load)
      .then(Study.packs.loadStored)
      .then(function () {
        window.addEventListener('hashchange', draw);
        // The "Skip to content" link moves the keyboard focus without changing the address.
        document.getElementById('skip').addEventListener('click', function (event) {
          event.preventDefault();
          app.main().focus();
        });
        document.addEventListener('keydown', function (event) {
          if (lastScreen === 'review') Study.review.key(event);
        });
        draw();

        // Check the published list in the background. Redraw only if packs changed
        // and the learner is not in the middle of a review.
        Study.packs.refresh().then(function (report) {
          if (lastScreen === 'review') return;
          if (report.updated.length || lastScreen === 'settings' || Study.packs.list().length === 0) draw();
        });

        Study.store.requestPersistence().then(function () {
          if (lastScreen === 'settings') draw();
        });
        registerWorker();
      })
      .catch(function (problem) {
        ui.clear(app.main()).appendChild(el('div', { class: 'notice caution' }, [
          el('p', { text: 'The app could not start: ' + (problem && problem.message ? problem.message : 'unknown error') + '. Reloading the page usually fixes this.' })
        ]));
      });
  }

  Study.app = app;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
