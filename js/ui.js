/*
  ui.js: the small building blocks every screen uses to put things on the page.

  The one rule that matters here: text that comes from a pack is never
  trusted. It is always placed on the page as plain text (textContent), never
  as HTML. The only marks a pack may use are **bold** and a line break for a
  new paragraph, and rich() below is the single place that understands them.
  A source becomes a link only if its address starts with https.
*/
(function () {
  'use strict';

  var Study = window.Study = window.Study || {};
  var SVG = 'http://www.w3.org/2000/svg';

  /*
    el('p', { class: 'quiet', text: 'Hello' }, [child, child]) makes one element.
    Special names: text (plain text content), class, on ({ click: handler }).
    Any other name is set as an attribute; true sets an empty attribute.
  */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (name) {
      var value = attrs[name];
      if (value === undefined || value === null || value === false) return;
      if (name === 'text') node.textContent = value;
      else if (name === 'class') node.className = value;
      else if (name === 'on') Object.keys(value).forEach(function (type) { node.addEventListener(type, value[type]); });
      else if (value === true) node.setAttribute(name, '');
      else node.setAttribute(name, value);
    });
    add(node, children);
    return node;
  }

  // Adds children to a node. A child may be a node, a piece of text, a list of either, or nothing.
  function add(node, children) {
    [].concat(children === undefined || children === null ? [] : children).forEach(function (child) {
      if (child === undefined || child === null || child === false) return;
      if (Array.isArray(child)) add(node, child);
      else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  // One line of pack text: plain text, with **bold** turned into <strong>.
  function inline(text) {
    var fragment = document.createDocumentFragment();
    var parts = String(text).split('**');
    // An odd number of ** markers means one has no partner: show it as written.
    if (parts.length % 2 === 0) {
      var last = parts.pop();
      parts[parts.length - 1] += '**' + last;
    }
    parts.forEach(function (part, index) {
      if (part === '') return;
      if (index % 2 === 1) fragment.appendChild(el('strong', { text: part }));
      else fragment.appendChild(document.createTextNode(part));
    });
    return fragment;
  }

  // Pack text as paragraphs: each line break starts a new <p>.
  function rich(text) {
    var fragment = document.createDocumentFragment();
    String(text).split(/\n+/).forEach(function (paragraph) {
      if (paragraph.trim() === '') return;
      fragment.appendChild(el('p', {}, [inline(paragraph.trim())]));
    });
    return fragment;
  }

  // Pack text inside one line-level element (a list item or a button).
  function phrase(text) {
    var fragment = document.createDocumentFragment();
    String(text).split(/\n+/).forEach(function (paragraph, index) {
      if (paragraph.trim() === '') return;
      if (index > 0) {
        fragment.appendChild(document.createElement('br'));
        fragment.appendChild(document.createElement('br'));
      }
      fragment.appendChild(inline(paragraph.trim()));
    });
    return fragment;
  }

  // A numbered list of points, shown as [1], [2] like the paragraphs of a judgment.
  function points(list) {
    return el('ol', { class: 'points' }, (list || []).map(function (point) {
      return el('li', {}, [phrase(point)]);
    }));
  }

  /* ---------- icons: drawn here, so nothing is downloaded ---------- */

  var ICONS = {
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    cross: ['M6.5 6.5l11 11M17.5 6.5l-11 11'],
    caution: ['M12 4.5l8.5 15h-17z', 'M12 10.25v4.25', 'M12 17.1v.15'],
    flag: ['M6 20.5V4.5', 'M6 5h11.5l-2.25 4 2.25 4H6'],
    chevron: ['M9.5 5.5l6.5 6.5-6.5 6.5'],
    back: ['M14.5 5.5L8 12l6.5 6.5'],
    search: ['M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z', 'M16 16l4.5 4.5'],
    timer: ['M12 20.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M12 9.5v4l2.5 1.75', 'M9.75 3.5h4.5'],
    external: ['M13.5 5.5H19V11', 'M19 5.5l-7.5 7.5', 'M10.5 7.5h-3A1.5 1.5 0 0 0 6 9v8.5A1.5 1.5 0 0 0 7.5 19H16a1.5 1.5 0 0 0 1.5-1.5v-3']
  };

  function icon(name) {
    var svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    (ICONS[name] || []).forEach(function (d) {
      var path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  function button(label, attrs, onClick) {
    attrs = attrs || {};
    var settings = { type: 'button', class: 'button' + (attrs.class ? ' ' + attrs.class : '') };
    Object.keys(attrs).forEach(function (name) { if (name !== 'class') settings[name] = attrs[name]; });
    if (onClick) settings.on = { click: onClick };
    return el('button', settings, [label]);
  }

  // "1 item", "3 items"
  function count(number, one, many) {
    return number + ' ' + (number === 1 ? one : many);
  }

  /* ---------- what is always shown once an answer is revealed ---------- */

  function sourceList(sources) {
    if (!Array.isArray(sources) || sources.length === 0) return null;
    return el('div', { class: 'sources' }, [
      el('span', { class: 'block-label', text: sources.length === 1 ? 'Source' : 'Sources' }),
      el('ul', {}, sources.map(function (source) {
        var cite = String(source.cite || '');
        // Only a full https address becomes a link, and it opens in a new tab.
        var shown = window.PackCheck.isHttpsUrl(source.url)
          ? el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer', text: cite })
          : el('span', { class: 'cite', text: cite });
        return el('li', {}, [shown, ' ', el('span', { class: 'kind', text: '(' + String(source.kind || 'source') + ')' })]);
      }))
    ]);
  }

  function checkLine(check) {
    if (!check) return null;
    if (check.status === 'verified') {
      return el('p', { class: 'check verified' }, [
        icon('check'),
        el('span', { text: 'Checked against source on ' + Study.dates.long(check.on) + (check.note ? '. ' + check.note : '') })
      ]);
    }
    return el('div', { class: 'check unverified' }, [
      icon('caution'),
      el('div', {}, [
        el('strong', { text: 'Not yet checked against the source' }),
        el('span', { text: check.note ? String(check.note) : 'No reason was given.' })
      ])
    ]);
  }

  /*
    The blocks that follow every revealed answer, when the item has them:
    the New Zealand comparison, the tip, a note that the point is fast-moving,
    the sources, and the check status.
  */
  function afterReveal(item) {
    var blocks = [];
    if (item.nz) {
      blocks.push(el('div', { class: 'nz' }, [
        el('span', { class: 'block-label', text: 'New Zealand comparison' }),
        el('div', { class: 'prose' }, [rich(item.nz)])
      ]));
    }
    if (item.tip) {
      blocks.push(el('div', {}, [
        el('span', { class: 'block-label', text: 'Tip' }),
        el('div', { class: 'prose' }, [rich(item.tip)])
      ]));
    }
    if (Array.isArray(item.tags) && item.tags.indexOf('live') !== -1 && item.asAt) {
      blocks.push(el('p', { class: 'quiet', text: 'A fast-moving point, stated as at ' + Study.dates.long(item.asAt) + '. Check for later change.' }));
    }
    var sources = sourceList(item.sources);
    if (sources) blocks.push(sources);
    var check = checkLine(item.check);
    if (check) blocks.push(check);
    return blocks;
  }

  /* ---------- messages and files ---------- */

  var toastTimer = null;

  // A short message near the bottom of the screen that clears itself.
  function toast(message) {
    var node = document.getElementById('toast');
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, 4500);
  }

  // Offers a file made on this device as a download.
  function saveFile(name, type, text) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var link = el('a', { href: url, download: name });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  // Some phones save a file more reliably through the share sheet. Returns null if this device cannot.
  function shareable(name, type, text) {
    try {
      var file = new File([text], name, { type: type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) return file;
    } catch (problem) { /* sharing files is not supported here */ }
    return null;
  }

  // Reads a file chosen by the learner as raw bytes.
  function readBytes(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result)); };
      reader.onerror = function () { reject(reader.error || new Error('The file could not be read.')); };
      reader.readAsArrayBuffer(file);
    });
  }

  Study.ui = {
    el: el,
    add: add,
    clear: clear,
    inline: inline,
    rich: rich,
    phrase: phrase,
    points: points,
    icon: icon,
    button: button,
    count: count,
    sourceList: sourceList,
    checkLine: checkLine,
    afterReveal: afterReveal,
    toast: toast,
    saveFile: saveFile,
    shareable: shareable,
    readBytes: readBytes
  };
})();
