/*
  views-manage.js: the two screens for looking after the app.

    progress()   new, learning and known by pack and topic; items that keep
                 being missed; flagged items; how much has been checked
                 against its source
    settings()   packs, the daily limit, back up and restore, reset, about

  Back up and restore live here too. A backup is one JSON file holding
  progress, notes, flags, settings and the daily log. It does not hold packs.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var ui = Study.ui;
  var el = ui.el;
  var views = Study.views = Study.views || {};

  /* ---------- Progress ---------- */

  function tally(entries) {
    var counts = { new: 0, learning: 0, known: 0, total: entries.length };
    entries.forEach(function (entry) {
      counts[Study.schedule.stage(Study.data.progress.get(entry.key))] += 1;
    });
    return counts;
  }

  // A bar in three parts: known, learning, and the rest (new).
  function bar(counts) {
    var known = el('span', { class: 'known' });
    var learning = el('span', { class: 'learning' });
    if (counts.total > 0) {
      known.style.width = (100 * counts.known / counts.total) + '%';
      learning.style.width = (100 * counts.learning / counts.total) + '%';
    }
    return el('div', {
      class: 'bar',
      role: 'img',
      'aria-label': counts.known + ' known, ' + counts.learning + ' learning, ' + counts.new + ' new'
    }, [known, learning]);
  }

  function countsLine(counts) {
    return counts.new + ' new, ' + counts.learning + ' learning, ' + counts.known + ' known';
  }

  function itemRow(entry, detail) {
    return el('li', {}, [el('a', { class: 'row', href: views.link('library', entry.packId, entry.item.topic, entry.item.id) }, [
      el('span', { class: 'row-main' }, [
        el('span', { class: 'row-title plain' }, [ui.inline(entry.item.q)]),
        el('span', { class: 'row-detail', text: detail })
      ]),
      ui.icon('chevron')
    ])]);
  }

  // The flagged items as plain text, for sending to whoever maintains the packs.
  function flagsAsText(flagged) {
    var lines = ['Flagged items, exported ' + Study.dates.long(Study.dates.today()), ''];
    flagged.forEach(function (row, index) {
      lines.push('[' + (index + 1) + '] ' + row.flag.key);
      if (row.entry) {
        lines.push('    Pack: ' + row.entry.pack.title + ' (version ' + row.entry.pack.version + ')');
        lines.push('    Topic: ' + row.entry.topic.title);
        lines.push('    Question: ' + row.entry.item.q.replace(/\s+/g, ' '));
      } else {
        lines.push('    This item is not in a pack that is loaded now.');
      }
      lines.push('    Reason: ' + (row.flag.reason || 'none given'));
      if (row.flag.when) lines.push('    Flagged on: ' + Study.dates.long(row.flag.when));
      lines.push('');
    });
    return lines.join('\n');
  }

  function progress() {
    var main = Study.app.main();
    Study.app.frame({ title: 'Progress' });
    var records = Study.packs.list();
    if (records.length === 0) {
      main.appendChild(views.noPacks());
      return;
    }

    var quizzed = Study.packs.quizEntries({ kind: 'all' });
    var overall = tally(quizzed);

    // 1. New, learning and known: overall, then by pack and topic.
    var learning = el('div', { class: 'section' }, [
      el('h2', { text: 'Learning' }),
      bar(overall),
      el('p', { class: 'legend' }, [
        el('span', { class: 'known', text: overall.known + ' known' }),
        el('span', { class: 'learning', text: overall.learning + ' learning' }),
        el('span', { text: overall.new + ' new' })
      ]),
      el('p', { class: 'quiet', text: 'An item is known once its next review is ' + Study.schedule.KNOWN_AT +
        ' days or more away. Notes and interview questions are not counted.' })
    ]);
    records.forEach(function (record) {
      var mine = quizzed.filter(function (entry) { return entry.packId === record.id; });
      if (mine.length === 0) return;
      learning.appendChild(el('div', { class: 'pack-progress' }, [
        el('h3', { text: record.pack.title }),
        bar(tally(mine)),
        el('ul', { class: 'topic-progress' }, record.pack.topics.map(function (topic) {
          var inTopic = mine.filter(function (entry) { return entry.item.topic === topic.id; });
          if (inTopic.length === 0) return null;
          var counts = tally(inTopic);
          return el('li', {}, [
            el('p', { text: topic.title }),
            bar(counts),
            el('p', { class: 'quiet figures', text: countsLine(counts) })
          ]);
        }))
      ]));
    });
    main.appendChild(learning);

    // 2. Items graded Again twice or more, worst first.
    var missed = quizzed.filter(function (entry) {
      var state = Study.data.progress.get(entry.key);
      return state && state.lapses >= 2;
    }).sort(function (a, b) {
      return Study.data.progress.get(b.key).lapses - Study.data.progress.get(a.key).lapses;
    }).slice(0, 30);
    main.appendChild(el('div', { class: 'section' }, [
      el('h2', { text: 'Items you keep missing' }),
      missed.length === 0
        ? el('p', { class: 'quiet', text: 'None so far. An item appears here once it has been graded Again twice.' })
        : el('ul', { class: 'rows' }, missed.map(function (entry) {
          return itemRow(entry, 'Missed ' + ui.count(Study.data.progress.get(entry.key).lapses, 'time', 'times') + '. ' + entry.topic.title + '.');
        }))
    ]));

    // 3. Flagged items, with an export.
    var flagged = Array.from(Study.data.flags.values())
      .filter(function (flag) { return flag.flagged; })
      .sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); })
      .map(function (flag) { return { flag: flag, entry: Study.packs.find(flag.key) }; });
    main.appendChild(el('div', { class: 'section' }, [
      el('h2', { text: 'Flagged items' }),
      flagged.length === 0
        ? el('p', { class: 'quiet', text: 'None. Use "Flag this item" under any answer to mark something for a second look.' })
        : el('ul', { class: 'rows' }, flagged.map(function (row) {
          var reason = row.flag.reason ? 'Reason: ' + row.flag.reason : 'No reason given.';
          if (!row.entry) {
            return el('li', {}, [el('div', { class: 'row' }, [el('span', { class: 'row-main' }, [
              el('span', { class: 'row-title plain', text: row.flag.key }),
              el('span', { class: 'row-detail', text: reason + ' Its pack is not loaded.' })
            ])])]);
          }
          return itemRow(row.entry, reason);
        })),
      flagged.length ? el('div', { class: 'button-row' }, [
        ui.button('Export flags', {}, function () {
          ui.saveFile('flags-' + Study.dates.today() + '.txt', 'text/plain', flagsAsText(flagged));
        })
      ]) : null
    ]));

    // 4. How much of each pack has been checked against its source.
    var checked = { verified: 0, unverified: 0, unchecked: 0 };
    var lines = records.map(function (record) {
      var s = Study.packs.summary(record);
      checked.verified += s.verified;
      checked.unverified += s.unverified;
      checked.unchecked += s.unchecked;
      return el('li', {}, [
        el('p', { text: record.pack.title }),
        el('p', { class: 'quiet figures', text: checkedLine(s) })
      ]);
    });
    main.appendChild(el('div', { class: 'section' }, [
      el('h2', { text: 'Checked against the source' }),
      el('p', { class: 'figures', text: 'All packs: ' + checkedLine(checked) }),
      el('ul', { class: 'topic-progress' }, lines)
    ]));
  }

  function checkedLine(s) {
    return s.verified + ' checked, ' + s.unverified + ' not yet checked' +
      (s.unchecked ? ', ' + s.unchecked + ' with no check recorded' : '') + '.';
  }

  /* ---------- Settings ---------- */

  var addResults = [];   // what happened to the files added most recently

  function packCard(record) {
    var s = Study.packs.summary(record);
    var card = el('li', { class: 'pack-card' }, [
      el('h3', { text: record.pack.title }),
      el('p', { class: 'quiet', text: 'Version ' + record.pack.version + '. Law stated as at ' + Study.dates.long(record.pack.asAt) + '.' }),
      el('p', { class: 'quiet figures', text: ui.count(s.count, 'item', 'items') + ': ' + checkedLine(s) }),
      el('p', { class: 'quiet', text: record.origin === 'file'
        ? 'Added by hand' + (record.pack.audience === 'private' ? '. Private.' : '.')
        : 'From the published list.' })
    ]);
    if (Study.packs.canRemove(record)) {
      var holder = el('div', {});
      var ask = function () {
        ui.clear(holder);
        ui.add(holder, [
          el('p', { text: 'Remove this pack from this device? Your progress on its items is kept, in case you add it again.' }),
          el('div', { class: 'button-row' }, [
            ui.button('Remove', { class: 'danger' }, function () {
              Study.review.discard();
              Study.packs.remove(record.id).then(Study.app.redraw);
            }),
            ui.button('Cancel', {}, reset)
          ])
        ]);
      };
      var reset = function () {
        ui.clear(holder);
        holder.appendChild(ui.button('Remove pack', {}, ask));
      };
      reset();
      card.appendChild(holder);
    }
    return card;
  }

  /*
    A button that opens the device's file chooser. It is a <label> wrapped
    around a file input, which works on every phone without any script.
  */
  function fileButton(label, attrs, onFiles) {
    var input = el('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden' });
    if (attrs && attrs.multiple) input.multiple = true;
    input.addEventListener('change', function () {
      if (input.files && input.files.length) onFiles(input.files);
      input.value = '';
    });
    return el('label', { class: 'button' + (attrs && attrs.class ? ' ' + attrs.class : '') }, [label, input]);
  }

  function downloadBackup() {
    var text = JSON.stringify(Study.store.exportData(), null, 1);
    ui.saveFile('uk-law-study-backup-' + Study.dates.today() + '.json', 'application/json', text);
    Study.store.setSetting('lastBackup', Study.dates.today());
  }

  function restoreBackup(files) {
    ui.readBytes(files[0])
      .then(function (bytes) {
        var read = window.PackCheck.readBytes(bytes);
        return Study.store.importData(JSON.parse(read.text));
      })
      .then(function (counts) {
        Study.review.discard();
        ui.toast('Restored: ' + counts.added + ' added, ' + counts.updated + ' updated, ' + counts.kept + ' already newer here.');
        Study.app.redraw();
      })
      .catch(function (problem) {
        ui.toast(problem && /backup made by this app/.test(problem.message) ? problem.message : 'That file could not be read as a backup.');
      });
  }

  function settings() {
    var main = Study.app.main();
    Study.app.frame({ title: 'Settings' });
    var records = Study.packs.list();

    // 1. Packs.
    var check = Study.packs.lastCheck;
    var status = 'Looking for the published list.';
    if (check) {
      if (!check.reached) status = 'The published list could not be reached, so the stored packs are in use.';
      else if (check.updated.length) status = 'Updated from the published list: ' + check.updated.join(', ') + '.';
      else status = 'The stored packs match the published list.';
    }
    var failures = check ? check.failed : [];

    var addButton = fileButton('Add pack files', { multiple: true, class: 'primary' }, function (files) {
      Study.packs.addFiles(files).then(function (outcomes) {
        addResults = outcomes;
        Study.review.discard();
        Study.app.redraw();
      });
    });

    main.appendChild(el('div', { class: 'section stack' }, [
      el('h2', { text: 'Packs' }),
      el('p', { class: 'quiet', text: status }),
      failures.length ? el('div', { class: 'notice caution' }, [
        el('h3', { text: 'A published pack could not be used' }),
        el('ul', {}, failures.map(function (failure) {
          return el('li', { text: failure.file + ': ' + failure.errors.slice(0, 3).join('; ') });
        }))
      ]) : null,
      records.length
        ? el('ul', {}, records.map(packCard))
        : el('p', { text: 'No packs are loaded yet.' }),
      addResults.map(function (outcome) {
        if (outcome.errors.length) {
          return el('div', { class: 'notice caution' }, [
            el('h3', { text: outcome.name + ' was not added' }),
            el('ul', {}, outcome.errors.slice(0, 12).map(function (message) { return el('li', { text: message }); })),
            outcome.errors.length > 12 ? el('p', { text: 'And ' + (outcome.errors.length - 12) + ' more.' }) : null
          ]);
        }
        return el('div', { class: 'notice' }, [
          el('h3', { text: (outcome.replaced ? 'Updated: ' : 'Added: ') + outcome.title }),
          outcome.warnings.length ? el('ul', {}, outcome.warnings.slice(0, 8).map(function (message) { return el('li', { text: message }); })) : null,
          outcome.warnings.length > 8 ? el('p', { text: 'And ' + (outcome.warnings.length - 8) + ' more warnings.' }) : null
        ]);
      }),
      el('div', { class: 'button-row' }, [
        addButton,
        ui.button('Check for updates', {}, function () {
          ui.toast('Checking the published list.');
          Study.packs.refresh().then(function (report) {
            if (report.updated.length) Study.review.discard();
            Study.app.redraw();
          });
        })
      ]),
      el('p', { class: 'quiet', text: 'A pack is one .json file. Each file is checked before it is stored, and a file with errors is not stored.' })
    ]));

    // 2. The daily limit.
    var limit = el('input', { type: 'number', id: 'daily-limit', min: '0', max: '200', step: '1', inputmode: 'numeric' });
    limit.value = String(Study.store.setting('dailyLimit', 15));
    function setLimit(value) {
      var number = Math.max(0, Math.min(200, Math.round(Number(value)) || 0));
      limit.value = String(number);
      Study.store.setSetting('dailyLimit', number);
    }
    limit.addEventListener('change', function () { setLimit(limit.value); });
    main.appendChild(el('div', { class: 'section' }, [
      el('h2', { text: 'Study' }),
      el('label', { class: 'field-label', for: 'daily-limit', text: 'New items each day' }),
      el('div', { class: 'stepper' }, [
        ui.button('\u2212', { 'aria-label': 'Fewer' }, function () { setLimit(Number(limit.value) - 1); }),
        limit,
        ui.button('+', { 'aria-label': 'More' }, function () { setLimit(Number(limit.value) + 1); })
      ]),
      el('span', { class: 'field-help', text: 'A session serves everything that is due, then new items up to this limit.' })
    ]));

    // 3. The learner's own data.
    var storage;
    if (Study.store.mode !== 'indexeddb') {
      storage = el('div', { class: 'notice caution' }, [el('p', { text: 'This browser is not keeping data between visits (a private window does this). Progress will be lost when the page closes. Back up before you leave.' })]);
    } else if (Study.store.persisted === true) {
      storage = el('p', { class: 'quiet', text: 'The browser has agreed to keep this data until you remove it.' });
    } else {
      storage = el('p', { class: 'quiet', text: 'The browser may clear this data if the device runs short of space, or if the site is not opened for some weeks. Adding the app to the home screen and backing up now and then both protect it.' });
    }
    var lastBackup = Study.store.setting('lastBackup', null);
    var backupText = JSON.stringify(Study.store.exportData());
    var backupName = 'uk-law-study-backup-' + Study.dates.today() + '.json';
    var share = ui.shareable(backupName, 'application/json', backupText);

    var resetHolder = el('div', {});
    function resetIdle() {
      ui.clear(resetHolder);
      resetHolder.appendChild(ui.button('Reset study data', { class: 'danger' }, resetAsk));
    }
    function resetAsk() {
      ui.clear(resetHolder);
      ui.add(resetHolder, [
        el('div', { class: 'notice caution' }, [
          el('p', { text: 'This removes all progress, answer notes, flags, the daily log and settings from this device. Packs stay. It cannot be undone.' })
        ]),
        el('div', { class: 'button-row' }, [
          ui.button('Back up first', {}, downloadBackup),
          ui.button('Reset everything', { class: 'danger' }, function () {
            Study.review.discard();
            Study.store.resetPersonal().then(function () {
              ui.toast('Study data was reset.');
              Study.app.redraw();
            });
          }),
          ui.button('Cancel', {}, resetIdle)
        ])
      ]);
    }
    resetIdle();

    main.appendChild(el('div', { class: 'section stack' }, [
      el('h2', { text: 'Your data' }),
      el('p', { text: 'Progress, answer notes, flags, settings and the daily log are kept on this device only. Nothing is sent anywhere.' }),
      storage,
      el('div', { class: 'button-row' }, [
        ui.button('Back up', { class: 'primary' }, function () {
          downloadBackup();
          Study.app.redraw();
        }),
        share ? ui.button('Share backup', {}, function () {
          navigator.share({ files: [share], title: 'UK Tech Law Study backup' })
            .then(function () { Study.store.setSetting('lastBackup', Study.dates.today()); })
            .catch(function () { /* the share sheet was closed */ });
        }) : null,
        fileButton('Restore', {}, restoreBackup)
      ]),
      el('p', { class: 'quiet', text: (lastBackup ? 'Last backup: ' + Study.dates.long(lastBackup) + '. ' : 'No backup has been made on this device. ') +
        'A backup is one file. Restoring merges it with what is here and keeps whichever copy of each entry is newer.' }),
      resetHolder
    ]));

    // 4. About.
    var version = Study.app.version;
    main.appendChild(el('div', { class: 'section about' }, [
      el('h2', { text: 'About' }),
      el('p', { text: 'UK Tech Law Study' + (version ? ', version ' + version + '.' : '.') }),
      el('p', { text: 'This is a study aid and not legal advice.' }),
      el('p', { text: 'Contains public sector information licensed under the Open Government Licence v3.0.' }),
      el('p', { class: 'quiet', text: Study.app.offlineReady
        ? 'Ready to work offline. No account, no server and no tracking: the app makes no request to any other site.'
        : 'No account, no server and no tracking: the app makes no request to any other site. Offline use starts once the browser has stored the app, which needs a web address that begins with https or localhost.' })
    ]));
  }

  views.progress = progress;
  views.settings = settings;
})();
