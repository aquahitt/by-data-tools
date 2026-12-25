import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import vm from 'node:vm';
import { build } from 'vite';

const outputDir = process.argv[2] ?? 'dist-embedded';
const { version, license } = JSON.parse(await readFile('package.json', 'utf8'));
const git = process.env.BY_DATA_TOOLS_GIT ?? (process.platform === 'darwin' ? '/usr/bin/git' : 'git');
const commit = execFileSync(git, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const result = await build({
  configFile: false,
  publicDir: false,
  define: {
    __EMBEDDED_VERSION__: JSON.stringify(version),
    __EMBEDDED_LICENSE__: JSON.stringify(license),
    __EMBEDDED_COMMIT__: JSON.stringify(commit),
  },
  build: {
    target: 'es2017',
    write: false,
    minify: false,
    sourcemap: false,
    lib: { entry: 'src/embedded.ts', name: 'Embedded', formats: ['iife'] },
    rolldownOptions: { output: { exports: 'default' } },
  },
});
const items = (Array.isArray(result) ? result : [result]).flatMap(({ output }) => output);
const [bundle] = items;
if (items.length !== 1 || bundle.type !== 'chunk' || bundle.imports.length || bundle.dynamicImports.length) {
  throw new Error('Expected a single self-contained IIFE');
}

const licenseText = (await readFile('LICENSE', 'utf8')).replace(/\r\n/g, '\n').trim();
const hashLicense = (await readFile('node_modules/@noble/hashes/LICENSE', 'utf8')).trim();
const code = `/*! by-data-tools v${version} | ${license} | ${commit}

${licenseText}

@noble/hashes
${hashLicense}
*/
var ByDataTools = (function () {
  "use strict";
  var api;
  function load() {
    if (api) return api;
${bundle.code.trimEnd().split('\n').map((line) => line ? '    ' + line : '').join('\n')}
    api = Embedded;
    return api;
  }

  return {
    version: ${JSON.stringify(version)},
    list: function () { return load().list(); },
    generate: function (id, params, opts) { return load().generate(id, params, opts); },
    validate: function (id, value, opts) { return load().validate(id, value, opts); },
    parse: function (id, value) { return load().parse(id, value); },
    cases: function (section, opts) { return load().cases(section, opts); },
    dataset: function (schema, opts) { return load().dataset(schema, opts); },
    parseDelimited: function (text, delimiter) { return load().parseDelimited(text, delimiter); },
    tableCsv: function (table) { return load().tableCsv(table); },
    analyzeTable: function (table, rules, date) { return load().analyzeTable(table, rules, date); },
    pseudonymizeTable: function (table, rules, opts) { return load().pseudonymizeTable(table, rules, opts); }
  };
})();
`;
const context = vm.createContext({});
vm.runInContext(code, context);
const manifest = context.ByDataTools.list();
const hash = createHash('sha256').update(code).digest('hex');
await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(join(outputDir, 'by-data-tools.js'), code),
  writeFile(join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'),
  writeFile(join(outputDir, 'by-data-tools.js.sha256'), `${hash}  by-data-tools.js\n`),
  writeFile(join(outputDir, 'by-data-tools.d.ts'), (await readFile('scripts/by-data-tools.d.ts', 'utf8')).replace(/\r\n/g, '\n')),
]);
console.log(`Embedded artifact v${version}: ${Buffer.byteLength(code)} bytes, SHA-256 ${hash}`);
