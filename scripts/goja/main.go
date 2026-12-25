package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"

	"github.com/dop251/goja"
)

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: go run . <embedded output directory>")
	}
	dir := os.Args[1]
	body, err := os.ReadFile(filepath.Join(dir, "by-data-tools.js"))
	if err != nil {
		log.Fatal(err)
	}
	manifest, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		log.Fatal(err)
	}
	runtime := goja.New()
	if _, err := runtime.RunScript("by-data-tools.js", string(body)); err != nil {
		log.Fatal(err)
	}
	if err := runtime.Set("publishedManifest", string(manifest)); err != nil {
		log.Fatal(err)
	}
	report, err := runtime.RunString(`
		(function () {
			var api = ByDataTools;
			var manifest = api.list();
			if (JSON.stringify(manifest) !== JSON.stringify(JSON.parse(publishedManifest))) {
				throw new Error('goja manifest differs from manifest.json');
			}
			var seeds = [0, 1, 42, 2026, -1];
			manifest.generators.forEach(function (entry) {
				seeds.forEach(function (seed) {
					var result = api.generate(entry.id, {}, { seed: seed });
					if (!result.ok || !api.validate(entry.id, result.value).valid || !api.parse(entry.id, result.value)) {
						throw new Error(entry.id + ': ' + JSON.stringify(result));
					}
				});
			});
			var bulk = api.generate('persona.test', { count: 5 }, { seed: 1 });
			if (!bulk.ok || !api.validate('persona.test', bulk.value).valid) throw new Error('persona.test bulk');
			var cases = api.cases('unp.organization', {seed: 42});
			if (!cases.some(function (item) {return item.kind === 'checksum' && !item.valid;})) throw new Error('negative cases');
			var data = api.dataset([{key: 'id', generator: 'personal-number.modern', unique: true}], {count: 100, seed: 42});
			if (data.length !== 100 || new Set(data.map(function (row) {return row.id;})).size !== 100) throw new Error('dataset');
			var table = api.parseDelimited('id;name\n001;Иван\n001;Иван');
			if (api.analyzeTable(table, [{column: 0, unique: true}]).columns[0].duplicates !== 1) throw new Error('quality');
			var key = '0123456789abcdef'.repeat(4);
			var redacted = api.pseudonymizeTable(table, [{column: 0, mode: 'token', namespace: 'id'}], {key: key});
			if (redacted.headers.length !== 1 || redacted.rows[0][0] !== redacted.rows[1][0] || redacted.rows[0][0].length !== 34) throw new Error('redaction');
			var replacement = api.pseudonymizeTable(table, [{column: 0, mode: 'replace', generator: 'unp.organization'}], {key: key});
			if (!api.validate('unp.organization', replacement.rows[0][0]).valid) throw new Error('replacement');
			return api.version + ': ' + manifest.generators.length + ' generators';
		})();
	`)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("goja smoke passed for ByDataTools " + report.String())
}
