// Add future independent packages with registerComponent(metadata).
const components = new Map();
export function registerComponent(metadata) {
  for (const field of ['id', 'name', 'version', 'purpose', 'configuration', 'dependencies', 'usageExample', 'demoUrl']) {
    if (!metadata[field]) throw new TypeError(`Missing component metadata: ${field}`);
  }
  if (components.has(metadata.id)) throw new Error(`Component already registered: ${metadata.id}`);
  components.set(metadata.id, Object.freeze({...metadata}));
}
export const listComponents = () => [...components.values()];
