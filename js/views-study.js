/*
  views-study.js: the screens used for studying, apart from the review session.

    today()       what is due, what is new, the focus selector and the Start button
    library()     packs, then topics, then a topic's notes and items
    search()      a search across the text of every loaded pack
    interview()   interview questions, weakest first, and the practice view

  Each function draws one screen into the page's <main> element. The address
  after the # sign decides which is shown; app.js does the routing.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var ui = Study.ui;
  var el = ui.el;

  var TYPE_WORDS = { card: 'Card', mcq: 'Multiple choice', scenario: 'Scenario', interview: 'Interview question', note: 'Note' };

  // Builds an address such as #/library/deals/spa from its parts.
  function link() {
    return '#/' + Array.prototype.map.call(arguments, encodeURIComponent).join('/');
  }

  function emptyState(title, lines, buttons) {
    return el('div', { class: 'empty' }, [
      el('h2', { text: title }),
      lines.map(function (line) { return el('p', { text: line }); }),
      buttons && buttons.length ? el('div', { class: 'button-row' }, buttons) : null
    ]);
  }

  function noPacks() {
    return emptyState('No packs are loaded yet', [
      'Packs hold the questions. Public packs are fetched from this site whenever it can be reached, and are then kept on this device.',
      'A private pack is added by hand: open Settings and choose "Add pack files".'
    ], [
      ui.button('Check for packs', { class: 'primary' }, function () {
        Study.packs.refresh().then(function (report) {
          ui.toast(report.reached ? (report.updated.length ? 'Packs loaded.' : 'No packs are published yet.') : 'The published list could not be reached.');
          Study.app.redraw();
        });
      }),
      el('a', { class: 'button', href: '#/settings', text: 'Open Settings' })
    ]);
  }

  /* ---------- Today ---------- */

  function today() {
    var main = Study.app.main();
    Study.app.frame({ title: 'Today' });
    if (Study.packs.list().length === 0) {
      main.appendChild(noPacks());
      return;
    }

    var look = Study.review.outlook();
    var due = look.plan.due.length;
    var fresh = look.plan.fresh.length;
    var log = Study.schedule.logFor(look.today);
    var streak = Study.schedule.streak(look.today);

    // The focus selector: everything, a set, or a pack.
    var select = el('select', { id: 'focus' }, [el('option', { value: 'all', text: 'Everything' })]);
    var sets = Study.packs.sets();
    if (sets.length) {
      select.appendChild(el('optgroup', { label: 'Sets' }, sets.map(function (set) {
        return el('option', { value: 'set:' + set.id, text: set.title });
      })));
    }
    select.appendChild(el('optgroup', { label: 'Packs' }, Study.packs.list().map(function (record) {
      return el('option', { value: 'pack:' + record.id, text: record.pack.title });
    })));
    select.value = look.focus.kind === 'all' ? 'all' : look.focus.kind + ':' + look.focus.id;
    select.addEventListener('change', function () {
      var value = select.value;
      var cut = value.indexOf(':');
      Study.review.discard();
      Study.store.setSetting('focus', cut === -1 ? { kind: 'all' } : { kind: value.slice(0, cut), id: value.slice(cut + 1) });
      Study.app.redraw();
    });
    var chosenSet = look.focus.kind === 'set'
      ? sets.filter(function (set) { return set.id === look.focus.id; })[0] : null;

    // A few quiet lines that explain the numbers.
    var lines = [];
    if (look.count === 0) {
      lines.push('This focus holds nothing that is quizzed.');
    } else if (due === 0 && fresh === 0) {
      if (look.plan.unseen > 0) lines.push('Today\'s limit of ' + ui.count(look.limit, 'new item', 'new items') + ' is reached. The limit can be changed in Settings.');
      else if (look.nextDue) lines.push('Nothing is due. The next review falls on ' + Study.dates.long(look.nextDue) + '.');
      else lines.push('Nothing is due.');
    } else if (look.plan.unseen > fresh) {
      lines.push(ui.count(look.plan.unseen - fresh, 'more new item is', 'more new items are') + ' waiting. The daily limit is ' + look.limit + '.');
    }
    if (log.reviews > 0) lines.push('Reviewed today: ' + log.reviews + '.');
    if (streak > 0) lines.push('Streak: ' + ui.count(streak, 'day', 'days') + '.');

    ui.add(main, [
      el('p', { class: 'today-date', text: Study.dates.longWithDay(look.today) }),
      el('dl', { class: 'counts' }, [
        el('div', {}, [el('dt', { text: 'Due' }), el('dd', { text: String(due) })]),
        el('div', {}, [el('dt', { text: 'New' }), el('dd', { text: String(fresh) })])
      ]),
      el('div', { class: 'today-lines' }, lines.map(function (line) { return el('p', { text: line }); })),
      el('div', { class: 'section' }, [
        el('label', { class: 'field' }, [
          el('span', { class: 'field-label', text: 'Focus' }),
          select,
          chosenSet && chosenSet.note ? el('span', { class: 'field-help', text: chosenSet.note }) : null
        ])
      ])
    ]);

    // One large button, within reach of a thumb.
    var resume = Study.review.active();
    var start = ui.button(resume ? 'Resume session (' + Study.review.remaining() + ' left)' : 'Start', { class: 'primary large' }, function () {
      if (resume || Study.review.start()) Study.app.go('#/review');
    });
    if (!resume && due + fresh === 0) start.disabled = true;
    Study.app.actions([start]);
  }

  /* ---------- Library ---------- */

  function searchForm(query) {
    var input = el('input', {
      type: 'search',
      placeholder: 'Search all packs',
      'aria-label': 'Search all packs',
      value: query || '',
      autocomplete: 'off',
      autocapitalize: 'off',
      enterkeyhint: 'search'
    });
    return el('form', {
      class: 'search-form',
      role: 'search',
      on: {
        submit: function (event) {
          event.preventDefault();
          var text = input.value.trim();
          if (text) Study.app.go(link('search', text));
        }
      }
    }, [input, el('button', { type: 'submit', class: 'button', 'aria-label': 'Search' }, [ui.icon('search')])]);
  }

  function library(parts) {
    if (parts.length >= 3) return libraryTopic(parts[1], parts[2], parts.slice(3).join('/'));
    if (parts.length === 2) return libraryPack(parts[1]);

    var main = Study.app.main();
    Study.app.frame({ title: 'Library' });
    var records = Study.packs.list();
    if (records.length === 0) {
      main.appendChild(noPacks());
      return;
    }
    ui.add(main, [
      searchForm(''),
      el('div', { class: 'section' }, [
        el('ul', { class: 'rows' }, records.map(function (record) {
          return el('li', {}, [el('a', { class: 'row', href: link('library', record.id) }, [
            el('span', { class: 'row-main' }, [
              el('span', { class: 'row-title', text: record.pack.title }),
              el('span', { class: 'row-detail', text: record.pack.subtitle }),
              el('span', { class: 'row-detail', text: ui.count(record.pack.items.length, 'item', 'items') + '. Law stated as at ' + Study.dates.long(record.pack.asAt) + '.' })
            ]),
            ui.icon('chevron')
          ])]);
        }))
      ])
    ]);
  }

  function libraryPack(packId) {
    var main = Study.app.main();
    var record = Study.packs.get(packId);
    if (!record) return missing('That pack is not loaded.', '#/library');
    var pack = record.pack;
    Study.app.frame({ title: pack.title, back: '#/library' });
    ui.add(main, [
      el('p', { class: 'prose', text: pack.subtitle }),
      el('p', { class: 'context', text: 'Version ' + pack.version + '. Law stated as at ' + Study.dates.long(pack.asAt) + '.' }),
      el('div', { class: 'section' }, [
        el('ul', { class: 'rows' }, pack.topics.map(function (topic) {
          var size = pack.items.filter(function (item) { return item.topic === topic.id; }).length;
          return el('li', {}, [el('a', { class: 'row', href: link('library', pack.id, topic.id) }, [
            el('span', { class: 'row-main' }, [
              el('span', { class: 'row-title', text: topic.title }),
              topic.summary ? el('span', { class: 'row-detail', text: topic.summary }) : null,
              el('span', { class: 'row-detail', text: ui.count(size, 'item', 'items') + '.' })
            ]),
            ui.icon('chevron')
          ])]);
        }))
      ])
    ]);
  }

  // The answer side of any item, for reading in the Library.
  function itemBody(entry) {
    var item = entry.item;
    var body = [];
    if (item.type === 'card') {
      body.push(el('div', { class: 'prose' }, [ui.rich(item.a)]));
    } else if (item.type === 'mcq') {
      body.push(el('ol', { class: 'options' }, item.options.map(function (option, index) {
        var right = index === item.answer;
        return el('li', {}, [el('div', { class: 'option' + (right ? ' right' : '') }, [
          el('span', { class: 'option-letter', text: 'ABCDE'.charAt(index) }),
          el('span', { class: 'option-text' }, [ui.phrase(option)]),
          right ? ui.icon('check') : null
        ])]);
      })));
      body.push(el('div', { class: 'prose' }, [ui.rich(item.explain)]));
    } else {
      if (item.testing) {
        body.push(el('div', {}, [
          el('span', { class: 'block-label', text: 'What is being tested' }),
          el('div', { class: 'prose' }, [ui.rich(item.testing)])
        ]));
      }
      body.push(el('div', {}, [
        el('span', { class: 'block-label', text: item.type === 'scenario' ? 'Points a good answer spots' : 'Points to make' }),
        ui.points(item.points)
      ]));
      if (item.a) {
        body.push(el('div', {}, [
          el('span', { class: 'block-label', text: item.type === 'scenario' ? 'Model answer' : 'Outline answer' }),
          el('div', { class: 'prose' }, [ui.rich(item.a)])
        ]));
      }
    }
    body = body.concat(ui.afterReveal(item));

    // Where the item stands in the review cycle.
    if (Study.packs.QUIZ_TYPES.indexOf(item.type) !== -1) {
      var state = Study.data.progress.get(entry.key);
      body.push(el('p', { class: 'quiet', text: state
        ? 'Reviewed ' + ui.count(state.reps, 'time', 'times') + '. Next review on ' + Study.dates.long(state.due) + '.'
        : 'Not yet reviewed.' }));
    }
    if (item.type === 'interview') {
      body.push(el('a', { class: 'button', href: link('interview', entry.packId, item.id), text: 'Practise this question' }));
    }
    body.push(Study.review.flagControl(entry.key));
    return body;
  }

  function libraryTopic(packId, topicId, openItemId) {
    var main = Study.app.main();
    var record = Study.packs.get(packId);
    var topic = record && record.pack.topics.filter(function (candidate) { return candidate.id === topicId; })[0];
    if (!topic) return missing('That topic is not in the loaded packs.', '#/library');
    Study.app.frame({ title: topic.title, back: link('library', packId) });

    var entries = Study.packs.entries().filter(function (entry) {
      return entry.packId === packId && entry.item.topic === topicId;
    });
    var notes = entries.filter(function (entry) { return entry.item.type === 'note'; });
    var others = entries.filter(function (entry) { return entry.item.type !== 'note'; });

    // The notes first, as a reading view.
    notes.forEach(function (entry) {
      var item = entry.item;
      main.appendChild(el('section', { class: 'reading' }, [
        el('h2', {}, [ui.inline(item.q)]),
        ui.points(item.points),
        item.a ? el('div', { class: 'prose' }, [ui.rich(item.a)]) : null
      ].concat(ui.afterReveal(item))));
    });

    // Then every other item, closed until tapped.
    if (others.length) {
      var opened = null;
      main.appendChild(el('div', { class: 'section' }, [
        el('h2', { text: 'Items' }),
        el('ul', { class: 'item-list' }, others.map(function (entry) {
          var details = el('details', {}, [
            el('summary', {}, [
              el('span', {}, [
                el('span', { class: 'row-title plain' }, [ui.inline(entry.item.q)]),
                el('span', { class: 'type-word', text: TYPE_WORDS[entry.item.type] + '. Level ' + entry.item.level + '.' })
              ]),
              ui.icon('chevron')
            ]),
            el('div', { class: 'detail-body' }, itemBody(entry))
          ]);
          if (entry.item.id === openItemId) {
            details.open = true;
            opened = details;
          }
          return el('li', {}, [details]);
        }))
      ]));
      if (opened) setTimeout(function () { opened.scrollIntoView({ block: 'start' }); }, 0);
    }
  }

  function search(query) {
    var main = Study.app.main();
    Study.app.frame({ title: 'Search', back: '#/library' });
    var found = Study.packs.search(query);
    var shown = found.slice(0, 100);
    ui.add(main, [
      searchForm(query),
      el('p', { class: 'context', text: found.length === 0
        ? 'Nothing matches "' + query + '". Try fewer or shorter words.'
        : ui.count(found.length, 'item matches', 'items match') + ' "' + query + '".' +
          (found.length > shown.length ? ' The first ' + shown.length + ' are shown.' : '') }),
      shown.length ? el('ul', { class: 'rows' }, shown.map(function (entry) {
        return el('li', {}, [el('a', { class: 'row', href: link('library', entry.packId, entry.item.topic, entry.item.id) }, [
          el('span', { class: 'row-main' }, [
            el('span', { class: 'row-title plain' }, [ui.inline(entry.item.q)]),
            el('span', { class: 'row-detail', text: TYPE_WORDS[entry.item.type] + '. ' + entry.pack.title + ', ' + entry.topic.title + '.' })
          ]),
          ui.icon('chevron')
        ])]);
      })) : null
    ]);
  }

  function missing(message, back) {
    Study.app.frame({ title: 'Not found', back: back });
    Study.app.main().appendChild(emptyState('Not found', [message], [el('a', { class: 'button', href: back, text: 'Go back' })]));
  }

  /* ---------- Interview ---------- */

  var RATINGS = [
    { id: 'needs-work', label: 'Needs work', css: 'weak', rank: 0 },
    { id: 'fine', label: 'Fine', css: 'fine', rank: 2 },
    { id: 'strong', label: 'Strong', css: 'strong', rank: 3 }
  ];
  var sortByTopic = false;   // the list starts weakest first
  var timerHandle = null;

  function ratingOf(key) {
    var note = Study.data.notes.get(key);
    var id = note ? note.rating : null;
    return RATINGS.filter(function (rating) { return rating.id === id; })[0] || null;
  }

  // Weakest first: needs work, then not yet practised, then fine, then strong.
  function weakestFirst(entries) {
    return entries.map(function (entry, index) {
      var rating = ratingOf(entry.key);
      return { entry: entry, index: index, rank: rating ? rating.rank : 1 };
    }).sort(function (a, b) {
      return a.rank - b.rank || a.index - b.index;
    }).map(function (row) { return row.entry; });
  }

  function interviewOrder() {
    var entries = Study.packs.interviewEntries();
    return sortByTopic ? entries : weakestFirst(entries);
  }

  function interviewRow(entry) {
    var rating = ratingOf(entry.key);
    return el('li', {}, [el('a', { class: 'row', href: link('interview', entry.packId, entry.item.id) }, [
      el('span', { class: 'row-main' }, [
        el('span', { class: 'row-title plain' }, [ui.inline(entry.item.q)]),
        el('span', { class: 'row-detail' }, [
          el('span', { class: 'tag' + (rating ? ' ' + rating.css : ''), text: rating ? rating.label : 'Not practised' }),
          ' ' + (sortByTopic ? entry.topic.title : entry.pack.title + ', ' + entry.topic.title) + '.'
        ])
      ]),
      ui.icon('chevron')
    ])]);
  }

  function interview(parts) {
    if (parts.length >= 3) return practice(parts[1], parts.slice(2).join('/'));

    var main = Study.app.main();
    Study.app.frame({ title: 'Interview' });
    var entries = interviewOrder();
    if (entries.length === 0) {
      main.appendChild(Study.packs.list().length === 0 ? noPacks() : emptyState('No interview questions yet', [
        'The loaded packs hold no interview questions. They appear here when a pack that has them is added.'
      ]));
      return;
    }

    function sortButton(label, byTopic) {
      return ui.button(label, { 'aria-pressed': sortByTopic === byTopic ? 'true' : 'false' }, function () {
        sortByTopic = byTopic;
        Study.app.redraw();
      });
    }
    main.appendChild(el('div', { class: 'button-row fill', role: 'group', 'aria-label': 'Order' }, [
      sortButton('Weakest first', false),
      sortButton('By pack and topic', true)
    ]));

    if (!sortByTopic) {
      main.appendChild(el('div', { class: 'section' }, [el('ul', { class: 'rows' }, entries.map(interviewRow))]));
    } else {
      Study.packs.list().forEach(function (record) {
        var mine = entries.filter(function (entry) { return entry.packId === record.id; });
        if (mine.length === 0) return;
        main.appendChild(el('div', { class: 'section' }, [
          el('h2', { text: record.pack.title }),
          el('ul', { class: 'rows' }, mine.map(interviewRow))
        ]));
      });
    }
  }

  function practice(packId, itemId) {
    var main = Study.app.main();
    var key = packId + '/' + itemId;
    var entry = Study.packs.find(key);
    if (!entry || entry.item.type !== 'interview') return missing('That question is not in the loaded packs.', '#/interview');
    var item = entry.item;
    Study.app.frame({ title: 'Practice', back: '#/interview' });

    function saved() {
      return Study.data.notes.get(key) || { key: key, text: '', rating: null };
    }

    // The optional two-minute timer.
    var face = el('span', { class: 'timer-face', text: '2:00', 'aria-live': 'off' });
    var timerButton = ui.button('Start two-minute timer', {}, function () {
      if (timerHandle) stopTimer(); else startTimer();
    });
    timerButton.insertBefore(ui.icon('timer'), timerButton.firstChild);
    function label(text) {
      timerButton.lastChild.textContent = text;
    }
    function stopTimer() {
      clearInterval(timerHandle);
      timerHandle = null;
      label('Start two-minute timer');
    }
    function startTimer() {
      var ends = Date.now() + 120000;
      face.classList.remove('done');
      label('Stop timer');
      function tick() {
        var left = Math.max(0, Math.round((ends - Date.now()) / 1000));
        face.textContent = Math.floor(left / 60) + ':' + (left % 60 < 10 ? '0' : '') + (left % 60);
        if (left === 0) {
          stopTimer();
          face.classList.add('done');
          face.textContent = 'Time';
        }
      }
      tick();
      timerHandle = setInterval(tick, 250);
    }
    Study.app.onLeave(function () {
      if (timerHandle) clearInterval(timerHandle);
      timerHandle = null;
    });

    // What is being tested, the points and the outline stay hidden until asked for.
    var reveal = ui.button('Show what is being tested and the points', {}, function () {
      var blocks = [];
      if (item.testing) {
        blocks.push(el('div', {}, [
          el('span', { class: 'block-label', text: 'What is being tested' }),
          el('div', { class: 'prose' }, [ui.rich(item.testing)])
        ]));
      }
      blocks.push(el('div', {}, [el('span', { class: 'block-label', text: 'Points to make' }), ui.points(item.points)]));
      if (item.a) {
        blocks.push(el('div', {}, [
          el('span', { class: 'block-label', text: 'Outline answer' }),
          el('div', { class: 'prose' }, [ui.rich(item.a)])
        ]));
      }
      reveal.parentNode.replaceChild(el('div', { class: 'answer arrive' }, blocks.concat(ui.afterReveal(item))), reveal);
    });

    // The learner's own notes, saved as they are typed.
    var box = el('textarea', { id: 'own-notes', placeholder: 'Your own answer, in note form' });
    box.value = saved().text || '';
    var saveTimer = null;
    function saveNotes() {
      clearTimeout(saveTimer);
      var note = saved();
      if ((note.text || '') === box.value) return;
      note.text = box.value;
      Study.store.save('notes', note);
    }
    box.addEventListener('input', function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNotes, 400);
    });
    box.addEventListener('blur', saveNotes);
    Study.app.onLeave(saveNotes);

    // Previous and next follow the order of the list.
    var order = interviewOrder();
    var place = order.map(function (candidate) { return candidate.key; }).indexOf(key);
    var previous = place > 0 ? order[place - 1] : null;
    var following = place !== -1 && place < order.length - 1 ? order[place + 1] : null;

    ui.add(main, [
      el('div', { class: 'question' }, [ui.rich(item.q)]),
      el('p', { class: 'context', text: entry.pack.title + ', ' + entry.topic.title + '. Level ' + item.level + '.' }),
      el('div', { class: 'timer' }, [timerButton, face]),
      el('div', { class: 'section' }, [reveal]),
      el('div', { class: 'section' }, [
        el('label', { class: 'field', for: 'own-notes' }, [el('span', { class: 'field-label', text: 'Your answer notes' })]),
        box,
        el('span', { class: 'field-help', text: 'Saved on this device only.' })
      ]),
      Study.review.flagControl(key),
      el('div', { class: 'walk' }, [
        previous ? el('a', { class: 'button', href: link('interview', previous.packId, previous.item.id), text: 'Previous' }) : el('span'),
        following ? el('a', { class: 'button', href: link('interview', following.packId, following.item.id), text: 'Next question' }) : el('span')
      ])
    ]);

    // The self-rating sits where a thumb reaches it. Tapping the current rating clears it.
    function drawRatings() {
      var current = saved().rating;
      Study.app.actions(RATINGS.map(function (rating) {
        return ui.button(rating.label, { 'aria-pressed': current === rating.id ? 'true' : 'false' }, function () {
          saveNotes();
          var note = saved();
          note.rating = current === rating.id ? null : rating.id;
          note.rated = Study.dates.today();
          Study.store.save('notes', note);
          drawRatings();
        });
      }));
    }
    drawRatings();
  }

  Study.views = Study.views || {};
  Study.views.today = today;
  Study.views.library = library;
  Study.views.search = search;
  Study.views.interview = interview;
  Study.views.link = link;
  Study.views.emptyState = emptyState;
  Study.views.noPacks = noPacks;
  Study.views.TYPE_WORDS = TYPE_WORDS;
})();
