// Export current course materials through the shared renderer.
process.argv.push('--set', 'line')
await import('./render-materials.mjs')
