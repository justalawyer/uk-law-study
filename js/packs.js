/*
  packs.js: finds, checks, stores and reads the packs.

  Where packs come from:
    1. The published list, packs/index.json. At start the app fetches it
       (bypassing the browser's HTTP cache) and then fetches any pack whose
       version differs from the copy already stored. If the list cannot be
       fetched, the stored copies are used as they are.
    2. Files added by hand in Settings. This is the only way a private pack
       arrives. A pack added by hand is replaced from the published list only
       by a version with a later date.

  Every pack is checked by js/validate.js before it is stored. A pack with
  errors is never stored.

  Progress is not kept here. It is stored against the pack id plus the item
  id, so replacing a pack keeps the progress of every item whose id survives.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var PackCheck = window.PackCheck;

  // The item types that are quizzed in a session. Notes are for reading, and
  // interview questions have their own screen.
  var QUIZ_TYPES = ['card', 'mcq', 'scenario'];

  var records = new Map();   // pack id -> { id, origin, version, added, pack }
  var cache = null;          // every item of every pack, rebuilt when packs change
  var byKey = null;

  var packs = {
    lastCheck: null          // what the last look at the published list found
  };

  packs.loadStored = function () {
    return Study.store.all('packs').then(function (list) {
      records = new Map();
      list.forEach(function (record) { if (record && record.pack) records.set(record.id, record); });
      cache = null;
    });
  };

  // Stored packs in a steady order: by title.
  packs.list = function () {
    return Array.from(records.values()).sort(function (a, b) {
      return a.pack.title.localeCompare(b.pack.title);
    });
  };

  packs.get = function (id) {
    return records.get(id) || null;
  };

  packs.summary = function (record) {
    return PackCheck.summarise(record.pack);
  };

  /*
    Every item of every loaded pack, as { key, packId, pack, item, topic }.
    key is the pack id plus the item id, and is what progress is stored against.
  */
  packs.entries = function () {
    if (cache) return cache;
    cache = [];
    byKey = new Map();
    packs.list().forEach(function (record) {
      var topics = {};
      record.pack.topics.forEach(function (topic) { topics[topic.id] = topic; });
      record.pack.items.forEach(function (item) {
        var entry = {
          key: record.id + '/' + item.id,
          packId: record.id,
          pack: record.pack,
          item: item,
          topic: topics[item.topic] || { id: item.topic, title: item.topic }
        };
        cache.push(entry);
        byKey.set(entry.key, entry);
      });
    });
    return cache;
  };

  packs.find = function (key) {
    packs.entries();
    return byKey.get(key) || null;
  };

  /* ---------- sets and focus ---------- */

  // Every set of every loaded pack. A set's id here is "pack id/set id".
  packs.sets = function () {
    var list = [];
    packs.list().forEach(function (record) {
      (record.pack.sets || []).forEach(function (set) {
        list.push({ id: record.id + '/' + set.id, title: set.title, note: set.note || '', include: set.include, packTitle: record.pack.title });
      });
    });
    return list;
  };

  // True if the item meets one entry of a set's include list.
  function meets(rule, entry) {
    if (entry.packId !== rule.pack) return false;
    if (rule.topics && rule.topics.indexOf(entry.item.topic) === -1) return false;
    if (rule.tags) {
      var tags = entry.item.tags || [];
      if (!rule.tags.some(function (tag) { return tags.indexOf(tag) !== -1; })) return false;
    }
    if (rule.levelMax && entry.item.level > rule.levelMax) return false;
    return true;
  }

  // The chosen focus: everything, one set, or one pack. Falls back to everything if the choice has gone.
  packs.focus = function () {
    var focus = Study.store.setting('focus', { kind: 'all' });
    if (focus && focus.kind === 'pack' && records.has(focus.id)) return focus;
    if (focus && focus.kind === 'set' && packs.sets().some(function (set) { return set.id === focus.id; })) return focus;
    return { kind: 'all' };
  };

  // The items a session may draw on for a focus.
  packs.quizEntries = function (focus) {
    var all = packs.entries().filter(function (entry) { return QUIZ_TYPES.indexOf(entry.item.type) !== -1; });
    if (!focus || focus.kind === 'all') return all;
    if (focus.kind === 'pack') return all.filter(function (entry) { return entry.packId === focus.id; });
    var set = packs.sets().filter(function (candidate) { return candidate.id === focus.id; })[0];
    if (!set) return all;
    // A set is the union of its entries.
    return all.filter(function (entry) {
      return set.include.some(function (rule) { return meets(rule, entry); });
    });
  };

  packs.interviewEntries = function () {
    return packs.entries().filter(function (entry) { return entry.item.type === 'interview'; });
  };

  /* ---------- search ---------- */

  function searchText(entry) {
    if (entry.text) return entry.text;
    var item = entry.item;
    var parts = [item.q, item.a, item.explain, item.testing, item.nz, item.tip, entry.topic.title, entry.pack.title]
      .concat(item.options || [], item.points || [], item.tags || [],
        (item.sources || []).map(function (source) { return source.cite; }));
    entry.text = parts.filter(Boolean).join(' \n ').toLowerCase();
    return entry.text;
  }

  // Items whose text holds every word of the query.
  packs.search = function (query) {
    var words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return packs.entries().filter(function (entry) {
      var text = searchText(entry);
      return words.every(function (word) { return text.indexOf(word) !== -1; });
    });
  };

  /* ---------- the published list ---------- */

  // Fetches a file fresh from the host, never from the browser's HTTP cache.
  function getBytes(url) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    return fetch(url, { cache: 'no-store', signal: controller ? controller.signal : undefined })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.arrayBuffer();
      })
      .then(function (buffer) {
        clearTimeout(timer);
        return new Uint8Array(buffer);
      }, function (problem) {
        clearTimeout(timer);
        throw problem;
      });
  }

  function keep(pack, origin) {
    var record = { id: pack.id, origin: origin, version: pack.version, added: Date.now(), pack: pack };
    return Study.store.put('packs', record).then(function () {
      records.set(pack.id, record);
      cache = null;
      return record;
    });
  }

  // Does this entry of the published list call for a download?
  function wanted(entry) {
    var stored = records.get(entry.id);
    if (!stored) return true;
    if (stored.origin === 'file') return entry.version > stored.version;
    return entry.version !== stored.version;
  }

  /*
    Looks at the published list and brings stored packs up to date.
    Always resolves, with a report:
      reached   whether the list could be fetched
      listed    the ids on the list
      updated   ids of packs that were added or replaced
      failed    [{ file, errors }] for packs that could not be used
  */
  packs.refresh = function () {
    var report = { when: Date.now(), reached: false, listed: [], updated: [], failed: [] };
    return getBytes('packs/index.json')
      .then(function (bytes) {
        var index = JSON.parse(PackCheck.readBytes(bytes).text);
        if (!Array.isArray(index)) throw new Error('The list is not a list.');
        report.reached = true;
        var entries = index.filter(function (entry) {
          return entry && typeof entry.id === 'string' && typeof entry.version === 'string' &&
            typeof entry.file === 'string' && /^[a-z0-9-]+\.json$/.test(entry.file);
        });
        report.listed = entries.map(function (entry) { return entry.id; });
        return Promise.all(entries.filter(wanted).map(function (entry) {
          return getBytes('packs/' + entry.file)
            .then(function (bytes) {
              var result = PackCheck.checkFile(bytes, entry.file);
              var errors = result.errors.slice();
              if (result.pack && errors.length === 0) {
                if (result.pack.id !== entry.id) errors.push('pack: its id does not match the published list');
                if (result.pack.audience !== 'public') errors.push('pack: is not marked public');
              }
              if (errors.length) {
                report.failed.push({ file: entry.file, errors: errors });
                return null;
              }
              return keep(result.pack, 'index').then(function () { report.updated.push(entry.id); });
            })
            .catch(function () {
              report.failed.push({ file: entry.file, errors: ['file: could not be downloaded or stored'] });
            });
        }));
      })
      .catch(function () { /* offline, or no list: the stored copies are used */ })
      .then(function () {
        packs.lastCheck = report;
        return report;
      });
  };

  /* ---------- packs added by hand ---------- */

  /*
    Checks and stores pack files chosen by the learner.
    Resolves with one outcome for each file:
      { name, id, title, replaced, errors, warnings }
    A file with errors is not stored.
  */
  packs.addFiles = function (fileList) {
    return Promise.all(Array.from(fileList).map(function (file) {
      var outcome = { name: file.name, id: null, title: null, replaced: false, errors: [], warnings: [] };
      return Study.ui.readBytes(file)
        .then(function (bytes) {
          // The same checks as the command line tool. A phone may rename a
          // downloaded file, so a name that differs from the id only warns.
          var result = PackCheck.checkFile(bytes, file.name, { fileNameIsWarning: true });
          outcome.errors = result.errors;
          outcome.warnings = result.warnings;
          if (result.errors.length) return outcome;
          outcome.id = result.pack.id;
          outcome.title = result.pack.title;
          outcome.replaced = records.has(result.pack.id);
          return keep(result.pack, 'file').then(function () { return outcome; });
        })
        .catch(function () {
          outcome.errors = ['file: could not be read or stored on this device'];
          return outcome;
        });
    }));
  };

  // A pack can be removed if it was added by hand, or if it is no longer on the published list.
  packs.canRemove = function (record) {
    if (record.origin === 'file') return true;
    var check = packs.lastCheck;
    return !!(check && check.reached && check.listed.indexOf(record.id) === -1);
  };

  // Removes a pack. Progress for its items is kept, in case the pack comes back.
  packs.remove = function (id) {
    return Study.store.remove('packs', id).then(function () {
      records.delete(id);
      cache = null;
    });
  };

  packs.QUIZ_TYPES = QUIZ_TYPES;
  Study.packs = packs;
})();
