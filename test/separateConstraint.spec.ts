import { expect, it } from 'vitest';

import { alterKeyConstraint } from '../forward_engineering/ddlProvider/ddlHelpers/constraintsHelper.js';

const keyData = {
	name: 'pk_t',
	keyType: 'PRIMARY KEY',
	columns: [
		{ name: 'a', isActivated: true },
		{ name: 'b', isActivated: true },
	],
	include: [],
};

it('writes a separate primary key with one column per line', () => {
	expect(alterKeyConstraint('s.t', true, keyData)).toEqual({
		statement: 'ALTER TABLE IF EXISTS s.t\n\tADD CONSTRAINT pk_t\n\tPRIMARY KEY (\n\t\ta,\n\t\tb\n\t);',
		isActivated: true,
	});
});

it('writes each option of a separate unique key on its own line', () => {
	const { statement } = alterKeyConstraint('s.t', true, {
		...keyData,
		name: 'uk_t',
		keyType: 'UNIQUE',
		columns: [
			{ name: 'a', isActivated: true },
			{ name: 'b', isActivated: false },
		],
		include: [{ name: 'c', isActivated: true }],
		storageParameters: 'fillfactor=75',
		tablespace: 'pg_default',
		deferrable: 'DEFERRABLE',
		deferrableConstraintCheckTime: 'INITIALLY DEFERRED',
	});

	expect(statement.split('\n')).toEqual([
		'ALTER TABLE IF EXISTS s.t',
		'\tADD CONSTRAINT uk_t',
		'\tUNIQUE (',
		'\t\ta',
		'\t\t/* b */',
		'\t)',
		'\tINCLUDE (',
		'\t\tc',
		'\t)',
		'\tWITH (fillfactor=75)',
		'\tUSING INDEX TABLESPACE pg_default',
		'\tDEFERRABLE INITIALLY DEFERRED;',
	]);
});

it('marks a separate key with only deactivated columns as deactivated', () => {
	const { statement, isActivated } = alterKeyConstraint('s.t', true, {
		...keyData,
		columns: [{ name: 'a', isActivated: false }],
	});

	expect(isActivated).toBe(false);
	expect(statement).toContain('PRIMARY KEY (\n\t\ta\n\t);');
});
