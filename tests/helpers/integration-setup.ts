import { assertEnvTestTarget } from './target-guard'

// Runs before every integration test file is loaded, so a file that never imports db.ts
// still can't touch a project other than the agreed test target.
assertEnvTestTarget()
