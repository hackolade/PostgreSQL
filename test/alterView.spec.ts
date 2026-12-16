import { expect, it } from 'vitest';

import alterViewHelper from '../forward_engineering/alterScript/alterScriptHelpers/alterViewHelper.js';

const { getDeleteViewScriptDto, getModifyViewScriptDtos } = alterViewHelper;

const materializedView = (properties = {}) => ({
	id: 'mv-id',
	name: 'mv_sales2',
	isActivated: true,
	materialized: true,
	compMod: { keyspaceName: 's' },
	...properties,
});

it.fails('HCK-19171: drops a materialized view with DROP MATERIALIZED VIEW', () => {
	expect(getDeleteViewScriptDto(null)(materializedView({ name: 'mv_old' }))?.script).toBe(
		'DROP MATERIALIZED VIEW IF EXISTS mv_old;',
	);
});

it('drops a view with DROP VIEW', () => {
	expect(getDeleteViewScriptDto(null)(materializedView({ name: 'v_old', materialized: false }))?.script).toBe(
		'DROP VIEW IF EXISTS v_old;',
	);
});

it.fails('HCK-19171: renames a materialized view with ALTER MATERIALIZED VIEW', () => {
	const { renameViewScripts } = getModifyViewScriptDtos(
		materializedView({ compMod: { keyspaceName: 's', name: { old: 'mv_sales', new: 'mv_sales2' } } }),
	);

	expect(renameViewScripts.map(dto => dto.script)).toEqual([
		'ALTER MATERIALIZED VIEW IF EXISTS s.mv_sales RENAME TO mv_sales2;',
	]);
});

it.fails('HCK-19171: comments a materialized view with COMMENT ON MATERIALIZED VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		materializedView({
			role: { compMod: { keyspaceName: 's', description: { old: 'a', new: 'Sales' } } },
		}),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(["COMMENT ON MATERIALIZED VIEW s.mv_sales2 IS 'Sales';"]);
});

it.fails('HCK-19171: drops the comment of a materialized view with COMMENT ON MATERIALIZED VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		materializedView({
			role: { compMod: { keyspaceName: 's', description: { old: 'Sales', new: '' } } },
		}),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(['COMMENT ON MATERIALIZED VIEW s.mv_sales2 IS NULL;']);
});
