/*
  schedule.js: decides when each item comes back, and builds a session.

  There are three parts:
    Study.dates      small helpers for dates written YYYY-MM-DD
    grade()          the scheduling rule itself, in one function
    the session and daily log helpers that the Today and Review screens use

  A review state is a small record kept for each item once it has been seen:
    interval   days until the next review (0 means "again in this session")
    ease       how fast the interval grows (starts at 2.3, never below 1.3)
    due        the date of the next review
    reps       how many times the item has been graded
    lapses     how many times it was graded Again
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function pad(number) {
    return (number < 10 ? '0' : '') + number;
  }

  var dates = {
    // Today's date on this device, written YYYY-MM-DD.
    today: function () {
      var now = new Date();
      return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    },
    parse: function (text) {
      var parts = text.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    },
    addDays: function (text, days) {
      var date = dates.parse(text);
      date.setDate(date.getDate() + days);
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    },
    // "13 December 2026"
    long: function (text) {
      if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return String(text);
      var date = dates.parse(text);
      return date.getDate() + ' ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear();
    },
    // "Sunday 13 December 2026"
    longWithDay: function (text) {
      return WEEKDAYS[dates.parse(text).getDay()] + ' ' + dates.long(text);
    }
  };

  var START_EASE = 2.3;   // ease of an item that has never been graded
  var LOWEST_EASE = 1.3;  // ease never falls below this
  var KNOWN_AT = 21;      // an item counts as "known" once its interval reaches this many days

  var GRADES = ['again', 'hard', 'good', 'easy'];

  /*
    THE SCHEDULING RULE.

    grade(state, grade, today) returns the new review state.
      state   the item's current review state, or null if it has never been graded
      grade   'again', 'hard', 'good' or 'easy'
      today   today's date, YYYY-MM-DD

    An item with no interval yet (never graded, or just sent back by Again):
      Again   comes back later in this session
      Hard    1 day
      Good    2 days
      Easy    4 days

    An item that already has an interval:
      Again   the interval is reset and the item comes back in this session;
              ease goes down by 0.2, but never below 1.3
      Hard    interval x 1.2; ease goes down by 0.15
      Good    interval x ease
      Easy    interval x ease x 1.3; ease goes up by 0.15

    A grown interval is rounded to whole days and always moves at least one
    day further out than before.
  */
  function grade(state, gradeName, today) {
    var interval = state && state.interval > 0 ? state.interval : 0;
    var ease = state && state.ease ? state.ease : START_EASE;
    var next;

    if (interval === 0) {
      if (gradeName === 'again') next = 0;
      else if (gradeName === 'hard') next = 1;
      else if (gradeName === 'good') next = 2;
      else next = 4;
    } else if (gradeName === 'again') {
      next = 0;
      ease = Math.max(LOWEST_EASE, ease - 0.2);
    } else if (gradeName === 'hard') {
      next = Math.max(interval + 1, Math.round(interval * 1.2));
      ease = Math.max(LOWEST_EASE, ease - 0.15);
    } else if (gradeName === 'good') {
      next = Math.max(interval + 1, Math.round(interval * ease));
    } else {
      next = Math.max(interval + 1, Math.round(interval * ease * 1.3));
      ease = ease + 0.15;
    }

    return {
      interval: next,
      ease: Math.round(ease * 100) / 100,
      due: dates.addDays(today, next),
      reps: (state ? state.reps || 0 : 0) + 1,
      lapses: (state ? state.lapses || 0 : 0) + (gradeName === 'again' ? 1 : 0),
      last: today,
      lastGrade: gradeName
    };
  }

  // The interval a grade would give, for the labels on the grade buttons.
  function preview(state, gradeName) {
    return grade(state, gradeName, '2000-01-01').interval;
  }

  // 'new' (never graded), 'learning' (interval under 21 days) or 'known'.
  function stage(state) {
    if (!state) return 'new';
    return state.interval >= KNOWN_AT ? 'known' : 'learning';
  }

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var held = list[i];
      list[i] = list[j];
      list[j] = held;
    }
    return list;
  }

  /*
    Sorts the items of the chosen focus into what is due and what is new.
      entries        [{ key, item, ... }] : the quizzable items in focus
      progress       Map of key -> review state
      today          YYYY-MM-DD
      newAllowance   how many new items may still be started today
    Returns { due, fresh, unseen }: due items in mixed order, then the new
    items that fit the allowance (level 1 first, mixed within each level),
    and the count of all unseen items.
  */
  function plan(entries, progress, today, newAllowance) {
    var due = [];
    var unseen = [];
    entries.forEach(function (entry) {
      var state = progress.get(entry.key);
      if (!state) unseen.push(entry);
      else if (state.due <= today) due.push(entry);
    });
    shuffle(due);
    shuffle(unseen);
    unseen.sort(function (a, b) { return a.item.level - b.item.level; });
    return { due: due, fresh: unseen.slice(0, Math.max(0, newAllowance)), unseen: unseen.length };
  }

  // The earliest date on which something in focus next falls due, or null.
  function nextDue(entries, progress, today) {
    var earliest = null;
    entries.forEach(function (entry) {
      var state = progress.get(entry.key);
      if (state && state.due > today && (!earliest || state.due < earliest)) earliest = state.due;
    });
    return earliest;
  }

  /* ---------- the daily log ---------- */

  function logFor(date) {
    return Study.data.log.get(date) ||
      { date: date, reviews: 0, newItems: 0, again: 0, hard: 0, good: 0, easy: 0 };
  }

  // Records one graded review in today's line of the log.
  function record(today, gradeName, wasNew) {
    var line = logFor(today);
    line.reviews += 1;
    line[gradeName] = (line[gradeName] || 0) + 1;
    if (wasNew) line.newItems += 1;
    return Study.store.save('log', line);
  }

  // How many days in a row, ending today or yesterday, had at least one review.
  function streak(today) {
    var day = logFor(today).reviews > 0 ? today : dates.addDays(today, -1);
    var count = 0;
    while (logFor(day).reviews > 0) {
      count += 1;
      day = dates.addDays(day, -1);
    }
    return count;
  }

  Study.dates = dates;
  Study.schedule = {
    GRADES: GRADES,
    KNOWN_AT: KNOWN_AT,
    grade: grade,
    preview: preview,
    stage: stage,
    shuffle: shuffle,
    plan: plan,
    nextDue: nextDue,
    logFor: logFor,
    record: record,
    streak: streak
  };
})();
