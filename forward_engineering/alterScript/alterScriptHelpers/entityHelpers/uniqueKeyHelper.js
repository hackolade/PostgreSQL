const _ = require('lodash');
const { AlterScriptDto, SCRIPT_TYPE } = require('../../types/AlterScriptDto');
const {
	AlterCollectionDto,
	AlterCollectionColumnDto,
	AlterCollectionRoleCompModUniqueKeyDto,
	AlterCollectionRoleCompModUniqueKey,
} = require('../../types/AlterCollectionDto');
const { KeyScriptModificationDto } = require('../../types/AlterKeyDto');
const { dropKeyConstraint, alterKeyConstraint } = require('../../../ddlProvider/ddlHelpers/constraintsHelper');
const keyHelper = require('../../../ddlProvider/ddlHelpers/keyHelper');
const {
	getFullCollectionName,
	getSchemaOfAlterCollection,
	getEntityName,
	getDbVersion,
	wrapInQuotes,
	isParentContainerActivated,
	isObjectInDeltaModelActivated,
	getId,
} = require('../../../utils/general');
const { alignColumnIds, getKeyColumns } = require('./keyColumnsHelper');
const { areKeysEqualExceptComment, getModifyKeyCommentScriptDtos } = require('./keyCommentsHelper');

/**
 * @param {AlterCollectionColumnDto | undefined} column
 * @return {boolean}
 * */
const isRegularUniqueKey = column => Boolean(column?.unique && !column.compositeUniqueKey);

/**
 * @param {string} entityName
 * @return {string}
 * */
const getDefaultConstraintName = entityName => {
	return `${entityName}_ukey`;
};

/**
 * @param {AlterCollectionRoleCompModUniqueKeyDto} uniqueKey
 * @param {string} entityName
 * @return {string}
 * */
const getConstraintNameForCompositeUniqueKey = (uniqueKey, entityName) => {
	if (uniqueKey.constraintName) {
		return uniqueKey.constraintName;
	}
	return getDefaultConstraintName(entityName);
};

/**
 * @param {AlterCollectionRoleCompModUniqueKeyDto} uniqueKey
 * @param {string} entityName
 * @param {AlterCollectionDto} entity
 * @param {string} dbVersion
 * @return {{
 *   name: string,
 *   keyType: string,
 *   columns: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   include: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   storageParameters: string,
 *   tablespace: string,
 *   comment?: string,
 * }}
 * */
