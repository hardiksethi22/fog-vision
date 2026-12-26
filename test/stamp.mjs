// Writes content fingerprints into sw.js so browsers notice a new version. Run before every deploy: node test/stamp.mjs
import { readFileSync as read, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = process.argv[2] ? new URL('file://' + process.argv[2] + '/') : new URL('./', import.meta.url);
let s = read(new URL('sw.js', dir), 'utf8');
const list = (n) => JSON.parse(s.match(new RegExp(`const ${n} = (\\[.*?\\]);`))[1].replace(/'/g, '"'));
const body = s.replace(/const APP = .*\n/, '');                       // a change to the worker's own logic counts too
const hash = (files, extra = '') => { const h = createHash('sha256').update(extra); for (const f of files) h.update(f).update(read(new URL(f === './' ? 'index.html' : f, dir))); return h.digest('hex').slice(0, 12); };
const line = `const APP = '${hash(list('APP_FILES'), body)}', AI = '${hash(list('AI_FILES'))}';`;
s = s.replace(/const APP = .*;/, line); writeFileSync(new URL('sw.js', dir), s); console.log(line);
