// The browser tests only: `browser_test` in .factory.toml (scripts/verify-box/browser-test.sh).
import { calvinConfig } from './vitest.config.ts';

export default calvinConfig({ browser: true });
