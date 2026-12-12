/*
  store.js: keeps everything personal on this device, and nowhere else.

  What is stored:
    packs      the packs themselves, so the app works offline
    progress   the review state of each item (when it is next due, and so on)
    notes      the learner's own answer notes and self-rating for interview questions
    flags      items flagged for a second look, with an optional reason
    settings   the daily limit and the chosen focus
    log        one line for each day on which anything was reviewed

  The browser's IndexedDB database holds it. If the browser refuses (some
  private modes do), the app carries on with a copy in memory and says so in
  Settings, because that copy is lost when the page closes.

  To keep the screens simple, the personal data is read into memory once at
  start (Study.data). Screens read from memory, and every change is written
  to memory and to the database together.

  Nothing in this file talks to a network.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};

  var DB_NAME = 'uk-law-study';
  var DB_VERSION = 1;

  // Each store, and the field that identifies one record in it.
  var STORES = { packs: 'id', progress: 'key', notes: 'key', flags: 'key', settings: 'key', log: 'date' };

  // The stores that hold personal data. Back up, restore and reset work on these.
  var PERSONAL = ['progress', 'notes', 'flags', 'settings', 'log'];

  var database = null;
  var memory = {};
  Object.keys(STORES).forEach(function (name) { memory[name] = new Map(); });

  var store = { mode: 'memory', persisted: null };

  // Opens the database. Always resolves: on any failure the app uses memory.
  store.open = function () {
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (!settled) { settled = true; resolve(); }
      }
      var request;
      try {
        request = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (problem) {
        return done();
      }
      // Some private modes never answer, so stop waiting after three seconds.
      var timer = setTimeout(done, 3000);
      request.onupgradeneeded = function () {
        var db = request.result;
        Object.keys(STORES).forEach(function (name) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: STORES[name] });
        });
      };
      request.onsuccess = function () {
        clearTimeout(timer);
        if (settled) { request.result.close(); return; }
        database = request.result;
        database.onversionchange = function () { database.close(); };
        store.mode = 'indexeddb';
        done();
      };
      request.onerror = request.onblocked = function () {
        clearTimeout(timer);
        done();
      };
    });
  };

  // Runs one request against one store and resolves with its result.
  function run(name, mode, action) {
    return new Promise(function (resolve, reject) {
      var transaction = database.transaction(name, mode);
      var request = action(transaction.objectStore(name));
      transaction.oncomplete = function () { resolve(request ? request.result : undefined); };
      transaction.onerror = transaction.onabort = function () { reject(transaction.error || new Error('Storage failed')); };
    });
  }

  store.all = function (name) {
    if (!database) return Promise.resolve(Array.from(memory[name].values()));
    return run(name, 'readonly', function (s) { return s.getAll(); });
  };

  store.put = function (name, record) {
    memory[name].set(record[STORES[name]], record);
    if (!database) return Promise.resolve();
    return run(name, 'readwrite', function (s) { return s.put(record); });
  };

  store.remove = function (name, key) {
    memory[name].delete(key);
    if (!database) return Promise.resolve();
    return run(name, 'readwrite', function (s) { return s.delete(key); });
  };

  store.clear = function (name) {
    memory[name].clear();
    if (!database) return Promise.resolve();
    return run(name, 'readwrite', function (s) { return s.clear(); });
  };

  // Reads the personal data into memory. Called once at start, and again after a restore or reset.
  store.load = function () {
    Study.data = {};
    return Promise.all(PERSONAL.map(function (name) {
      return store.all(name).then(function (records) {
        var map = new Map();
        records.forEach(function (record) { map.set(record[STORES[name]], record); });
        Study.data[name] = map;
      });
    }));
  };

  /*
    Saves one personal record: stamps it with the time, updates memory, and
    writes it to the database. The time stamp is what lets Restore keep the
    newer of two copies.
  */
  store.save = function (name, record) {
    record.updated = Date.now();
    Study.data[name].set(record[STORES[name]], record);
    return store.put(name, record).catch(function () {
      if (Study.ui) Study.ui.toast('That change could not be saved on this device.');
    });
  };

  store.setting = function (key, fallback) {
    var record = Study.data.settings.get(key);
    return record ? record.value : fallback;
  };

  store.setSetting = function (key, value) {
    return store.save('settings', { key: key, value: value });
  };

  /*
    Asks the browser to protect this site's storage from automatic clearing.
    Browsers decide for themselves; installing the app to the home screen
    makes a yes more likely.
  */
  store.requestPersistence = function () {
    if (!navigator.storage || !navigator.storage.persist) {
      store.persisted = null;
      return Promise.resolve(null);
    }
    return navigator.storage.persisted()
      .then(function (already) { return already || navigator.storage.persist(); })
      .then(function (granted) { store.persisted = !!granted; return store.persisted; })
      .catch(function () { store.persisted = null; return null; });
  };

  // Everything personal, as one object ready to be written to a file.
  store.exportData = function () {
    var data = {};
    PERSONAL.forEach(function (name) { data[name] = Array.from(Study.data[name].values()); });
    return { app: DB_NAME, kind: 'backup', format: 1, exported: new Date().toISOString(), data: data };
  };

  /*
    Merges a backup into what is already here. Records are matched by key,
    and the newer of the two is kept, so restoring an old file never undoes
    later work. Resolves with counts: { added, updated, kept }.
  */
  store.importData = function (backup) {
    if (!backup || backup.app !== DB_NAME || backup.kind !== 'backup' || typeof backup.data !== 'object' || !backup.data) {
      return Promise.reject(new Error('This file is not a backup made by this app.'));
    }
    var counts = { added: 0, updated: 0, kept: 0 };
    var writes = [];
    PERSONAL.forEach(function (name) {
      var keyField = STORES[name];
      var incoming = Array.isArray(backup.data[name]) ? backup.data[name] : [];
      incoming.forEach(function (record) {
        if (!record || typeof record !== 'object' || typeof record[keyField] !== 'string') return;
        var existing = Study.data[name].get(record[keyField]);
        if (!existing) {
          counts.added += 1;
        } else if ((record.updated || 0) > (existing.updated || 0)) {
          counts.updated += 1;
        } else {
          counts.kept += 1;
          return;
        }
        Study.data[name].set(record[keyField], record);
        writes.push(store.put(name, record));
      });
    });
    return Promise.all(writes).then(function () { return counts; });
  };

  // Removes all personal data. Packs stay.
  store.resetPersonal = function () {
    return Promise.all(PERSONAL.map(function (name) { return store.clear(name); }))
      .then(function () { return store.load(); });
  };

  Study.store = store;
})();
