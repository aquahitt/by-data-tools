declare namespace ByDataTools {
  type DataRecord = Record<string, string>;
  type Value = string | DataRecord;
  interface ParsedField { label: string; value: string }
  interface Issue { code: string; message: string; position?: number }
  interface ValidationResult {
    valid: boolean;
    normalized: string;
    errors: Issue[];
    warnings: Issue[];
  }
  interface DateOptions {
    /** Reference date in YYYY-MM-DD. Defaults to 2026-12-09. */
    date?: string;
  }
  interface GenerateOptions extends DateOptions {
    /** Takes precedence over seed. Must return a number in [0, 1). */
    rng?: () => number;
    seed?: number;
    unique?: boolean;
  }
  type Params = Record<string, string | number | undefined>;
  type Failure = { ok: false; fieldErrors: Record<string, string> };
  type Success = { ok: true; value: Value; hint?: string; variants?: ParsedField[] };
  type BulkSuccess = { ok: true; value: Value[] };
  interface Generator {
    id: string;
    title: string;
    category: string;
    official: boolean;
    notice: string;
    realistic: boolean;
    verification: { level: 'format' | 'normative' | 'consistency'; directoryDate: string | null; source: string };
    fields: {
      key: string;
      label: string;
      kind: 'select' | 'text';
      options: { value: string; label: string }[];
      placeholder: string;
    }[];
    examples: Value[];
  }
  interface Manifest {
    version: string;
    license: string;
    commit: string;
    generators: Generator[];
  }
  const version: string;
  function list(): Manifest;
  function generate(id: string, params: Params & { count: string | number }, opts?: GenerateOptions): BulkSuccess | Failure;
  function generate(id: string, params?: Params & { count?: undefined }, opts?: GenerateOptions): Success | Failure;
  function generate(id: string, params: Params, opts?: GenerateOptions): Success | BulkSuccess | Failure;
  function validate(id: string, value: Value | Value[], opts?: DateOptions): ValidationResult;
  function parse(id: string, value: Value): ParsedField[] | null;
  interface QaCase { kind: string; label: string; value: string; valid: boolean; errors: Issue[]; warnings: Issue[] }
  interface DatasetColumn {
    key: string;
    generator?: string;
    value?: Value | number | boolean | null;
    params?: Record<string, string | number>;
    unique?: boolean;
    group?: string;
    field?: string;
  }
  function cases(section: string, opts?: DateOptions & { format?: string; seed?: number; fields?: Record<string, string> }): QaCase[];
  function dataset(schema: DatasetColumn[], opts?: GenerateOptions & { count?: number }): Record<string, Value | number | boolean | null>[];
}
