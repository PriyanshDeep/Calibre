'use strict';
// Tiny JSON-file database. Writes are atomic (temp file + rename) so a crash
// mid-write cannot corrupt existing data. Pass file=null for in-memory (tests).
const fs = require('node:fs');
const path = require('node:path');

class Store {
  constructor(file) {
    this.file = file;
    this.data = { users: [], predictions: [], sessions: [] };
    if (file && fs.existsSync(file)) {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.data = { users: [], predictions: [], sessions: [], ...loaded };
    }
  }
  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}
module.exports = { Store };