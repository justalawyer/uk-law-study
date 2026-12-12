/*
  validate.js: checks that a pack follows the pack format in docs/PACK-FORMAT.md.

  One file, two users. The app loads it in the browser to check a pack before
  it is stored, including a pack that is added by hand. tools/check-packs.mjs
  loads the same file in Node. Because of that, nothing here may use features
  that exist only in the browser or only in Node.

  The entry points are listed at the bottom: readBytes, validate, checkFile
  and summarise. Each returns plain lists of messages. An error means the pack
  must not be used. A warning means the pack can be used but should be tidied.
*/
(function (root) {
  'use strict';

  var FORMAT = 1;
  var TYPES = ['card', 'mcq', 'scenario', 'interview', 'note'];
  var KINDS = ['primary', 'official', 'secondary'];
  var STATUSES = ['verified', 'unverified'];
  var AUDIENCES = ['public', 'private'];
  var RESERVED_TAGS = ['nz-contrast', 'live', 'cippe', 'deal-support'];

  // Soft limits, counted in words. Going over gives a warning, not an error.
  var WORD_LIMITS = {
    cardAnswer: 70,
    mcqExplain: 60,
    scenarioPoint: 30,
    interviewPoint: 30,
    notePoint: 45
  };

  // How many options or points each type may have: [fewest, most].
  var COUNTS = {
    mcq: [3, 5],
    scenario: [3, 8],
    interview: [2, 8],
    note: [1, 8]
  };

  var PACK_FIELDS = ['format', 'id', 'title', 'subtitle', 'audience', 'version', 'asAt', 'topics', 'items', 'sets'];
  var COMMON_ITEM_FIELDS = ['id', 'type', 'topic', 'level', 'q', 'sources', 'check', 'tags', 'nz', 'tip', 'asAt'];
  var TYPE_FIELDS = {
    card: ['a'],
    mcq: ['options', 'answer', 'explain'],
    scenario: ['points', 'a'],
    interview: ['points', 'testing', 'a'],
    note: ['points', 'a']
  };

  // Strings under these keys are identifiers, dates or addresses, not prose,
  // so the prose checks (HTML, links, tables, contractions) skip them.
  var NOT_PROSE = ['id', 'type', 'topic', 'kind', 'status', 'on', 'asAt', 'version', 'audience', 'pack', 'url', 'tags', 'topics'];

  var ID_PATTERN = /^[a-z0-9-]+$/;
  var DASHES = /[\u2012\u2013\u2014\u2015]/;   // figure dash, en dash, em dash, horizontal bar
  var HTML_TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/;
  var HTML_ENTITY = /&(?:#\d+|#x[0-9a-fA-F]+|amp|lt|gt|quot|apos|nbsp|ndash|mdash|hellip|copy|reg|trade|lsquo|rsquo|ldquo|rdquo|pound|euro|sect);/;
  var MARKDOWN_LINK = /\[[^\]]*\]\([^)]*\)/;
  var BARE_URL = /(?:https?:\/\/|\bwww\.)\S+/i;
  var TABLE_ROW = /(?:^|\n)[ \t]*\|.*\|[ \t]*(?:\n|$)/;
  var TABLE_RULE = /(?:^|\n)[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|/;
  var CONTRACTION = /\b(?:[A-Za-z]+n['\u2019]t|[A-Za-z]+['\u2019](?:ve|ll|re|m|d)|(?:it|that|there|here|what|who|where|how|when|he|she|let)['\u2019]s)\b/i;

  /* ---------- small helpers ---------- */

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isText(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  // True for a real calendar date written YYYY-MM-DD.
  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split('-').map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
  }

  // A version is a date written with dots, such as 2026.12.13. A second change
  // on the same day may add a counter: 2026.12.13.2.
  function isVersion(value) {
    if (typeof value !== 'string') return false;
    var match = /^(\d{4})\.(\d{2})\.(\d{2})(?:\.\d+)?$/.exec(value);
    return !!match && isDate(match[1] + '-' + match[2] + '-' + match[3]);
  }

  function isHttpsUrl(value) {
    return typeof value === 'string' && /^https:\/\/[^\s\/?#]+\.[^\s\/?#]+(?:[\/?#]\S*)?$/.test(value);
  }

  function wordCount(text) {
    var words = String(text).replace(/\*\*/g, '').trim().split(/\s+/);
    return words[0] === '' ? 0 : words.length;
  }

  function oneOf(list) {
    return list.join(', ');
  }

  function label(kind, thing, index) {
    if (isObject(thing) && typeof thing.id === 'string' && thing.id) return kind + ' "' + thing.id + '"';
    return kind + ' number ' + (index + 1);
  }

  /* ---------- checks on every string in the pack ---------- */

  // Walks the whole pack and calls visit(text, where, key) for every string.
  function walkStrings(value, where, key, visit) {
    if (typeof value === 'string') {
      visit(value, where, key);
    } else if (Array.isArray(value)) {
      value.forEach(function (entry, index) {
        var inner = where;
        if (key === 'items') inner = label('item', entry, index);
        else if (key === 'topics' && isObject(entry)) inner = label('topic', entry, index);
        else if (key === 'sets') inner = label('set', entry, index);
        else inner = where + ' ' + key + ' ' + (index + 1);
        walkStrings(entry, inner, key, visit);
      });
    } else if (isObject(value)) {
      Object.keys(value).forEach(function (childKey) {
        var child = value[childKey];
        var inner = (typeof child === 'string') ? where + ' field ' + childKey : where;
        if (isObject(child)) inner = where + ' ' + childKey;
        walkStrings(child, inner, childKey, visit);
      });
    }
  }

  function checkAllStrings(pack, errors, warnings) {
    walkStrings(pack, 'pack', '', function (text, where, key) {
      if (DASHES.test(text)) {
        errors.push(where + ': contains an em dash or en dash; use a comma, a colon, "to" or a hyphen');
      }
      if (NOT_PROSE.indexOf(key) !== -1) return;
      if (HTML_TAG.test(text) || HTML_ENTITY.test(text)) {
        errors.push(where + ': contains HTML; pack text is plain text');
      }
      if (MARKDOWN_LINK.test(text) || BARE_URL.test(text)) {
        errors.push(where + ': contains a link; put web addresses in sources, not in text');
      }
      if (TABLE_ROW.test(text) || TABLE_RULE.test(text)) {
        errors.push(where + ': contains a table; tables are not allowed in text');
      }
      if (CONTRACTION.test(text)) {
        warnings.push(where + ': contains a contraction ("' + CONTRACTION.exec(text)[0] + '")');
      }
      if ((text.match(/\*\*/g) || []).length % 2 === 1) {
        warnings.push(where + ': has an unmatched ** bold marker');
      }
    });
  }

  /* ---------- structure checks ---------- */

  function checkSources(sources, where, errors) {
    if (!Array.isArray(sources)) {
      errors.push(where + ': sources must be a list');
      return;
    }
    sources.forEach(function (source, index) {
      var at = where + ' source ' + (index + 1);
      if (!isObject(source)) {
        errors.push(at + ': must be an object with cite, url and kind');
        return;
      }
      if (!isText(source.cite)) errors.push(at + ': cite is missing');
      if (!isHttpsUrl(source.url)) errors.push(at + ': url must be a full https address');
      if (KINDS.indexOf(source.kind) === -1) errors.push(at + ': kind must be one of ' + oneOf(KINDS));
    });
  }

  function checkCheck(check, where, errors) {
    if (!isObject(check)) {
      errors.push(where + ': check must be an object with status and on');
      return;
    }
    if (STATUSES.indexOf(check.status) === -1) errors.push(where + ': check status must be verified or unverified');
    if (!isDate(check.on)) errors.push(where + ': check on must be a date written YYYY-MM-DD');
    if (check.note !== undefined && !isText(check.note)) errors.push(where + ': check note must be text');
    if (check.status === 'unverified' && !isText(check.note)) {
      errors.push(where + ': an unverified item needs a check note saying why');
    }
  }

  function checkList(list, name, range, where, errors) {
    if (!Array.isArray(list)) {
      errors.push(where + ': ' + name + ' must be a list');
      return false;
    }
    if (list.length < range[0] || list.length > range[1]) {
      errors.push(where + ': ' + name + ' must have ' + range[0] + ' to ' + range[1] + ' entries, found ' + list.length);
    }
    var allText = true;
    list.forEach(function (entry, index) {
      if (!isText(entry)) {
        errors.push(where + ': ' + name + ' entry ' + (index + 1) + ' must be text');
        allText = false;
      }
    });
    return allText;
  }

  function warnLength(text, limit, what, where, warnings) {
    if (typeof text !== 'string') return;
    var words = wordCount(text);
    if (words > limit) warnings.push(where + ': ' + what + ' has ' + words + ' words (limit ' + limit + ')');
  }

  function checkItem(item, index, topicIds, seenIds, errors, warnings) {
    var where = label('item', item, index);
    if (!isObject(item)) {
      errors.push(where + ': must be an object');
      return;
    }

    if (!isText(item.id)) {
      errors.push(where + ': id is missing');
    } else if (item.id !== item.id.trim()) {
      errors.push(where + ': id must not start or end with a space');
    } else if (seenIds[item.id]) {
      errors.push(where + ': id is used more than once in this pack');
    } else {
      seenIds[item.id] = true;
    }

    var type = item.type;
    if (TYPES.indexOf(type) === -1) {
      errors.push(where + ': type must be one of ' + oneOf(TYPES));
      type = null;
    }
    if (!isText(item.topic)) errors.push(where + ': topic is missing');
    else if (!topicIds[item.topic]) errors.push(where + ': topic "' + item.topic + '" is not in the topics list');
    if ([1, 2, 3].indexOf(item.level) === -1) errors.push(where + ': level must be 1, 2 or 3');
    if (!isText(item.q)) errors.push(where + ': q is missing');

    // Sources and check are required for every type except interview.
    var needsProof = type !== null && type !== 'interview';
    if (item.sources === undefined) {
      if (needsProof) errors.push(where + ': sources is required for type ' + type);
    } else {
      checkSources(item.sources, where, errors);
      if (needsProof && Array.isArray(item.sources) && item.sources.length === 0) {
        errors.push(where + ': sources must list at least one source');
      }
    }
    if (item.check === undefined) {
      if (needsProof) errors.push(where + ': check is required for type ' + type);
    } else {
      checkCheck(item.check, where, errors);
      if (isObject(item.check) && item.check.status === 'verified' &&
          !(Array.isArray(item.sources) && item.sources.length > 0)) {
        errors.push(where + ': a verified item must cite the source it was checked against');
      }
    }

    // Optional fields shared by every type.
    if (item.tags !== undefined) {
      if (!Array.isArray(item.tags)) {
        errors.push(where + ': tags must be a list');
      } else {
        item.tags.forEach(function (tag) {
          if (typeof tag !== 'string' || !ID_PATTERN.test(tag)) {
            errors.push(where + ': each tag must use lower case letters, digits and hyphens only');
          }
        });
      }
    }
    ['nz', 'tip'].forEach(function (field) {
      if (item[field] !== undefined && !isText(item[field])) errors.push(where + ': ' + field + ' must be text');
    });
    if (item.asAt !== undefined && !isDate(item.asAt)) errors.push(where + ': asAt must be a date written YYYY-MM-DD');
    if (Array.isArray(item.tags) && item.tags.indexOf('live') !== -1 && !isDate(item.asAt)) {
      errors.push(where + ': an item tagged live needs its own asAt date');
    }

    // Fields that depend on the type.
    if (type === 'card') {
      if (!isText(item.a)) errors.push(where + ': a card needs an answer in a');
      warnLength(item.a, WORD_LIMITS.cardAnswer, 'the answer', where, warnings);
    }
    if (type === 'mcq') {
      var optionsOk = checkList(item.options, 'options', COUNTS.mcq, where, errors);
      if (typeof item.answer !== 'number' || item.answer % 1 !== 0) {
        errors.push(where + ': answer must be a whole number, counting the first option as 0');
      } else if (Array.isArray(item.options) && (item.answer < 0 || item.answer >= item.options.length)) {
        errors.push(where + ': answer does not point at one of the options');
      }
      if (optionsOk && Array.isArray(item.options)) {
        var seenOptions = {};
        item.options.forEach(function (option) {
          if (seenOptions[option.trim()]) errors.push(where + ': two options are the same');
          seenOptions[option.trim()] = true;
        });
      }
      if (!isText(item.explain)) errors.push(where + ': an mcq needs an explanation in explain');
      warnLength(item.explain, WORD_LIMITS.mcqExplain, 'the explanation', where, warnings);
    }
    if (type === 'scenario' || type === 'interview' || type === 'note') {
      var pointsOk = checkList(item.points, 'points', COUNTS[type], where, errors);
      if (pointsOk && Array.isArray(item.points)) {
        var limit = type === 'note' ? WORD_LIMITS.notePoint
          : (type === 'scenario' ? WORD_LIMITS.scenarioPoint : WORD_LIMITS.interviewPoint);
        item.points.forEach(function (point, pointIndex) {
          warnLength(point, limit, 'point ' + (pointIndex + 1), where, warnings);
        });
      }
      if (item.a !== undefined && !isText(item.a)) errors.push(where + ': a must be text');
    }
    if (type === 'interview' && item.testing !== undefined && !isText(item.testing)) {
      errors.push(where + ': testing must be text');
    }

    // Fields that this type does not use are reported, because a misspelt
    // field name would otherwise be ignored in silence.
    if (type !== null) {
      var known = COMMON_ITEM_FIELDS.concat(TYPE_FIELDS[type]);
      Object.keys(item).forEach(function (field) {
        if (known.indexOf(field) === -1) {
          warnings.push(where + ': field "' + field + '" is not used by type ' + type + ' and will be ignored');
        }
      });
    }
  }

  function checkSet(set, index, pack, topicIds, seenIds, errors) {
    var where = label('set', set, index);
    if (!isObject(set)) {
      errors.push(where + ': must be an object');
      return;
    }
    if (!isText(set.id)) errors.push(where + ': id is missing');
    else if (seenIds[set.id]) errors.push(where + ': id is used by more than one set in this pack');
    else seenIds[set.id] = true;
    if (!isText(set.title)) errors.push(where + ': title is missing');
    if (set.note !== undefined && !isText(set.note)) errors.push(where + ': note must be text');
    if (!Array.isArray(set.include) || set.include.length === 0) {
      errors.push(where + ': include must list at least one entry');
      return;
    }
    set.include.forEach(function (entry, entryIndex) {
      var at = where + ' include ' + (entryIndex + 1);
      if (!isObject(entry)) {
        errors.push(at + ': must be an object with a pack');
        return;
      }
      if (typeof entry.pack !== 'string' || !ID_PATTERN.test(entry.pack)) {
        errors.push(at + ': pack must be a pack id');
      }
      ['topics', 'tags'].forEach(function (field) {
        if (entry[field] === undefined) return;
        if (!Array.isArray(entry[field]) || entry[field].length === 0 || !entry[field].every(isText)) {
          errors.push(at + ': ' + field + ' must be a list of at least one id');
        }
      });
      if (entry.levelMax !== undefined && [1, 2, 3].indexOf(entry.levelMax) === -1) {
        errors.push(at + ': levelMax must be 1, 2 or 3');
      }
      if (entry.pack === pack.id && Array.isArray(entry.topics)) {
        entry.topics.forEach(function (topicId) {
          if (typeof topicId === 'string' && !topicIds[topicId]) {
            errors.push(at + ': topic "' + topicId + '" is not in this pack');
          }
        });
      }
    });
  }

  /*
    validate(pack, options) checks a pack that has already been read from JSON.
    options.fileName: the name of the file the pack came from, if known.
    options.fileNameIsWarning: report a file name that differs from the id as a
    warning instead of an error (the app does this for packs added by hand,
    because a phone may rename a downloaded file).
    Returns { errors: [text], warnings: [text] }.
  */
  function validate(pack, options) {
    options = options || {};
    var errors = [];
    var warnings = [];

    if (!isObject(pack)) {
      return { errors: ['pack: the file must hold one JSON object'], warnings: warnings };
    }

    if (pack.format !== FORMAT) errors.push('pack: format must be the number ' + FORMAT);
    if (typeof pack.id !== 'string' || !ID_PATTERN.test(pack.id)) {
      errors.push('pack: id must use lower case letters, digits and hyphens only');
    } else if (options.fileName && options.fileName !== pack.id + '.json') {
      var message = 'pack: the file is named ' + options.fileName + ' but the id is "' + pack.id +
        '"; the file should be named ' + pack.id + '.json';
      if (options.fileNameIsWarning) warnings.push(message); else errors.push(message);
    }
    if (!isText(pack.title)) errors.push('pack: title is missing');
    if (!isText(pack.subtitle)) errors.push('pack: subtitle is missing');
    if (AUDIENCES.indexOf(pack.audience) === -1) errors.push('pack: audience must be public or private');
    if (!isVersion(pack.version)) errors.push('pack: version must be a date written with dots, such as 2026.12.13');
    if (!isDate(pack.asAt)) errors.push('pack: asAt must be a date written YYYY-MM-DD');
    Object.keys(pack).forEach(function (field) {
      if (PACK_FIELDS.indexOf(field) === -1) warnings.push('pack: field "' + field + '" is not part of the format and will be ignored');
    });

    var topicIds = {};
    if (!Array.isArray(pack.topics) || pack.topics.length === 0) {
      errors.push('pack: topics must list at least one topic');
    } else {
      pack.topics.forEach(function (topic, index) {
        var where = label('topic', topic, index);
        if (!isObject(topic)) {
          errors.push(where + ': must be an object with id and title');
          return;
        }
        if (!isText(topic.id)) errors.push(where + ': id is missing');
        else if (topicIds[topic.id]) errors.push(where + ': id is used by more than one topic');
        else topicIds[topic.id] = true;
        if (!isText(topic.title)) errors.push(where + ': title is missing');
        if (topic.summary !== undefined && !isText(topic.summary)) errors.push(where + ': summary must be text');
      });
    }

    if (!Array.isArray(pack.items) || pack.items.length === 0) {
      errors.push('pack: items must list at least one item');
    } else {
      var seenItemIds = {};
      pack.items.forEach(function (item, index) {
        checkItem(item, index, topicIds, seenItemIds, errors, warnings);
      });
    }

    if (pack.sets !== undefined) {
      if (!Array.isArray(pack.sets)) {
        errors.push('pack: sets must be a list');
      } else {
        var seenSetIds = {};
        pack.sets.forEach(function (set, index) {
          checkSet(set, index, pack, topicIds, seenSetIds, errors);
        });
      }
    }

    checkAllStrings(pack, errors, warnings);
    return { errors: errors, warnings: warnings };
  }

  /*
    readBytes(bytes) turns the raw bytes of a file into text, and reports a
    byte-order mark or bytes that are not UTF-8. bytes is a Uint8Array (a Node
    Buffer is one too). Returns { text, errors }.
  */
  function readBytes(bytes) {
    var errors = [];
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      errors.push('file: starts with a byte-order mark; save it as UTF-8 without one');
      bytes = bytes.subarray(3);
    } else if (bytes.length >= 2 && ((bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF))) {
      errors.push('file: is saved as UTF-16; save it as UTF-8');
      return { text: '', errors: errors };
    }
    var text = '';
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (problem) {
      errors.push('file: is not valid UTF-8 text');
    }
    return { text: text, errors: errors };
  }

  /*
    checkFile(bytes, fileName, options) does everything for one file: reads the
    bytes, parses the JSON and validates the pack.
    Returns { pack, errors, warnings }. pack is null if the JSON cannot be read.
  */
  function checkFile(bytes, fileName, options) {
    options = options || {};
    var read = readBytes(bytes);
    var pack = null;
    if (read.text === '' && read.errors.length) {
      return { pack: null, errors: read.errors, warnings: [] };
    }
    try {
      pack = JSON.parse(read.text);
    } catch (problem) {
      return { pack: null, errors: read.errors.concat(['file: is not valid JSON (' + problem.message + ')']), warnings: [] };
    }
    var result = validate(pack, {
      fileName: fileName,
      fileNameIsWarning: options.fileNameIsWarning
    });
    return { pack: pack, errors: read.errors.concat(result.errors), warnings: result.warnings };
  }

  /*
    summarise(pack) counts what is in a valid pack.
    Returns { count, byType, verified, unverified, unchecked }.
  */
  function summarise(pack) {
    var summary = { count: 0, byType: {}, verified: 0, unverified: 0, unchecked: 0 };
    TYPES.forEach(function (type) { summary.byType[type] = 0; });
    (pack.items || []).forEach(function (item) {
      summary.count += 1;
      if (summary.byType[item.type] !== undefined) summary.byType[item.type] += 1;
      if (item.check && item.check.status === 'verified') summary.verified += 1;
      else if (item.check && item.check.status === 'unverified') summary.unverified += 1;
      else summary.unchecked += 1;
    });
    return summary;
  }

  var api = {
    FORMAT: FORMAT,
    TYPES: TYPES,
    KINDS: KINDS,
    RESERVED_TAGS: RESERVED_TAGS,
    WORD_LIMITS: WORD_LIMITS,
    COUNTS: COUNTS,
    isDate: isDate,
    isHttpsUrl: isHttpsUrl,
    wordCount: wordCount,
    readBytes: readBytes,
    validate: validate,
    checkFile: checkFile,
    summarise: summarise
  };

  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.PackCheck = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
