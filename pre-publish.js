import fs from 'fs/promises';

// `npm publish dist/` makes dist/ the package root, so entry points are written relative to it.
await fs.mkdir('dist', { recursive: true });
let p = JSON.parse(await fs.readFile('package.json', 'utf-8'));
delete p.scripts;
delete p.devDependencies;
delete p.files;
p.main = './exports.cjs';
p.module = './exports.js';
p.types = './exports.d.ts';
p.exports = {
  '.': {
    import: { types: './exports.d.ts', default: './exports.js' },
    require: { types: './exports.d.cts', default: './exports.cjs' },
  },
  // Deep imports (e.g. "redleaf-ishell/API.js") resolve to the file and its sibling .d.ts / .d.cts.
  './*': './*',
};
await fs.writeFile('dist/package.json', JSON.stringify(p, null, 2));
