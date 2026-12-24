#!/usr/bin/env node
import { main } from './cli.js';

// "nisba ... | head" closes the pipe before everything is written. That is not a failure,
// so the exit code stays the same.
process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code !== 'EPIPE') throw err;
});

process.exitCode = await main(process.argv.slice(2));
