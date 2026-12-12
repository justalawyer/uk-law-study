/*
  review.js: the review session. One item at a time.

  A session is a queue of item keys: everything that is due, then new items
  up to the daily limit. Each kind of item is answered in its own way:

    card       show the answer, then grade the recall: Again, Hard, Good, Easy
    mcq        tap an option. Right counts as Good and wrong as Again.
               "I guessed" turns a right answer into Hard.
    scenario   reveal the points as a checklist and tick those the answer
               covered. 80% or more is Good, 50 to 79% is Hard, less is Again.

  Again puts the item back into the queue, a few places on. Every grade is
  saved at once, so ending a session early loses nothing.

  This file also holds the Flag control, which the Library and Interview
  screens reuse.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var ui = Study.ui;
  var el = ui.el;

  var LABELS = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };

  var session = null;   // { queue, total, done, graded, counts, over, early }
  var pending = null;   // a grade that is decided but not yet recorded: { key, grade }

  function dailyLimit() {
    return Study.store.setting('dailyLimit', 15);
  }

  /*
    What a session would hold if it started now, for the chosen focus.
    The Today screen shows these numbers.
  */
  function outlook() {
    var today = Study.dates.today();
    var focus = Study.packs.focus();
    var entries = Study.packs.quizEntries(focus);
    var limit = dailyLimit();
    var allowance = Math.max(0, limit - Study.schedule.logFor(today).newItems);
    return {
      today: today,
      focus: focus,
      limit: limit,
      count: entries.length,
      plan: Study.schedule.plan(entries, Study.data.progress, today, allowance),
      nextDue: Study.schedule.nextDue(entries, Study.data.progress, today)
    };
  }

  // Starts a session. Returns false if there is nothing to review.
  function start() {
    var plan = outlook().plan;
    var keys = plan.due.concat(plan.fresh).map(function (entry) { return entry.key; });
    if (keys.length === 0) return false;
    session = {
      queue: keys,
      total: keys.length,
      done: 0,
      graded: 0,
      counts: { again: 0, hard: 0, good: 0, easy: 0 },
      over: false,
      early: false
    };
    pending = null;
    return true;
  }

  function active() {
    return !!(session && !session.over && session.queue.length > 0);
  }

  function remaining() {
    return session ? session.queue.length : 0;
  }

  function discard() {
    settle();
    session = null;
  }

  // Records a grade that was decided but not yet saved (for example when the session is left mid-item).
  function settle() {
    if (pending && session) record(pending.key, pending.grade);
    pending = null;
  }

  // Saves one grade: the new review state, today's log line, and the queue.
  function record(key, gradeName) {
    var today = Study.dates.today();
    var before = Study.data.progress.get(key) || null;
    var after = Study.schedule.grade(before, gradeName, today);
    after.key = key;
    Study.store.save('progress', after);
    Study.schedule.record(today, gradeName, !before);

    session.counts[gradeName] += 1;
    session.graded += 1;
    session.queue.shift();
    if (gradeName === 'again') {
      // Back into the queue, three places on (or at the end if fewer remain).
      session.queue.splice(Math.min(3, session.queue.length), 0, key);
    } else {
      session.done += 1;
    }
    pending = null;
  }

  function next() {
    window.scrollTo(0, 0);
    show();
  }

  function end() {
    settle();
    session.early = session.queue.length > 0;
    session.over = true;
    next();
  }

  // "soon", "1 day", "12 days", "4 mths"
  function span(days) {
    if (days === 0) return 'soon';
    if (days < 100) return days + (days === 1 ? ' day' : ' days');
    return Math.round(days / 30) + ' mths';
  }

  /* ---------- the screen ---------- */

  function show() {
    var main = ui.clear(Study.app.main());
    if (!session) {
      Study.app.go('#/today');
      return;
    }
    if (session.over || session.queue.length === 0) {
      summary(main);
      return;
    }

    var key = session.queue[0];
    var entry = Study.packs.find(key);
    if (!entry) {
      // The pack was removed while the session was open.
      session.queue.shift();
      session.total = Math.max(session.done + session.queue.length, 1);
      show();
      return;
    }

    Study.app.frame({
      title: 'Review',
      nav: false,
      ribbon: session.done / session.total,
      action: [
        el('span', { class: 'quiet figures', text: Math.min(session.done + 1, session.total) + ' of ' + session.total }),
        ui.button('End', { class: 'plain' }, end)
      ]
    });

    var item = entry.item;
    var article = el('article', { class: 'arrive' }, [
      el('div', { class: 'question' }, [ui.rich(item.q)]),
      el('p', { class: 'context', text: entry.pack.title + ', ' + entry.topic.title + '. Level ' + item.level + '.' })
    ]);
    var flag = flagControl(key);
    article.appendChild(flag);
    main.appendChild(article);

    // Each kind of item adds its own parts just above the Flag control.
    function place(node) {
      article.insertBefore(node, flag);
      return node;
    }

    if (item.type === 'mcq') showMcq(entry, place);
    else if (item.type === 'scenario') showScenario(entry, place);
    else showCard(entry, place, article);
  }

  function showCard(entry, place, article) {
    var revealed = false;
    function reveal() {
      if (revealed) return;
      revealed = true;
      place(el('div', { class: 'answer arrive' },
        [el('div', { class: 'prose' }, [ui.rich(entry.item.a)])].concat(ui.afterReveal(entry.item))));
      var state = Study.data.progress.get(entry.key) || null;
      Study.app.actions(Study.schedule.GRADES.map(function (gradeName) {
        return el('button', {
          type: 'button',
          class: 'button grade ' + gradeName,
          on: { click: function () { record(entry.key, gradeName); next(); } }
        }, [el('span', { text: LABELS[gradeName] }), el('small', { text: span(Study.schedule.preview(state, gradeName)) })]);
      }));
    }
    Study.app.actions([ui.button('Show answer', { class: 'primary large' }, reveal)]);
    // A tap on the question itself also shows the answer.
    article.querySelector('.question').addEventListener('click', reveal);
  }

  function showMcq(entry, place) {
    var item = entry.item;
    // The options are shown in the order the pack gives them, because a pack may
    // refer to an option by its place ("both of the above").
    var order = item.options.map(function (option, index) { return index; });
    var buttons = order.map(function (original, shown) {
      var letter = 'ABCDE'.charAt(shown);
      var node = el('button', { type: 'button', class: 'option', on: { click: function () { choose(original); } } }, [
        el('span', { class: 'option-letter', text: letter }),
        el('span', { class: 'option-text' }, [ui.phrase(item.options[original])])
      ]);
      return { node: node, original: original, letter: letter };
    });
    place(el('ol', { class: 'options' }, buttons.map(function (button) { return el('li', {}, [button.node]); })));
    Study.app.actions(null);

    function choose(original) {
      var right = original === item.answer;
      var rightLetter = '';
      buttons.forEach(function (button) {
        button.node.disabled = true;
        if (button.original === item.answer) {
          button.node.classList.add('right');
          button.node.appendChild(ui.icon('check'));
          rightLetter = button.letter;
        } else if (button.original === original) {
          button.node.classList.add('wrong');
          button.node.appendChild(ui.icon('cross'));
        }
      });

      pending = { key: entry.key, grade: right ? 'good' : 'again' };
      var result = el('p', { class: 'result ' + (right ? 'right' : 'wrong') });
      function describe() {
        if (!right) result.textContent = 'Not right: the answer is ' + rightLetter + '. This counts as Again, so the question will come back.';
        else if (pending.grade === 'hard') result.textContent = 'Correct, but guessed. This counts as Hard.';
        else result.textContent = 'Correct. This counts as Good.';
      }
      describe();
      place(el('div', { class: 'answer arrive' },
        [result, el('div', { class: 'prose' }, [ui.rich(item.explain)])].concat(ui.afterReveal(item))));

      var controls = [];
      if (right) {
        var guessed = ui.button('I guessed', { 'aria-pressed': 'false' }, function () {
          var on = guessed.getAttribute('aria-pressed') !== 'true';
          guessed.setAttribute('aria-pressed', on ? 'true' : 'false');
          pending.grade = on ? 'hard' : 'good';
          describe();
        });
        controls.push(guessed);
      }
      controls.push(ui.button('Next', { class: 'primary' }, function () { settle(); next(); }));
      Study.app.actions(controls);
    }
  }

  function showScenario(entry, place) {
    var item = entry.item;
    Study.app.actions([ui.button('Show the points', { class: 'primary large' }, reveal)]);

    function reveal() {
      var boxes = [];
      var list = el('ol', { class: 'points checklist' }, item.points.map(function (point) {
        var box = el('input', { type: 'checkbox', on: { change: tally } });
        boxes.push(box);
        return el('li', {}, [el('label', {}, [el('span', {}, [ui.phrase(point)]), box])]);
      }));
      var block = place(el('div', { class: 'answer arrive' }, [
        el('span', { class: 'block-label', text: 'Tick the points your answer covered' }),
        list
      ]));
      var done = ui.button('', { class: 'primary large' }, score);
      Study.app.actions([done]);
      tally();

      function ticked() {
        return boxes.filter(function (box) { return box.checked; }).length;
      }

      function tally() {
        done.textContent = 'Done: ' + ticked() + ' of ' + boxes.length + ' ticked';
      }

      function score() {
        var share = ticked() / boxes.length;
        var gradeName = share >= 0.8 ? 'good' : (share >= 0.5 ? 'hard' : 'again');
        boxes.forEach(function (box) { box.disabled = true; });
        list.classList.add('scored');
        pending = { key: entry.key, grade: gradeName };

        var rest = [el('p', {
          class: 'result ' + (gradeName === 'again' ? 'wrong' : 'right'),
          text: ticked() + ' of ' + boxes.length + ' points. This counts as ' + LABELS[gradeName] +
            (gradeName === 'again' ? ', so the scenario will come back.' : '.')
        })];
        if (item.a) {
          rest.push(el('div', {}, [
            el('span', { class: 'block-label', text: 'Model answer' }),
            el('div', { class: 'prose' }, [ui.rich(item.a)])
          ]));
        }
        ui.add(block, rest.concat(ui.afterReveal(item)));
        Study.app.actions([ui.button('Next', { class: 'primary large' }, function () { settle(); next(); })]);
      }
    }
  }

  function summary(main) {
    var counts = session.counts;
    var left = session.queue.length;
    Study.app.frame({ title: session.early ? 'Session ended' : 'Session complete' });
    main.appendChild(el('div', { class: 'stack arrive' }, [
      el('p', { class: 'prose', text: session.graded === 0
        ? 'Nothing was graded in this session.'
        : ui.count(session.done, 'item', 'items') + ' finished, from ' + ui.count(session.graded, 'answer', 'answers') + ' graded.' }),
      session.graded > 0 ? el('dl', { class: 'counts' }, Study.schedule.GRADES.map(function (gradeName) {
        return el('div', {}, [el('dt', { text: LABELS[gradeName] }), el('dd', { text: String(counts[gradeName]) })]);
      })) : null,
      left > 0 ? el('p', { class: 'quiet', text: ui.count(left, 'item was', 'items were') + ' left in the queue. Nothing is lost: what is due stays due.' }) : null
    ]));
    Study.app.actions([ui.button('Back to Today', { class: 'primary large' }, function () {
      session = null;
      Study.app.go('#/today');
    })]);
  }

  // Keyboard shortcuts, for use at a desk: space or Enter for the main button, 1 to 5 for grades or options.
  function key(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    var target = event.target;
    if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(target.tagName)) return;
    var number = '12345'.indexOf(event.key);
    if (event.key === ' ' || event.key === 'Enter') {
      var main = document.querySelector('#actions .button.primary');
      if (main) { event.preventDefault(); main.click(); }
    } else if (number !== -1) {
      var grades = document.querySelectorAll('#actions .grade');
      var options = document.querySelectorAll('#main .option:not([disabled])');
      var pick = grades.length ? grades[number] : options[number];
      if (pick) { event.preventDefault(); pick.click(); }
    }
  }

  /* ---------- the Flag control ---------- */

  /*
    Lets the learner flag an item, with an optional reason, and see or remove
    the flag. Removing a flag keeps a record that says "not flagged", so that
    a later Restore does not bring the flag back.
  */
  function flagControl(key) {
    var box = el('div', { class: 'flag-area' });

    function draw(editing) {
      ui.clear(box);
      var flag = Study.data.flags.get(key);
      var on = !!(flag && flag.flagged);

      if (editing) {
        var input = el('input', {
          type: 'text',
          maxlength: '200',
          placeholder: 'Reason (optional)',
          'aria-label': 'Reason for the flag (optional)',
          value: on ? flag.reason || '' : ''
        });
        ui.add(box, [
          input,
          el('div', { class: 'button-row' }, [
            ui.button('Save flag', { class: 'primary' }, function () {
              Study.store.save('flags', { key: key, flagged: true, reason: input.value.trim(), when: Study.dates.today() });
              draw(false);
            }),
            ui.button('Cancel', {}, function () { draw(false); })
          ])
        ]);
        input.focus();
      } else if (on) {
        ui.add(box, [
          el('p', { text: 'Flagged' + (flag.reason ? ': ' + flag.reason : '.') }),
          el('div', { class: 'button-row' }, [
            ui.button('Change reason', {}, function () { draw(true); }),
            ui.button('Remove flag', {}, function () {
              Study.store.save('flags', { key: key, flagged: false });
              draw(false);
            })
          ])
        ]);
      } else {
        var open = ui.button('Flag this item', { class: 'plain' }, function () { draw(true); });
        open.insertBefore(ui.icon('flag'), open.firstChild);
        box.appendChild(open);
      }
    }

    draw(false);
    return box;
  }

  Study.review = {
    outlook: outlook,
    start: start,
    active: active,
    remaining: remaining,
    discard: discard,
    settle: settle,
    show: show,
    key: key,
    flagControl: flagControl
  };
})();
