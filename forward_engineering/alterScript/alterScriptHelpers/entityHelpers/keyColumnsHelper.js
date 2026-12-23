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
	const { oldColumns, newColumns } = getComparedColumns(collection);
	const newIds = new Set(Object.values(newColumns).map(({ GUID }) => GUID));
	const areIdsComparable = Object.values(oldColumns).some(({ GUID }) => newIds.has(GUID));

	if (areIdsComparable) {
		return new Map();
	}
	const newNamesByOldNames = Object.fromEntries(
		_.map(collection.properties, ({ compMod }) => [compMod?.oldField?.name, compMod?.newField?.name]),
	);

	return new Map(
		Object.entries(oldColumns).map(([oldName, { GUID }]) => {
			const newName = newNamesByOldNames[oldName] || oldName;

			return [GUID, newColumns[newName]?.GUID || GUID];
		}),
	);
};

/**
 * The two compared models can have different ids for the same column. The returned collection only has the new ones.
 * When the models share ids, a column can have the name of a deleted one, so only the ids tell them apart.
 *
 * @param {AlterCollectionDto} collection
 * @return {AlterCollectionDto}
 * */
const alignColumnIds = collection => {
	const newIdsByOldIds = getNewIdsByOldIds(collection);
	const align = value => _.cloneDeepWith(value, item => newIdsByOldIds.get(item));
	const { role } = collection;

	return {
		...collection,
		role: {
			...role,
			properties: align(role?.properties),
			compMod: {
				...role?.compMod,
				primaryKey: align(role?.compMod?.primaryKey),
				uniqueKey: align(role?.compMod?.uniqueKey),
				Indxs: align(role?.compMod?.Indxs),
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
