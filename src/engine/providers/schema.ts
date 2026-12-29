/** JSON-schema helpers shared by the provider adapters. */

export function cleanJsonSchema(schema: any): Record<string, any> {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  const source = Array.isArray(schema) ? schema : schema;
  if (Array.isArray(source)) return { type: 'object', properties: {} };

  const out: Record<string, any> = {};
  for (const key of Object.keys(source)) {
    if (key === '$schema' || key === '$id' || key === '$defs' || key === 'definitions' || key === 'additionalProperties') continue;
    const value = source[key];
    if (key === 'properties' && value && typeof value === 'object') {
      out.properties = {};
      for (const prop of Object.keys(value)) out.properties[prop] = cleanJsonSchema(value[prop]);
    } else if (key === 'items' && value && typeof value === 'object') {
      out.items = cleanJsonSchema(value);
    } else if ((key === 'anyOf' || key === 'oneOf' || key === 'allOf') && Array.isArray(value)) {
      out[key] = value.map(cleanJsonSchema);
    } else {
      out[key] = value;
    }
  }
  if (!out.type && !out.anyOf && !out.oneOf && !out.allOf) {
    out.type = 'object';
    if (!out.properties) out.properties = {};
  }
  return out;
}

/** Gemini uses a subset of OpenAPI 3.0 with upper-case type names. */
export function toGeminiSchema(schema: any): Record<string, any> {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return { type: 'OBJECT', properties: {} };
  }
  const out: Record<string, any> = {};
  if (typeof schema.type === 'string') out.type = schema.type.toUpperCase();
  if (typeof schema.description === 'string' && schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (schema.nullable === true) out.nullable = true;
  if (Array.isArray(schema.required)) out.required = schema.required;
  if (schema.properties && typeof schema.properties === 'object') {
    out.properties = {};
    for (const key of Object.keys(schema.properties)) out.properties[key] = toGeminiSchema(schema.properties[key]);
  }
  if (schema.items && typeof schema.items === 'object') out.items = toGeminiSchema(schema.items);
  if (!out.type) {
    out.type = out.properties ? 'OBJECT' : 'STRING';
    if (out.type === 'OBJECT' && !out.properties) out.properties = {};
  }
  return out;
}
