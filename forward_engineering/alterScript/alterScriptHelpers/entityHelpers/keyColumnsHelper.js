const _ = require('lodash');
const keyHelper = require('../../../ddlProvider/ddlHelpers/keyHelper');

/**
 * @typedef {import('../../types/AlterCollectionDto').AlterCollectionDto} AlterCollectionDto
 */

/**
 * @param {Array<{ id: string, code: string, name: string, isActivated: boolean }>} properties
 * @return {Object}
 * */
const getColumnsByName = properties => {
	return Object.fromEntries(
		properties.map(({ id, code, name, isActivated }) => [code || name, { GUID: id, isActivated }]),
	);
};

/**
 * Studio puts the columns of one model in the role and the columns of the other one in newProperties or oldProperties.
 *
 * @param {AlterCollectionDto} collection
 * @return {{ oldColumns: Object, newColumns: Object }}
 * */
const getComparedColumns = collection => {
	const { properties = {}, compMod } = collection.role || {};

	return {
		oldColumns: compMod?.oldProperties ? getColumnsByName(compMod.oldProperties) : properties,
		newColumns: compMod?.newProperties ? getColumnsByName(compMod.newProperties) : properties,
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @return {Map<string, string>}
 * */
const getNewIdsByOldIds = collection => {
	const { oldIdToNameHashTable, newIdToNameHashTable } = collection.role?.compMod || {};
	const areModelsComparedByName = Boolean(oldIdToNameHashTable || newIdToNameHashTable);

	if (!areModelsComparedByName) {
		return new Map();
	}
	const { oldColumns, newColumns } = getComparedColumns(collection);

	return new Map(Object.entries(oldColumns).map(([name, { GUID }]) => [GUID, newColumns[name]?.GUID || GUID]));
};

/**
 * Models that are compared by name can have different ids for the same column. The returned collection only has the
 * new ones. Studio only adds the id tables in this case.
 *
 * @param {AlterCollectionDto} collection
 * @return {AlterCollectionDto}
 * */
const alignColumnIds = collection => {
	const newIdsByOldIds = getNewIdsByOldIds(collection);
	const align = value => _.cloneDeepWith(value, item => newIdsByOldIds.get(item));
	const alignOld = keys => keys && { ...keys, old: align(keys.old) };
	const { role } = collection;
	const { compMod } = role || {};

	return {
		...collection,
		role: {
			...role,
			properties: compMod?.newProperties ? align(role.properties) : role?.properties,
			compMod: {
				...compMod,
				primaryKey: alignOld(compMod?.primaryKey),
				uniqueKey: alignOld(compMod?.uniqueKey),
				Indxs: alignOld(compMod?.Indxs),
			},
		},
	};
};

/**
 * @param {{ keys: Array<{ keyId: string }>, collection: AlterCollectionDto }} params
 * @return {Array<{ name: string, isActivated: boolean }>}
 * */
const getKeyColumns = ({ keys, collection }) => {
	return keyHelper.getExistingKeys(keys, { properties: getComparedColumns(collection).newColumns });
};

/**
 * @param {AlterCollectionDto} collection
 * @return {string[]}
 * */
const getOldKeyConstraintNames = collection => {
	const { compMod, ...role } = collection.role || {};
	const columns = Object.values(compMod?.oldProperties || role.properties || {});
	const columnKeys = columns.flatMap(({ primaryKey, primaryKeyOptions, unique, uniqueKeyOptions }) => [
		...((primaryKey && primaryKeyOptions) || []),
		...((unique && uniqueKeyOptions) || []),
	]);
	const tableKeys = ['primaryKey', 'uniqueKey'].flatMap(
		keyword => (compMod?.[keyword] ? compMod[keyword].old : role[keyword]) || [],
	);

	return _.compact([...columnKeys, ...tableKeys].map(({ constraintName }) => constraintName));
};

module.exports = {
	getComparedColumns,
	getOldKeyConstraintNames,
	alignColumnIds,
	getKeyColumns,
};
