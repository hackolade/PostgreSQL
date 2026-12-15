import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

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

it('creates a schema and sets the search path', () => {
	expect(createSchema({})).toBe('CREATE SCHEMA s;\nSET search_path TO s, public;');
});

it('writes IF NOT EXISTS and the schema comment', () => {
	expect(createSchema({ ifNotExist: true, comments: 'Schema comment' })).toBe(
		"CREATE SCHEMA IF NOT EXISTS s;\nSET search_path TO s, public;\n\nCOMMENT ON SCHEMA s IS 'Schema comment';",
	);
});

it('writes a function with all its options', () => {
	expect(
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
	).toBe(
		'CREATE SCHEMA s;\nSET search_path TO s, public;\n\nCREATE OR REPLACE FUNCTION s.f\n\t(IN a numeric DEFAULT 0.21)\n\tRETURNS numeric\n\tLANGUAGE sql\n\tIMMUTABLE\n\tLEAKPROOF\n\tSTRICT\n\tSECURITY DEFINER\n\tPARALLEL SAFE\n\tCOST 5\n\tSET search_path = s\nAS $BODY$\nSELECT a\n$BODY$;',
	);
});

it('writes a procedure', () => {
	expect(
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
	).toBe(
		'CREATE SCHEMA s;\nSET search_path TO s, public;\n\nCREATE OR REPLACE PROCEDURE s.p (INOUT moved integer DEFAULT 0)\n\tLANGUAGE plpgsql\nAS $BODY$\nBEGIN\n  moved := 0;\nEND;\n$BODY$;',
	);
});

it('writes a sequence with all its options', () => {
	expect(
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
	).toBe(
		'CREATE SEQUENCE IF NOT EXISTS s.seq\n\tAS bigint\n\tINCREMENT BY 5\n\tSTART WITH 100\n\tMINVALUE 1\n\tMAXVALUE 1000\n\tCACHE 10\n\tCYCLE;\n',
	);
});

it('writes OWNED BY NONE, UNLOGGED and TEMPORARY sequences', () => {
	expect(createSequence({ sequenceName: 'seq', dataType: 'integer', ownedByNone: true })).toBe(
		'CREATE SEQUENCE s.seq\n\tAS integer\n\tOWNED BY NONE;\n',
	);
	expect(createSequence({ sequenceName: 'seq', unlogged: true })).toBe('CREATE UNLOGGED SEQUENCE s.seq;\n');
	expect(createSequence({ sequenceName: 'seq', temporary: true })).toBe('CREATE TEMPORARY SEQUENCE seq;\n');
});

it.fails('HCK-19170: leaves OWNED BY out of CREATE SEQUENCE', () => {
	expect(createSequence({ sequenceName: 't_id_seq', dataType: 'integer', ownedByColumn: [{ name: 't.id' }] })).toBe(
		'CREATE SEQUENCE s.t_id_seq\n\tAS integer;\n',
	);
});

it.fails('HCK-19340: writes SET once when the configuration parameter starts with SET', () => {
	expect(createFunction({ functionConfigurationParameters: 'SET search_path = s' })).toMatch(
		/\n\tSET search_path = s\n/u,
	);
});

it.fails('HCK-19341: writes PARALLEL RESTRICTED for the misspelled option', () => {
	expect(createFunction({ functionReturnType: 'int', functionParallel: 'RESTICTED' })).toMatch(
		/\n\tPARALLEL RESTRICTED\n/u,
	);
});

it.fails('HCK-19346: writes no RETURNS when the return type is empty', () => {
	expect(
		createFunction({ functionArguments: [{ argumentMode: 'OUT', argumentName: 't', argumentType: 'numeric' }] }),
	).not.toMatch(/RETURNS/u);
});
