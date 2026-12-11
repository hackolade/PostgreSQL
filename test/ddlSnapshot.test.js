/**
 * Compares the DDL generated from the reference model with the stored snapshots.
 * Run `UPDATE_SNAPSHOTS=1 npm test` to rewrite the snapshots after an intended change, then review the diff.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const process = require('node:process');
const { test } = require('node:test');
const { isStudioInstalled, getStudioVersion } = require('./studioEngine');
const { listCases, generateSchemaScript, studioVersion } = require('./generateSchemaScript');

const SNAPSHOTS = path.join(__dirname, 'snapshots');
const skip = isStudioInstalled() ? false : 'Hackolade Studio is not installed (set HACKOLADE_APP to its .app folder)';

for (const testCase of listCases()) {
	test(`${testCase.optionSet}: schema ${testCase.schemaName}`, { skip, timeout: 60_000 }, async t => {
		const snapshotFile = path.join(SNAPSHOTS, testCase.optionSet, `${testCase.schemaName}.sql`);
		const script = (await generateSchemaScript(testCase)) + '\n';

		if (process.env.UPDATE_SNAPSHOTS) {
			fs.mkdirSync(path.dirname(snapshotFile), { recursive: true });
			fs.writeFileSync(snapshotFile, script);
			return;
		}

		const installedVersion = getStudioVersion();
		if (installedVersion !== studioVersion) {
			t.diagnostic(
				`Fixtures were captured with Studio ${studioVersion}, Studio ${installedVersion} is installed`,
			);
		}
		assert.equal(script, fs.readFileSync(snapshotFile, 'utf8'));
	});
}
