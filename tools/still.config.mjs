// The dev server without reloading, so a check in progress isn't interrupted by an edit.
import base from '../vite.config.ts';
export default { ...base, server: { hmr: false, watch: null } };
