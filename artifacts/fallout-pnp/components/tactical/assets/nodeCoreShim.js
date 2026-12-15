// The Basis transcoder includes Node-only branches. Expo never executes those
// branches, but Metro still needs a target-safe module for their static requires.
module.exports = {
  dirname(value) {
    const normalized = String(value).replace(/\\/g, '/').replace(/\/+$/, '');
    const separator = normalized.lastIndexOf('/');
    return separator < 0 ? '.' : normalized.slice(0, separator) || '/';
  },
  normalize(value) {
    return String(value).replace(/\\/g, '/');
  },
  readFileSync() {
    throw new Error('Node filesystem access is unavailable in the Expo app.');
  },
};
