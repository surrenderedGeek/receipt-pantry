// The app's own check of a model's answer, for servers that do not hold the model to the schema.
// A problem is described in words that can be sent back to the model; "" means the answer is usable.
import { RECEIPT_SCHEMA, MEALS_SCHEMA } from "./schema.js";

// The answer text -> an object, or undefined. Allows for thinking blocks, code fences and words around the JSON.
export function parseJson(text) {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const found = body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1);
  try {
    const value = JSON.parse(found);
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// Only the parts of JSON Schema that schema.js uses. Extra properties are ignored, not refused.
function mismatch(value, schema, path) {
  if (schema.anyOf) return schema.anyOf.some((s) => !mismatch(value, s, path)) ? "" : `${path} must be ${schema.anyOf.map((s) => s.type).join(" or ")}`;
  if (schema.type === "null") return value === null ? "" : `${path} must be null`;
  if (schema.type === "array") {
    if (!Array.isArray(value)) return `${path} must be a list`;
    for (const [i, item] of value.entries()) {
      const problem = mismatch(item, schema.items, `${path}[${i}]`);
      if (problem) return problem;
    }
    return "";
  }
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return `${path} must be an object`;
    for (const key of schema.required) {
      const where = path === "the answer" ? key : `${path}.${key}`;
      if (!(key in value)) return `${where} is missing`;
      const problem = mismatch(value[key], schema.properties[key], where);
      if (problem) return problem;
    }
    return "";
  }
  if (typeof value !== schema.type || (schema.type === "number" && !Number.isFinite(value))) return `${path} must be a ${schema.type}`;
  return schema.enum && !schema.enum.includes(value) ? `${path} must be one of ${schema.enum.join(", ")}` : "";
}

export function receiptProblem(answer) {
  if (answer.is_receipt === false) return ""; // the app says it is not a receipt; the other fields do not matter
  const problem = mismatch(answer, RECEIPT_SCHEMA, "the answer");
  if (problem) return problem;
  const blank = answer.lines.findIndex((l) => !l.name.trim() && !l.raw.trim());
  return blank < 0 ? "" : `lines[${blank}] has neither a name nor the printed text`;
}

export function mealsProblem(answer, keys) {
  const problem = mismatch(answer, MEALS_SCHEMA, "the answer");
  if (problem) return problem;
  const good = answer.meals.some((m) => m.name.trim() && m.uses.some((k) => keys.has(k)));
  return good ? "" : 'no meal has a name and lists in "uses" the "key" of a listed food';
}
