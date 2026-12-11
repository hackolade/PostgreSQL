const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

const ddlProvider = createDdlProvider(null, null, null);

const createSchema = properties =>
	ddlProvider.createSchema({
		schemaName: 's',
		ifNotExist: false,
		udfs: [],
		procedures: [],
		sequences: [],
		dbVersion: 'v17.x',
		isActivated: true,
		...properties,
	});

const createFunction = udf =>
	createSchema({ udfs: [{ name: 'f', functionLanguage: 'sql', functionBody: 'SELECT 1', ...udf }] });

const createSequence = sequence => ddlProvider.createSchemaSequence({ schemaName: 's', sequence });

void test('creates a schema and sets the search path', () => {
	assert.equal(createSchema({}), 'CREATE SCHEMA s;\nSET search_path TO s, public;');
});

void test('writes IF NOT EXISTS and the schema comment', () => {
	assert.equal(
		createSchema({ ifNotExist: true, comments: 'Schema comment' }),
		"CREATE SCHEMA IF NOT EXISTS s;\nSET search_path TO s, public;\n\nCOMMENT ON SCHEMA s IS 'Schema comment';",
	);
});

void test('writes a function with all its options', () => {
	assert.equal(
		createFunction({
			functionOrReplace: true,
			functionArguments: [
				{ argumentMode: 'IN', argumentName: 'a', argumentType: 'numeric', defaultExpression: '0.21' },
			],
			functionReturnType: 'numeric',
			functionBody: 'SELECT a',
			functionVolatility: 'IMMUTABLE',
			functionLeakProof: true,
			functionNullArgs: 'STRICT',
			functionSqlSecurity: 'DEFINER',
			functionParallel: 'SAFE',
			functionExecutionCost: 5,
			functionConfigurationParameters: 'search_path = s',
		}),
		'CREATE SCHEMA s;\nSET search_path TO s, public;\n\nCREATE OR REPLACE FUNCTION s.f\n\t(IN a numeric DEFAULT 0.21)\n\tRETURNS numeric\n\tLANGUAGE sql\n\tIMMUTABLE\n\tLEAKPROOF\n\tSTRICT\n\tSECURITY DEFINER\n\tPARALLEL SAFE\n\tCOST 5\n\tSET search_path = s\nAS $BODY$\nSELECT a\n$BODY$;',
	);
});

void test('writes a procedure', () => {
	assert.equal(
		createSchema({
			procedures: [
				{
					name: 'p',
					orReplace: true,
					language: 'plpgsql',
					inputArgs: [
						{
							argumentMode: 'INOUT',
							argumentName: 'moved',
							argumentType: 'integer',
							defaultExpression: '0',
						},
					],
					body: 'BEGIN\n  moved := 0;\nEND;',
				},
			],
		}),
		'CREATE SCHEMA s;\nSET search_path TO s, public;\n\nCREATE OR REPLACE PROCEDURE s.p (INOUT moved integer DEFAULT 0)\n\tLANGUAGE plpgsql\nAS $BODY$\nBEGIN\n  moved := 0;\nEND;\n$BODY$;',
	);
});

void test('writes a sequence with all its options', () => {
	assert.equal(
		createSequence({
			sequenceName: 'seq',
			ifNotExist: true,
			dataType: 'bigint',
			start: 100,
			increment: 5,
			minValue: 1,
			maxValue: 1000,
			cache: 10,
			cycle: true,
			ownedByColumn: [],
		}),
		'CREATE SEQUENCE IF NOT EXISTS s.seq\n\tAS bigint\n\tINCREMENT BY 5\n\tSTART WITH 100\n\tMINVALUE 1\n\tMAXVALUE 1000\n\tCACHE 10\n\tCYCLE;\n',
	);
});

void test('writes OWNED BY NONE, UNLOGGED and TEMPORARY sequences', () => {
	assert.equal(
		createSequence({ sequenceName: 'seq', dataType: 'integer', ownedByNone: true }),
		'CREATE SEQUENCE s.seq\n\tAS integer\n\tOWNED BY NONE;\n',
	);
	assert.equal(createSequence({ sequenceName: 'seq', unlogged: true }), 'CREATE UNLOGGED SEQUENCE s.seq;\n');
	assert.equal(createSequence({ sequenceName: 'seq', temporary: true }), 'CREATE TEMPORARY SEQUENCE seq;\n');
});

void test('HCK-19170: leaves OWNED BY out of CREATE SEQUENCE', { todo: 'HCK-19170' }, () => {
	assert.equal(
		createSequence({ sequenceName: 't_id_seq', dataType: 'integer', ownedByColumn: [{ name: 't.id' }] }),
		'CREATE SEQUENCE s.t_id_seq\n\tAS integer;\n',
	);
});

void test('HCK-19340: writes SET once when the configuration parameter starts with SET', { todo: 'HCK-19340' }, () => {
	assert.match(
		createFunction({ functionConfigurationParameters: 'SET search_path = s' }),
		/\n\tSET search_path = s\n/u,
	);
});

void test('HCK-19341: writes PARALLEL RESTRICTED for the misspelled option', { todo: 'HCK-19341' }, () => {
	assert.match(
		createFunction({ functionReturnType: 'int', functionParallel: 'RESTICTED' }),
		/\n\tPARALLEL RESTRICTED\n/u,
	);
});

void test('HCK-19346: writes no RETURNS when the return type is empty', { todo: 'HCK-19346' }, () => {
	assert.doesNotMatch(
		createFunction({ functionArguments: [{ argumentMode: 'OUT', argumentName: 't', argumentType: 'numeric' }] }),
		/RETURNS/u,
	);
});
