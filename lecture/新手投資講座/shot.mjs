// Export current course materials through the shared renderer.
process.argv.push('--set', 'square')
await import('./render-materials.mjs')
