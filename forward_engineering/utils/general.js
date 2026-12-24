/*
 * Copyright © 2016-2021 by IntegrIT S.A. dba Hackolade.  All rights reserved.
 *
 * The copyright to the computer software herein is the property of IntegrIT S.A.
 * The software may be used and/or copied only with the written permission of
 * IntegrIT S.A. or in accordance with the terms and conditions stipulated in
 * the agreement/contract under which the software has been supplied.
 */

const _ = require('lodash');
const { AlterCollectionDto, AlterCollectionRoleDto } = require('../alterScript/types/AlterCollectionDto');
const { ReservedWordsAsArray } = require('../enums/reservedWords');

const MUST_BE_ESCAPED = /[\t\n'\\\f\r]/gm;
const ESCAPE_MAP = {
	'\n': '\\n',
	'\t': '\\t',
	'\r': '\\r',
	'\f': '\\f',
	'\\': '\\\\',
	"'": "\\'",
};

const getDbName = containerData => {
	return _.get(containerData, '[0].code') || _.get(containerData, '[0].name', '');
};

const getEntityName = entityData =>
	entityData?.compMod?.code?.new ||
	entityData?.code ||
	entityData?.compMod?.collectionName?.new ||
	entityData?.collectionName ||
	entityData?.compMod?.name?.new ||
	entityData?.name ||
	'';

const getViewName = view => {
	return (view && (view.code || view.name)) || '';
};

const getDbData = containerData => {
	return { ..._.get(containerData, '[0]', {}), name: getDbName(containerData) };
};

const getViewOn = viewData => _.get(viewData, '[0].viewOn');

const tab = (text, tab = '\t') => {
	return text
		.split('\n')
		.map(line => tab + line)
		.join('\n');
};

const hasType = (types, type) => {
	return Object.keys(types).map(_.toLower).includes(_.toLower(type));
};

/**
 * @param collection {AlterCollectionDto}
 * @return {AlterCollectionDto & AlterCollectionRoleDto}
 * */
const getSchemaOfAlterCollection = collection => {
	return { ...collection, ...(_.omit(collection?.role, 'properties') || {}) };
};

/**
 * @param collectionSchema {AlterCollectionDto & AlterCollectionRoleDto}
 * @return {string}
 * */
const getFullCollectionName = collectionSchema => {
	const collectionName = getEntityName(collectionSchema);
	const bucketName = collectionSchema.compMod?.keyspaceName;
	return getNamePrefixedWithSchemaName(collectionName, bucketName);
};

const clean = obj =>
	Object.entries(obj)
		.filter(([name, value]) => !_.isNil(value))
		.reduce(
			(result, [name, value]) => ({
				...result,
				[name]: value,
			}),
			{},
		);

const checkAllKeysActivated = keys => {
	return keys.every(key => _.get(key, 'isActivated', true));
};

/**
 * @param keys {Array<{
 *     isActivated: boolean,
 * }>}
 * */
const checkAllKeysDeactivated = keys => {
	return keys.length ? keys.every(key => !_.get(key, 'isActivated', true)) : false;
};

const divideIntoActivatedAndDeactivated = (items, mapFunction) => {
	const activatedItems = items.filter(item => _.get(item, 'isActivated', true)).map(mapFunction);
	const deactivatedItems = items.filter(item => !_.get(item, 'isActivated', true)).map(mapFunction);

	return { activatedItems, deactivatedItems };
};

const commentIfDeactivated = (statement, { isActivated, isPartOfLine, inlineComment = '--' }) => {
	if (!statement) {
		return '';
	}
	if (isActivated !== false) {
		return statement;
	}
	if (isPartOfLine) {
		return '/* ' + statement + ' */';
	} else if (statement.includes('\n')) {
		return '/*\n' + statement + ' */\n';
	} else {
		return inlineComment + ' ' + statement;
	}
};

const wrap = (str, start = "'", end = "'") => {
	const firstChar = str[0];
	const lastChar = str[str.length - 1];

	if (lastChar === start && firstChar === end) {
		return str;
	} else {
		return `${start}${str}${end}`;
	}
};

const addCommaPrefix = (string, shouldAddComma) => (shouldAddComma ? `,${string}` : string);

const checkFieldPropertiesChanged = (compMod, propertiesToCheck) => {
	return propertiesToCheck.some(prop => compMod?.oldField[prop] !== compMod?.newField[prop]);
};

const getFullTableName = collection => {
	const collectionSchema = { ...collection, ...(_.omit(collection?.role, 'properties') || {}) };
	const tableName = getEntityName(collectionSchema);
	const schemaName = getSchemaNameFromCollection({ collection: collectionSchema });
	return getNamePrefixedWithSchemaName(tableName, schemaName);
};

const getSchemaNameFromCollection = ({ collection }) => {
	return collection.compMod?.keyspaceName;
};

const getFullColumnName = (collection, columnName) => {
	const fullTableName = getFullTableName(collection);
	return `${fullTableName}.${wrapInQuotes(columnName)}`;
};

const getFullViewName = view => {
	const viewSchema = { ...view, ...(_.omit(view?.role, 'properties') || {}) };
	const viewName = getViewName(viewSchema);
	const schemaName = viewSchema.compMod?.keyspaceName;
	return getNamePrefixedWithSchemaName(viewName, schemaName);
};

/**
 * @param udt {Object}
 * @return {string}
 * */
const getUdtName = udt => {
	return udt.code || udt.name;
};

const getDbVersion = (dbVersion = '') => {
	const version = dbVersion.match(/\d+/);

	return Number(_.get(version, [0], 0));
};

const prepareComment = (comment = '') => comment.replaceAll(MUST_BE_ESCAPED, ch => ESCAPE_MAP[ch]);

const wrapComment = (comment = '') => {
	const shouldBeEscaped = MUST_BE_ESCAPED.test(comment);
	return shouldBeEscaped ? `E'${prepareComment(comment)}'` : `'${comment}'`;
};

const getFunctionArguments = functionArguments => {
	return _.map(functionArguments, arg => {
		const defaultExpression = arg.defaultExpression ? `DEFAULT ${arg.defaultExpression}` : '';

		return _.trim(`${arg.argumentMode} ${arg.argumentName || ''} ${arg.argumentType} ${defaultExpression}`);
	}).join(', ');
};

const getNamePrefixedWithSchemaName = (name, schemaName) => {
	if (schemaName) {
		return `${wrapInQuotes(schemaName)}.${wrapInQuotes(name)}`;
	}

	return wrapInQuotes(name);
};

const shouldNameBeEscaped = ({ name }) => /\s|\W/.test(name) || _.includes(ReservedWordsAsArray, _.toUpper(name));

const wrapInQuotes = name => (shouldNameBeEscaped({ name }) ? `"${name}"` : name);

const wrapInSingleQuotes = ({ name }) => (shouldNameBeEscaped({ name }) ? `'${name}'` : name);

const columnMapToString = ({ name }) => wrapInQuotes(name);

const getColumnsList = (columns, isAllColumnsDeactivated, isParentActivated, mapColumn = columnMapToString) => {
	const dividedColumns = divideIntoActivatedAndDeactivated(columns, mapColumn);
	const deactivatedColumnsAsString = dividedColumns?.deactivatedItems?.length
		? commentIfDeactivated(dividedColumns.deactivatedItems.join(', '), {
				isActivated: false,
				isPartOfLine: true,
			})
		: '';

	return !isAllColumnsDeactivated && isParentActivated
		? ' (' + dividedColumns.activatedItems.join(', ') + deactivatedColumnsAsString + ')'
		: ' (' + columns.map(mapColumn).join(', ') + ')';
};

const getMultilineColumnsList = ({
	columns,
	isAllColumnsDeactivated,
	isParentActivated,
	mapColumn = columnMapToString,
}) => {
	const shouldCommentDeactivated = !isAllColumnsDeactivated && isParentActivated;
	const { activatedItems, deactivatedItems } = divideIntoActivatedAndDeactivated(columns, mapColumn);
	const items = shouldCommentDeactivated ? activatedItems : columns.map(mapColumn);
	const deactivatedItemsComment =
		shouldCommentDeactivated && deactivatedItems.length ? `\n\t\t/* ${deactivatedItems.join(', ')} */` : '';

	return ` (\n\t\t${items.join(',\n\t\t')}${deactivatedItemsComment}\n\t)`;
};

const getKeyWithAlias = key => {
	if (!key) {
		return '';
	}

	if (key.alias) {
		return `${wrapInQuotes(key.name)} as ${wrapInQuotes(key.alias)}`;
	} else {
		return wrapInQuotes(key.name);
	}
};

const getViewData = keys => {
	if (!Array.isArray(keys)) {
		return { tables: [], columns: [] };
	}

	return keys.reduce(
		(result, key) => {
			if (!key.tableName) {
				result.columns.push(getKeyWithAlias(key));

				return result;
			}

			const tableName = getNamePrefixedWithSchemaName(key.tableName, key.dbName);

			if (!result.tables.includes(tableName)) {
				result.tables.push(tableName);
			}

			result.columns.push({
				statement: `${tableName}.${getKeyWithAlias(key)}`,
				isActivated: key.isActivated,
			});

			return result;
		},
		{
			tables: [],
			columns: [],
		},
	);
};

const getGroupItemsByCompMode = ({ newItems = [], oldItems = [] }) => {
	const addedItems = newItems.filter(newItem => !oldItems.some(item => item.id === newItem.id));
	const removedItems = [];
	const modifiedItems = [];

	oldItems.forEach(oldItem => {
		const newItem = newItems.find(item => item.id === oldItem.id);
		if (!newItem) {
			removedItems.push(oldItem);
		} else if (!_.isEqual(newItem, oldItem)) {
			modifiedItems.push(newItem);
		}
	});

	return {
		added: addedItems,
		removed: removedItems,
		modified: modifiedItems,
	};
};

const isObjectInDeltaModelActivated = modelObject => {
	return modelObject.compMod?.isActivated?.new ?? modelObject.role?.isActivated;
};

const isParentContainerActivated = collection => {
	return (
		collection?.compMod?.bucketProperties?.isActivated ?? collection?.role?.compMod?.bucketProperties?.isActivated
	);
};

/**
 * @param {Object} view
 * @returns {Record<string, Object>}
 */
const getCollectionRefsDefinitionsMap = view =>
	view.compMod?.collectionData?.collectionRefsDefinitionsMap ||
	view.role?.compMod?.collectionData?.collectionRefsDefinitionsMap ||
	{};

/**
 * Resolve source table/schema/field refs for a view column.
 *
 * @param {Object} column
 * @param {Record<string, Object>} [collectionRefsDefinitionsMap]
 * @returns {Object}
 */
const getViewColumnSource = (column, collectionRefsDefinitionsMap = {}) =>
	collectionRefsDefinitionsMap[column?.refId] ||
	Object.values(collectionRefsDefinitionsMap).find(
		item => item.definitionId === column?.GUID || item.definitionId === column?.ref,
	) ||
	{};

/**
 * Shared source activation for CREATE VIEW (hydrateViewColumn) and view activation.
 * Accepts either map source `{ collection, bucket, definition }` or hydrate payload
 * `{ entityData, containerData, definition }`.
 *
 * @param {Object} [source]
 * @returns {boolean}
 */
const isViewColumnSourceActivated = (source = {}) => {
	const sourceCollection = source.collection?.[0] ?? source.entityData?.[0] ?? {};
	const sourceBucket = source.bucket?.[0] ?? source.containerData?.[0] ?? {};
	const sourceDefinition = source.definition ?? {};

	return (
		sourceCollection.isActivated !== false &&
		sourceBucket.isActivated !== false &&
		sourceDefinition.isActivated !== false
	);
};

/**
 * A view column is active only when it, its source table/schema, and its source field are active.
 *
 * @param {Object} column
 * @param {Record<string, Object>} [collectionRefsDefinitionsMap]
 * @returns {boolean}
 */
const isViewColumnActivated = (column, collectionRefsDefinitionsMap = {}) => {
	if (column?.isActivated === false) {
		return false;
	}

	return isViewColumnSourceActivated(getViewColumnSource(column, collectionRefsDefinitionsMap));
};

/**
 * Whether view DDL (CREATE VIEW, COMMENT ON VIEW, other ALTER VIEW) should stay uncommented.
 * Checks: parent container, view, and custom SELECT or at least one active view column
 * (including source collection/schema/field). Also accepts hydrated `keys` from CREATE VIEW.
 *
 * @param {Object} [view]
 * @param {Object} [options]
 * @param {boolean} [options.isActivated] Explicit view-level flag (CREATE FE third arg)
 * @param {boolean} [options.isContainerActivated] Explicit container flag
 * @param {Record<string, Object>} [options.collectionRefsDefinitionsMap] Explicit source map (CREATE FE)
 * @returns {boolean}
 */
const isViewActivated = (
	view = {},
	{ isActivated, isContainerActivated, collectionRefsDefinitionsMap: refsMap } = {},
) => {
	const containerActivated = isContainerActivated ?? isParentContainerActivated(view);
	if (containerActivated === false) {
		return false;
	}

	const viewActivated =
		isActivated ?? view.compMod?.isActivated?.new ?? view.role?.isActivated ?? view.isActivated ?? true;
	if (viewActivated === false) {
		return false;
	}

	const selectStatement = view.selectStatement ?? view.role?.selectStatement ?? '';
	if (_.trim(selectStatement)) {
		return true;
	}

	const collectionRefsDefinitionsMap = refsMap || getCollectionRefsDefinitionsMap(view);
	const columns = Object.values(view.properties || view.role?.properties || {});
	if (columns.length) {
		return columns.some(column => isViewColumnActivated(column, collectionRefsDefinitionsMap));
	}

	if (Array.isArray(view.keys) && view.keys.length) {
		return view.keys.some(key => key.isActivated !== false);
	}

	return true;
};

const getId = entity => entity.id || entity.role.id;

const isMaterializedView = view => {
	const change = view.compMod?.materialized;

	return Boolean(change ? change.old : view.materialized);
};

module.exports = {
	isMaterializedView,
	getDbName,
	getDbData,
	getEntityName,
	getViewName,
	getViewOn,
	tab,
	hasType,
	clean,
	checkAllKeysActivated,
	checkAllKeysDeactivated,
	divideIntoActivatedAndDeactivated,
	commentIfDeactivated,
	wrap,
	checkFieldPropertiesChanged,
	getFullTableName,
	getFullColumnName,
	getFullViewName,
	getUdtName,
	getDbVersion,
	wrapComment,
	getFunctionArguments,
	getNamePrefixedWithSchemaName,
	wrapInQuotes,
	getColumnsList,
	getMultilineColumnsList,
	getViewData,
	getSchemaOfAlterCollection,
	getFullCollectionName,
	getSchemaNameFromCollection,
	getGroupItemsByCompMode,
	wrapInSingleQuotes,
	addCommaPrefix,
	isObjectInDeltaModelActivated,
	isParentContainerActivated,
	getCollectionRefsDefinitionsMap,
	getViewColumnSource,
	isViewColumnSourceActivated,
	isViewColumnActivated,
	isViewActivated,
	getId,
};
