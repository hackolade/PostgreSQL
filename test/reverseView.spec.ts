import { expect, it } from 'vitest';

import viewHelper from '../reverse_engineering/helpers/postgresHelpers/viewHelper.js';

const { getViewSelectStatement, generateCreateViewScript, prepareViewData } = viewHelper;

const reverseView = ({ viewData = {}, viewDefinitionFallback = false, viewOptions = {} } = {}) => {
	const selectStatement = getViewSelectStatement({ viewData, viewDefinitionFallback });

	return {
		script: generateCreateViewScript('v1', selectStatement),
		data: prepareViewData({ viewData, viewOptions, triggers: [], tableToastOptions: null, selectStatement }),
	};
};

it('keeps the select statement of the view, without the final semicolon', () => {
	const { script, data } = reverseView({
		viewData: { view_definition: ' SELECT t1.id,\n    t1.name\n   FROM s.t1;', check_option: 'NONE' },
	});

	expect(data.selectStatement).toBe('SELECT t1.id,\n    t1.name\n   FROM s.t1');
	expect(script).toBe('CREATE VIEW v1 AS SELECT t1.id,\n    t1.name\n   FROM s.t1;');
});

it('takes the select statement from pg_views when information_schema has none', () => {
	const { data } = reverseView({
		viewDefinitionFallback: { definition: ' WITH RECURSIVE r(n) AS (SELECT 1) SELECT n FROM r;' },
	});

	expect(data).toMatchObject({
		selectStatement: 'WITH RECURSIVE r(n) AS (SELECT 1) SELECT n FROM r',
		recursive: true,
	});
});

it('keeps the view options next to the select statement', () => {
	const { data } = reverseView({
		viewData: { view_definition: 'SELECT 1;', check_option: 'LOCAL' },
		viewOptions: {
			persistence: 't',
			view_options: ['check_option=local', 'security_barrier=true'],
			description: 'A view',
		},
	});

	expect(data).toMatchObject({
		selectStatement: 'SELECT 1',
		withCheckOption: true,
		checkTestingScope: 'LOCAL',
		temporary: true,
		viewOptions: { security_barrier: 'true' },
		description: 'A view',
	});
});

it('returns no script when the view has no select statement', () => {
	const { script, data } = reverseView();

	expect(script).toBe('');
	expect(data.selectStatement).toBe('');
});

it('HCK-19475: keeps the check option out of the view options', () => {
	const { data } = reverseView({
		viewData: { view_definition: 'SELECT 1;', check_option: 'LOCAL' },
		viewOptions: { view_options: ['check_option=local', 'security_barrier=true'] },
	});

	expect(data).toMatchObject({ withCheckOption: true, checkTestingScope: 'LOCAL' });
	expect(data.viewOptions).toEqual({ security_barrier: 'true' });
});

it('HCK-19475: takes the check option from the view options when information_schema has no row for the view', () => {
	const { data } = reverseView({
		viewDefinitionFallback: { definition: 'SELECT 1;' },
		viewOptions: { view_options: ['check_option=local', 'security_barrier=true'] },
	});

	expect(data).toMatchObject({ withCheckOption: true, checkTestingScope: 'LOCAL' });
	expect(data.viewOptions).toEqual({ security_barrier: 'true' });
});

it('HCK-19475: sets no check option on a materialized view', () => {
	const { data } = reverseView({
		viewData: { view_definition: 'SELECT 1;', table_type: 'm' },
	});

	expect(data.withCheckOption).toBe(false);
	expect(data).not.toHaveProperty('checkTestingScope');
});
