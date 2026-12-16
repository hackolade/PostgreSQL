import { createRequire } from 'node:module';

import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { applyToInstance } = require('../forward_engineering/applyToInstanceHelper.js');
const postgresService = require('../reverse_engineering/helpers/postgresService.js');

afterEach(() => {
	vi.restoreAllMocks();
});

const applyScript = async (script: string) => {
	vi.spyOn(postgresService, 'connect').mockResolvedValue(undefined);
	vi.spyOn(postgresService, 'logVersion').mockResolvedValue(undefined);
	const applyScriptSpy = vi.spyOn(postgresService, 'applyScript').mockResolvedValue(undefined);

	await applyToInstance({ script }, { error: () => {} }, { require: () => ({}) });

	return applyScriptSpy.mock.calls.map(([query]) => query.trim());
};

it('sends each CREATE INDEX CONCURRENTLY alone, in script order', async () => {
	const queries = await applyScript(
		[
			'CREATE TABLE s.t (a int);',
			'CREATE UNIQUE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) ;',
			"COMMENT ON INDEX s.ix IS 'Index comment';",
			'CREATE INDEX CONCURRENTLY ix2\n ON s.t USING BTREE (a) ;',
		].join('\n'),
	);

	expect(queries).toEqual([
		'CREATE TABLE s.t (a int);',
		'CREATE UNIQUE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) ;',
		"COMMENT ON INDEX s.ix IS 'Index comment';",
		'CREATE INDEX CONCURRENTLY ix2\n ON s.t USING BTREE (a) ;',
	]);
});

it('keeps a script without CREATE INDEX CONCURRENTLY in one query', async () => {
	const script = 'CREATE TABLE s.t (a int);\n/*\nCREATE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) ;\n */\n';

	expect(await applyScript(script)).toEqual([script.trim()]);
});

it('keeps a dollar-quoted function body in one query', async () => {
	const script = [
		'CREATE FUNCTION s.f() RETURNS void AS $body$',
		"BEGIN RAISE NOTICE 'it''s'; EXECUTE 'x'; CREATE INDEX CONCURRENTLY ix ON s.t (a); END",
		'$body$ LANGUAGE plpgsql;',
	].join('\n');

	expect(await applyScript(script)).toEqual([script]);
});

it('ignores semicolons and comment marks inside strings', async () => {
	const index = "CREATE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) WHERE b <> ';' ;";
	const comment = "COMMENT ON TABLE s.t IS 'see /* note';";

	expect(await applyScript([comment, index, "COMMENT ON TABLE s.t IS 'end */';"].join('\n'))).toEqual([
		comment,
		index,
		"COMMENT ON TABLE s.t IS 'end */';",
	]);
});

it('keeps a deactivated index with nested comments in one query', async () => {
	const script =
		'CREATE TABLE s.t (a int, b int);\n/*\nCREATE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a/* , b */) ;\n */\n';

	expect(await applyScript(script)).toEqual([script.trim()]);
});

it('reads escape strings and dollar signs in names', async () => {
	const table = String.raw`CREATE TABLE s.t (a$b$c text DEFAULT E'it\'s;');`;
	const index = 'CREATE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a$b$c) ;';

	expect(await applyScript([table, index].join('\n'))).toEqual([table, index]);
});

it('reads quotes and comment marks inside double-quoted names', async () => {
	const table = 'CREATE TABLE s."it\'s" (a int);\nCREATE TABLE s."a--b" (a int);';
	const index = 'CREATE INDEX CONCURRENTLY ix\n ON s."a--b" USING BTREE (a) ;';

	expect(await applyScript([table, index].join('\n'))).toEqual([table, index]);
});

it('says that the earlier parts were applied when a later part fails', async () => {
	vi.spyOn(postgresService, 'connect').mockResolvedValue(undefined);
	vi.spyOn(postgresService, 'logVersion').mockResolvedValue(undefined);
	vi.spyOn(postgresService, 'applyScript')
		.mockResolvedValueOnce(undefined)
		.mockRejectedValueOnce(new Error('relation "ix" already exists'));
	const script = 'CREATE TABLE s.t (a int);\nCREATE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) ;';

	await expect(applyToInstance({ script }, { error: () => {} }, { require: () => ({}) })).rejects.toMatchObject({
		message: expect.stringMatching(/first 1 part\(s\) were already applied.*relation "ix" already exists/su),
	});
});

it('warns about an invalid index when the first part is a failed concurrent index', async () => {
	vi.spyOn(postgresService, 'connect').mockResolvedValue(undefined);
	vi.spyOn(postgresService, 'logVersion').mockResolvedValue(undefined);
	vi.spyOn(postgresService, 'applyScript').mockRejectedValueOnce(new Error('could not create unique index "ix"'));
	const script = 'CREATE UNIQUE INDEX CONCURRENTLY ix\n ON s.t USING BTREE (a) ;\nCREATE TABLE s.u (a int);';

	await expect(applyToInstance({ script }, { error: () => {} }, { require: () => ({}) })).rejects.toMatchObject({
		message:
			'A failed CREATE INDEX CONCURRENTLY can leave an invalid index to drop before running the script again. could not create unique index "ix"',
	});
});
