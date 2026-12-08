const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ddlProvider = require('../ddlProvider');
const {
	getModifiedDefaultColumnValueScriptDtos,
} = require('../../alterScript/alterScriptHelpers/columnHelpers/defaultValueHelper');

const CASES = [
	{ type: 'timestamp', value: 'now()', expected: 'now()' },
	{ type: 'timestamp', value: 'clock_timestamp()', expected: 'clock_timestamp()' },
	{ type: 'uuid', value: 'gen_random_uuid()', expected: 'gen_random_uuid()' },
	{ type: 'varchar', value: 'public.make_code(3)', expected: 'public.make_code(3)' },
	{ type: 'date', value: 'CURRENT_DATE', expected: 'CURRENT_DATE' },
	{ type: 'time', value: 'current_time', expected: 'current_time' },
	{ type: 'timestamp', value: 'LOCALTIMESTAMP', expected: 'LOCALTIMESTAMP' },
	{ type: 'time', value: 'localtime', expected: 'localtime' },
	{ type: 'timestamp', value: 'CURRENT_TIMESTAMP', expected: 'CURRENT_TIMESTAMP' },
	{ type: 'varchar', value: 'session_user', expected: 'session_user' },
	{ type: 'varchar', value: 'CURRENT_USER', expected: 'CURRENT_USER' },
	{ type: 'text', value: 'user', expected: 'user' },
	{ type: 'text', value: 'current_role', expected: 'current_role' },
	{ type: 'varchar', value: 'NULL', expected: 'NULL' },
	{ type: 'integer', value: "nextval('s'::regclass)", expected: "nextval('s'::regclass)" },
	{ type: 'varchar', value: 'abc', expected: "'abc'" },
	{ type: 'varchar', value: 'Pending (review)', expected: "'Pending (review)'" },
	{ type: 'varchar', value: 'now', expected: "'now'" },
	{ type: 'date', value: '2024-01-01', expected: "'2024-01-01'" },
	{ type: 'uuid', value: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', expected: "'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'" },
	{ type: 'inet', value: '192.168.0.1', expected: "'192.168.0.1'" },
	{ type: 'varchar', value: "it's", expected: "E'it\\'s'" },
	{ type: 'integer', value: '42', expected: '42' },
];

const getCreateColumn = ({ type, value }) =>
	ddlProvider(null, {}, {}).convertColumnDefinition({
		name: 'col',
		type,
		default: value,
		nullable: true,
		isActivated: true,
	});

const getAlterScript = ({ type, value }) => {
	const collection = {
		role: {
			name: 'tbl',
			properties: { col: { type, default: 'old' } },
		},
		properties: {
			col: { type, default: value, isActivated: true, compMod: { oldField: { name: 'col' } } },
		},
	};

	return getModifiedDefaultColumnValueScriptDtos({ collection })[0].script;
};

describe('column default in CREATE TABLE', () => {
	CASES.forEach(({ type, value, expected }) => {
		it(`${type} ${value} gives DEFAULT ${expected}`, () => {
			assert.equal(getCreateColumn({ type, value }), `col ${type} DEFAULT ${expected}`);
		});
	});
});

describe('column default in ALTER COLUMN SET DEFAULT', () => {
	CASES.forEach(({ type, value, expected }) => {
		it(`${type} ${value} gives SET DEFAULT ${expected}`, () => {
			assert.equal(
				getAlterScript({ type, value }),
				`ALTER TABLE IF EXISTS tbl ALTER COLUMN col SET DEFAULT ${expected};`,
			);
		});
	});
});
