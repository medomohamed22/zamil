import Ajv, { type ValidateFunction } from "ajv";
import type { Tool } from "./types";

/* Argument validation (JSON Schema) — bad arguments go back to the model
 * as a precise error instead of crashing inside the tool. */
const ajv = new Ajv({ allErrors: true, strict: false, coerceTypes: true, useDefaults: true });
const validators = new WeakMap<Tool, ValidateFunction>();
function validatorFor(tool: Tool): ValidateFunction | null {
  let v = validators.get(tool);
  if (!v) {
    try {
      v = ajv.compile(tool.parameters);
    } catch {
      return null;
    }
    validators.set(tool, v);
  }
  return v;
}

export function validateArgs(tool: Tool, args: Record<string, unknown>): string | null {
  const v = validatorFor(tool);
  if (!v || v(args)) return null;
  return (v.errors ?? [])
    .slice(0, 5)
    .map((e) => `${e.instancePath || "(root)"} ${e.message}${e.params && "allowedValues" in e.params ? ` (${(e.params.allowedValues as unknown[]).join(", ")})` : ""}`)
    .join("; ");
}
