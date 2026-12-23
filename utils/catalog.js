const SLUG_PATTERN = /^[a-z0-9_-]+$/i

export function isValidSlug(slug) {
  return SLUG_PATTERN.test(slug || '')
}

// The panel encodes an empty PHP array as [] and a filled one as an object, and [] is truthy in JS.
export function isEmptyCollection(collection) {
  return Array.isArray(collection)
    ? collection.length === 0
    : Object.keys(collection || {}).length === 0
}
