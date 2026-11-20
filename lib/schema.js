// Minimal JSON Schema (draft 2020-12 subset) validator, so the project needs no extra dependency.
// Supported: type, enum, const, required, properties, additionalProperties(false), items, minItems,
// maxItems, minLength, pattern, minimum, maximum, uniqueItems.
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

export function validateSchema(schema, value, path = '$') {
  const errors = [];
  const err = (msg) => errors.push(`${path}: ${msg}`);
  const t = typeOf(value);

  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = allowed.some((a) => a === t || (a === 'number' && t === 'integer'));
    if (!ok) { err(`expected ${allowed.join('|')} but got ${t}`); return errors; }
  }
  if ('const' in schema && value !== schema.const) err(`must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) err(`must be one of ${JSON.stringify(schema.enum)}`);

  if (t === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) err(`shorter than ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) err(`does not match ${schema.pattern}`);
  }
  if (t === 'integer' || t === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) err(`below minimum ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) err(`above maximum ${schema.maximum}`);
  }
  if (t === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) err(`needs at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) err(`allows at most ${schema.maxItems} items`);
    if (schema.uniqueItems && new Set(value.map((x) => JSON.stringify(x))).size !== value.length) err('items must be unique');
    if (schema.items) value.forEach((item, i) => errors.push(...validateSchema(schema.items, item, `${path}[${i}]`)));
  }
  if (t === 'object') {
    for (const key of schema.required || []) if (!(key in value)) err(`missing required property "${key}"`);
    const props = schema.properties || {};
    for (const [key, sub] of Object.entries(props)) if (key in value) errors.push(...validateSchema(sub, value[key], `${path}.${key}`));
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!(key in props)) err(`unexpected property "${key}"`);
    } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      for (const [key, v] of Object.entries(value)) if (!(key in props)) errors.push(...validateSchema(schema.additionalProperties, v, `${path}.${key}`));
    }
  }
  return errors;
}
