export type Rng = () => number;

export interface Issue {
  code: string;
  message: string;
  position?: number;
}

export interface ValidationResult {
  valid: boolean;
  normalized: string;
  errors: Issue[];
  warnings: Issue[];
}

export interface ParsedField {
  label: string;
  value: string;
}

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldSpec {
  key: string;
  label: string;
  kind: 'text' | 'select';
  options?: FieldOption[];
  placeholder?: string;
  /** Applied to a user-given value before `check` (e.g. Cyrillic lookalikes → Latin). */
  normalize?(value: string): string;
  check(value: string, referenceDate?: number): string | null;
  /** `context` holds the other fields' current values, for fields that depend on them. */
  random(rng: Rng, context?: Record<string, string>, referenceDate?: number): string;
}

export type GenerateResult =
  | {
      ok: true;
      value: string;
      hint?: string;
      /** The same result in other spellings or notations, each shown with its own copy button. */
      variants?: { label: string; value: string }[];
    }
  | { ok: false; fieldErrors: Record<string, string> };

export type FormatId = string;

export interface FormatModule {
  id: FormatId;
  title: string;
  official: boolean;
  notice?: string;
  fields: FieldSpec[];
  validate(input: string, referenceDate?: number): ValidationResult;
  parse(input: string): ParsedField[] | null;
  generate(partial: Record<string, string>, rng: Rng, referenceDate?: number): GenerateResult;
}
