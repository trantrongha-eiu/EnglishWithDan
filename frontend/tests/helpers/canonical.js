'use strict';

// Stable JSON for golden fixtures: object keys sorted, undefined dropped (as
// toEqual treats them), so a hash only changes when a value does.
const crypto = require('crypto');

function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

const sha256 = (v) => crypto.createHash('sha256').update(canonical(v)).digest('hex');

module.exports = { canonical, sha256 };
