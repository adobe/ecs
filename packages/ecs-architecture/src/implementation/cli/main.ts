// © 2026 Adobe. MIT License. See /LICENSE for details.
import { run } from './run.js';

void run(process.argv.slice(2), process.cwd()).then(({ output, notice, code }) => {
    process.stdout.write(output);
    if (notice !== undefined) process.stderr.write(notice);
    process.exitCode = code;
});
