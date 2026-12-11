#!/usr/bin/env node
/**
 * Runs the installed Nest CLI wherever npm placed it: apps/api/node_modules
 * or the repo root node_modules. npm does not always hoist @nestjs/cli to the
 * root, so a fixed ../../node_modules path is not reliable.
 * Usage: node scripts/nest.js <nest args>   (e.g. build, start --watch)
 */
const cliPath = require.resolve('@nestjs/cli/bin/nest.js', { paths: [__dirname] });
process.argv.splice(1, 1, cliPath);
require(cliPath);