const getCreateCompositeUniqueKeyDDLProviderConfig = (uniqueKey, entityName, entity, dbVersion) => {
	const constraintName = getConstraintNameForCompositeUniqueKey(uniqueKey, entityName);
	const uniqueColumns = getKeyColumns({ keys: uniqueKey.compositeUniqueKey, collection: entity });

	let storageParameters = '';
	let indexTablespace = '';
	let includeColumns = [];
	let deferrable = uniqueKey.deferrable;
	let deferrableConstraintCheckTime = uniqueKey.deferrableConstraintCheckTime;

	if (uniqueKey.indexStorageParameters) {
		storageParameters = uniqueKey.indexStorageParameters;
	}
	if (uniqueKey.indexTablespace) {
		indexTablespace = uniqueKey.indexTablespace;
	}
	if (uniqueKey.indexInclude) {
		includeColumns = getKeyColumns({ keys: uniqueKey.indexInclude, collection: entity });
	}

	const keyType = keyHelper.getUniqueKeyType(uniqueKey, getDbVersion(dbVersion));

	return {
		name: constraintName,
		keyType,
		columns: uniqueColumns,
		include: includeColumns,
		storageParameters,
		tablespace: indexTablespace,
		comment: uniqueKey.constraintName && uniqueKey.indexComment,
		deferrable,
		deferrableConstraintCheckTime,
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getAddCompositeUniqueKeyScriptDtos = (collection, dbVersion) => {
	/**
	 * @type {AlterCollectionRoleCompModUniqueKey}
	 * */
	const uniqueDto = collection?.role?.compMod?.uniqueKey || {};
	const newUniqueKeys = uniqueDto.new || [];
	const oldUniqueKeys = uniqueDto.old || [];
	const addedUniqueKeys = _.differenceWith(newUniqueKeys, oldUniqueKeys, areKeysEqualExceptComment);

	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return addedUniqueKeys
		.map(newUniqueKey => {
			const ddlConfig = getCreateCompositeUniqueKeyDDLProviderConfig(
				newUniqueKey,
				entityName,
				collection,
				dbVersion,
			);
			if (_.isEmpty(ddlConfig.columns)) {
				return null;
			}
			const statementDto = alterKeyConstraint(fullTableName, isCollectionActivated, ddlConfig);
			return new KeyScriptModificationDto(
				statementDto.statement,
				fullTableName,
				false,
				statementDto.isActivated,
				ddlConfig.name,
			);
		})
		.filter(scriptDto => Boolean(scriptDto?.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @return {Array<KeyScriptModificationDto>}
 * */
const getDropCompositeUniqueKeyScriptDtos = collection => {
	const uniqueDto = collection?.role?.compMod?.uniqueKey || {};
	const newUniqueKeys = uniqueDto.new || [];
	const oldUniqueKeys = uniqueDto.old || [];
	const droppedUniqueKeys = _.differenceWith(oldUniqueKeys, newUniqueKeys, areKeysEqualExceptComment);

	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return droppedUniqueKeys
		.map(oldUniqueKey => {
			let constraintName = getDefaultConstraintName(entityName);
			if (oldUniqueKey.constraintName) {
				constraintName = oldUniqueKey.constraintName;
			}
			const ddlConstraintName = wrapInQuotes(constraintName);
			const script = dropKeyConstraint(fullTableName, ddlConstraintName);
			return new KeyScriptModificationDto(script, fullTableName, true, isCollectionActivated);
		})
		.filter(scriptDto => Boolean(scriptDto.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getModifyCompositeUniqueKeyScriptDtos = (collection, dbVersion) => {
	const dropCompositeUniqueKeyScriptDtos = getDropCompositeUniqueKeyScriptDtos(collection);
	const addCompositeUniqueKeyScriptDtos = getAddCompositeUniqueKeyScriptDtos(collection, dbVersion);

	return [...dropCompositeUniqueKeyScriptDtos, ...addCompositeUniqueKeyScriptDtos].filter(Boolean);
};

/**
 * Older models can have a key on a column that is also in a key of the table. It is not in their scripts,
 * so it only counts when the other model has it too and the table has no key with the same name.
 *
 * @param {{
 *     column: AlterCollectionColumnDto,
 *     otherColumn: AlterCollectionColumnDto,
 *     tableKeys?: AlterCollectionRoleCompModUniqueKeyDto[],
 *     otherTableKeys?: AlterCollectionRoleCompModUniqueKeyDto[],
 * }} params
 * @return {AlterCollectionRoleCompModUniqueKeyDto[]}
 * */
const getTableKeysFromColumn = ({ column, otherColumn, tableKeys = [], otherTableKeys = [] }) => {
	if (!column.unique) {
		return [];
	}
	const otherColumnKeys = (isRegularUniqueKey(otherColumn) && otherColumn.uniqueKeyOptions) || [];
	const names = _.map(tableKeys, 'constraintName');
	const otherNames = _.map([...otherColumnKeys, ...otherTableKeys], 'constraintName');
	const keptNames = _.compact(_.difference(otherNames, names));
	const columnOptions = _.isEmpty(column.uniqueKeyOptions) ? [{}] : column.uniqueKeyOptions;
	const options = isRegularUniqueKey(column)
		? columnOptions
		: columnOptions.filter(({ constraintName }) => keptNames.includes(constraintName));

	return options.map(option => ({ ...option, compositeUniqueKey: [{ keyId: column.GUID }] }));
};

/**
 * @param {AlterCollectionColumnDto} column
 * @return {AlterCollectionColumnDto}
 * */
const withoutColumnKey = column => ({ ...column, unique: false, compositeUniqueKey: true });

/**
 * A key on one column can be on the column in one model and on the table in the other one, so all are compared on the table.
 *
 * @param {AlterCollectionDto} collection
 * @return {AlterCollectionDto}
 * */
const moveUniqueKeysToTable = collection => {
	const { role } = collection;
	const movedColumns = Object.entries(collection.properties || {})
		.map(([name, newColumn]) => {
			const oldName = newColumn.compMod?.oldField?.name;

			return { name, newColumn, oldName, oldColumn: role.properties?.[oldName] };
		})
		.filter(({ newColumn, oldColumn }) => oldColumn && (newColumn.unique || oldColumn.unique));
	const uniqueKey = role.compMod?.uniqueKey;

	return {
		...collection,
		properties: {
			...collection.properties,
			...Object.fromEntries(movedColumns.map(({ name, newColumn }) => [name, withoutColumnKey(newColumn)])),
		},
		role: {
			...role,
			properties: {
				...role.properties,
				...Object.fromEntries(
					movedColumns.map(({ oldName, oldColumn }) => [oldName, withoutColumnKey(oldColumn)]),
				),
			},
			compMod: {
				...role.compMod,
				uniqueKey: {
					old: [
						...movedColumns.flatMap(({ oldColumn, newColumn }) =>
							getTableKeysFromColumn({
								column: oldColumn,
								otherColumn: newColumn,
								tableKeys: uniqueKey?.old,
								otherTableKeys: uniqueKey?.new,
							}),
						),
						...(uniqueKey?.old || []),
					],
					new: [
						...movedColumns.flatMap(({ oldColumn, newColumn }) =>
							getTableKeysFromColumn({
								column: newColumn,
								otherColumn: oldColumn,
								tableKeys: uniqueKey?.new,
								otherTableKeys: uniqueKey?.old,
							}),
						),
						...(uniqueKey?.new || []),
					],
				},
			},
		},
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<AlterScriptDto>}
 * */
const getModifyUniqueKeyConstraintsScriptDtos = ({ collection: comparedCollection, dbVersion }) => {
	const collection = moveUniqueKeysToTable(alignColumnIds(comparedCollection));
	const modifyDtos = getModifyCompositeUniqueKeyScriptDtos(collection, dbVersion);

	const commentDtos = getModifyKeyCommentScriptDtos({
		collection,
		addedConstraintNames: _.compact(modifyDtos.map(dto => dto.addedConstraintName)),
		keywords: {
			flag: 'unique',
			options: 'uniqueKeyOptions',
			entityKeys: 'uniqueKey',
			compositeKey: 'compositeUniqueKey',
		},
	});

	return [...modifyDtos, ...commentDtos]
		.map(dto => {
			return AlterScriptDto.getInstance(
				dto.script,
				dto.isActivated,
				dto.isDropScript,
				SCRIPT_TYPE.alterEntity,
				getId(collection),
			);
		})
		.filter(Boolean);
};

module.exports = {
	getModifyUniqueKeyConstraintsScriptDtos,
};
