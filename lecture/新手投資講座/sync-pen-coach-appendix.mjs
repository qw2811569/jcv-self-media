// Compatibility command: the archived coach is immutable history, not a write target.
// Current game handouts and projection have one renderer and one actual consumer.
console.error('Historical command name: synchronizing the current private preparation via sync-current-prep-game.mjs; archived coach stays unchanged.');
await import('./sync-current-prep-game.mjs');
