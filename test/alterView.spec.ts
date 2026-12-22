import { expect, it } from 'vitest';

import alterViewHelper from '../forward_engineering/alterScript/alterScriptHelpers/alterViewHelper.js';

const { getDeleteViewScriptDto, getModifyViewScriptDtos } = alterViewHelper;

const view = (properties = {}) => ({
	id: 'view-id',
	name: 'mv_sales2',
	isActivated: true,
	compMod: { keyspaceName: 's' },
	...properties,
});

const materializedView = (properties = {}) => view({ materialized: true, ...properties });

it('HCK-19171: drops a materialized view with DROP MATERIALIZED VIEW', () => {
	expect(getDeleteViewScriptDto(null)(materializedView({ name: 'mv_old' }))?.script).toBe(
		'DROP MATERIALIZED VIEW IF EXISTS mv_old;',
	);
});

it('drops a view with DROP VIEW', () => {
	expect(getDeleteViewScriptDto(null)(view({ name: 'v_old' }))?.script).toBe('DROP VIEW IF EXISTS v_old;');
});

it('HCK-19171: renames a materialized view with ALTER MATERIALIZED VIEW', () => {
	const { renameViewScripts } = getModifyViewScriptDtos(
		materializedView({ compMod: { keyspaceName: 's', name: { old: 'mv_sales', new: 'mv_sales2' } } }),
	);

	expect(renameViewScripts.map(dto => dto.script)).toEqual([
		'ALTER MATERIALIZED VIEW IF EXISTS s.mv_sales RENAME TO mv_sales2;',
	]);
});

it('HCK-19171: comments a materialized view with COMMENT ON MATERIALIZED VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		materializedView({
			role: { compMod: { keyspaceName: 's', description: { old: 'a', new: 'Sales' } } },
		}),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(["COMMENT ON MATERIALIZED VIEW s.mv_sales2 IS 'Sales';"]);
});

it('HCK-19171: drops the comment of a materialized view with COMMENT ON MATERIALIZED VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		materializedView({
			role: { compMod: { keyspaceName: 's', description: { old: 'Sales', new: '' } } },
		}),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(['COMMENT ON MATERIALIZED VIEW s.mv_sales2 IS NULL;']);
});

it('renames a view with ALTER VIEW', () => {
	const { renameViewScripts } = getModifyViewScriptDtos(
		view({ name: 'v_new', compMod: { keyspaceName: 's', name: { old: 'v_old', new: 'v_new' } } }),
	);

	expect(renameViewScripts.map(dto => dto.script)).toEqual(['ALTER VIEW IF EXISTS s.v_old RENAME TO v_new;']);
});

it('comments a view with COMMENT ON VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		view({ name: 'v', role: { compMod: { keyspaceName: 's', description: { old: 'a', new: 'Sales' } } } }),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(["COMMENT ON VIEW s.v IS 'Sales';"]);
});

it('drops the comment of a view with COMMENT ON VIEW', () => {
	const { restViewScripts } = getModifyViewScriptDtos(
		view({ name: 'v', role: { compMod: { keyspaceName: 's', description: { old: 'Sales', new: '' } } } }),
	);

	expect(restViewScripts.map(dto => dto.script)).toEqual(['COMMENT ON VIEW s.v IS NULL;']);
});

it.each([
	{ materialized: true, change: { old: undefined, new: true }, kind: 'VIEW' },
	{ materialized: false, change: { old: true, new: false }, kind: 'MATERIALIZED VIEW' },
])('alters the kind of view that the database still holds: $kind', ({ materialized, change, kind }) => {
	const compMod = {
		keyspaceName: 's',
		materialized: change,
		name: { old: 'v_old', new: 'v' },
		description: { old: 'a', new: 'Sales' },
	};
	const { renameViewScripts, restViewScripts } = getModifyViewScriptDtos(
		view({ name: 'v', materialized, compMod, role: { compMod } }),
	);

	expect([...renameViewScripts, ...restViewScripts].map(dto => dto.script)).toEqual([
		`ALTER ${kind} IF EXISTS s.v_old RENAME TO v;`,
		`COMMENT ON ${kind} s.v IS 'Sales';`,
	]);
});
