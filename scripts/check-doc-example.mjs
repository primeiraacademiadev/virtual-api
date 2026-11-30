import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const guide=readFileSync('docs/getting-started.md','utf8');
const block=guide.match(/\x60{3}js\n([\s\S]*?)\n\x60{3}/);
assert.ok(block,'Quickstart must contain a JS example');
assert.equal(block[1].trim(),readFileSync('examples/documented-quickstart.mjs','utf8').trim(),'Keep quickstart and executable example identical');
