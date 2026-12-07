import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));
const aliases = {
  '@bas/workflow-core': path.resolve(root, '../../packages/workflow-core/src/index.ts'),
  '@bas/browser-engine': path.resolve(root, '../../packages/browser-engine/src/runner.ts')
};

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], resolve: { alias: aliases } },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias: { '@bas/workflow-core': aliases['@bas/workflow-core'] } } },
  renderer: { resolve: { alias: { '@bas/workflow-core': aliases['@bas/workflow-core'] } }, plugins: [react()] }
});
