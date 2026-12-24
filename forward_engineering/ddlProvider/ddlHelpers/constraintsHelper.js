const _ = require('lodash');
const {
	commentIfDeactivated,
	checkAllKeysDeactivated,
	getColumnsList,
	getMultilineColumnsList,
	wrapInQuotes,
	wrapComment,
} = require('../../utils/general');
const assignTemplates = require('../../utils/assignTemplates');
const templates = require('../templates');

const generateConstraintsString = ({
	dividedConstraints,
	isParentActivated,
	activatedConstraintsPrefix = ',\n\t',
	deactivatedConstraintsPrefix = '\n\t',
}) => {
	const deactivatedItemsAsString = commentIfDeactivated((dividedConstraints?.deactivatedItems || []).join(',\n\t'), {
		isActivated: !isParentActivated,
		isPartOfLine: true,
	});
	const activatedConstraints = dividedConstraints?.activatedItems?.length
		? activatedConstraintsPrefix + dividedConstraints.activatedItems.join(',\n\t')
		: '';

	const deactivatedConstraints = dividedConstraints?.deactivatedItems?.length
		? deactivatedConstraintsPrefix + deactivatedItemsAsString
		: '';

	return activatedConstraints + deactivatedConstraints;
};

const foreignKeysToString = keys => {
	if (Array.isArray(keys)) {
		const activatedKeys = keys
			.filter(key => _.get(key, 'isActivated', true))
			.map(key => wrapInQuotes(_.trim(key.name)));
		const deactivatedKeys = keys
			.filter(key => !_.get(key, 'isActivated', true))
			.map(key => wrapInQuotes(_.trim(key.name)));
		const deactivatedKeysAsString = deactivatedKeys.length
			? commentIfDeactivated(deactivatedKeys, { isActivated: false, isPartOfLine: true })
			: '';

		return activatedKeys.join(', ') + deactivatedKeysAsString;
	}
	return keys;
};

const foreignActiveKeysToString = keys => {
	return keys.map(key => _.trim(key.name)).join(', ');
};

const getMultilineForeignKeys = ({ keys, areKeysActivated }) => {
	return getMultilineColumnsList({
		columns: keys,
		isAllColumnsDeactivated: !areKeysActivated,
		isParentActivated: true,
		mapColumn: ({ name }) => wrapInQuotes(_.trim(name)),
	});
};

/**
 * @param templates {Object}
 * @param isParentActivated {boolean}
 * @param options {{ isMultiline?: boolean }}
 * @return {(
 *     keyData: {
 *         name: string,
 *         keyType: string,
 *         columns: Array<{
 *      		isActivated: boolean,
 *      		name: string,
 *  	   }>,
 *         include: Array<{
 *              isActivated: boolean,
 *              name: string,
 *         }>,
 *         storageParameters: string,
 *         tablespace: string,
 *     }
 * ) => {
 *     statement: string,
 *     isActivated: boolean,
 * }}
 * */
const createKeyConstraint =
	(templates, isParentActivated, { isMultiline = false } = {}) =>
	keyData => {
		const separator = isMultiline ? '\n\t' : ' ';
		const constraintName = wrapInQuotes(_.trim(keyData.name));
		const isAllColumnsDeactivated = checkAllKeysDeactivated(keyData.columns || []);
		const getColumns = columns =>
			isMultiline
				? getMultilineColumnsList({ columns, isAllColumnsDeactivated, isParentActivated })
				: getColumnsList(columns, isAllColumnsDeactivated, isParentActivated);
		const columns = !_.isEmpty(keyData.columns) ? getColumns(keyData.columns) : '';
		const includeNonKey = keyData.include.length ? `${separator}INCLUDE${getColumns(keyData.include)}` : '';
		const storageParameters = keyData.storageParameters ? `${separator}WITH (${keyData.storageParameters})` : '';
		const tablespace = keyData.tablespace
			? `${separator}USING INDEX TABLESPACE ${wrapInQuotes(keyData.tablespace)}`
			: '';
		const deferrable = keyData?.deferrable ? `${separator}${keyData.deferrable}` : '';
		const deferrableConstraintCheckTime =
			keyData?.deferrable === 'DEFERRABLE' && keyData?.deferrableConstraintCheckTime
				? ` ${keyData?.deferrableConstraintCheckTime}`
				: '';

		return {
			statement: assignTemplates(templates.createKeyConstraint, {
				constraintName: keyData.name ? `CONSTRAINT ${constraintName}${separator}` : '',
				keyType: keyData.keyType,
				columns,
				includeNonKey,
				storageParameters,
				tablespace,
				deferrable,
				deferrableConstraintCheckTime,
			}),
			isActivated: !isAllColumnsDeactivated && isParentActivated,
		};
	};

/**
 * @param {{ constraintName?: string, tableName: string, comment?: string, isRemoved?: boolean }} params
 * @returns {string}
 */
const getCommentOnConstraintStatement = ({ constraintName, tableName, comment, isRemoved = false }) => {
	if (!constraintName || (!comment && !isRemoved)) {
		return '';
	}

	return assignTemplates(templates.comment, {
		object: 'CONSTRAINT',
		objectName: `${wrapInQuotes(_.trim(constraintName))} ON ${tableName}`,
		comment: isRemoved ? 'NULL' : wrapComment(comment),
	});
};

/**
 * @param {{ keyConstraints: object[], tableName: string, isParentActivated: boolean }} params
 * @returns {string}
 */
const getKeyConstraintComments = ({ keyConstraints, tableName, isParentActivated }) => {
	return keyConstraints
		.filter(({ errorMessage }) => !errorMessage)
		.map(({ name, comment, columns }) =>
			commentIfDeactivated(getCommentOnConstraintStatement({ constraintName: name, tableName, comment }), {
				isActivated: !isParentActivated || !checkAllKeysDeactivated(columns),
			}),
		)
		.filter(Boolean)
		.join('\n');
};

/**
 * Cleans the check constraint expression by removing surrounding parentheses and trimming whitespace.
 * @param expression {string}
 * @returns string
 */
const cleanCheckConstraint = (expression = '') => _.trim(expression).replace(/^\(([\s\S]*)\)$/, '$1');

/**
 * Creates an inline check constraint statement.
 * @param checkConstraint {{
 *     name?: string,
 *     expression?: string,
 *     noInherit?: boolean,
 * }}
 * @returns string
 */
const createInlineCheckConstraint = checkConstraint => {
	if (!checkConstraint?.expression) {
		return '';
	}

	return ` CHECK (${cleanCheckConstraint(checkConstraint.expression)})${checkConstraint?.noInherit ? ' NO INHERIT' : ''}`;
};

/**
 * @param tableName {string}
 * @param isParentActivated {boolean}
 * @param keyData {{
 *         name: string,
 *         keyType: string,
 *         columns: Array<{
 *      		isActivated: boolean,
 *      		name: string,
 *  	   }>,
 *         include: Array<{
 *              isActivated: boolean,
 *              name: string,
 *         }>,
 *         storageParameters: string,
 *         tablespace: string,
 *         comment?: string,
 * }}
 * @return {{
 *     statement: string,
 *     isActivated: boolean,
 * }}
 * */
const alterKeyConstraint = (tableName, isParentActivated, keyData) => {
	const constraintStatementDto = createKeyConstraint(templates, isParentActivated, { isMultiline: true })(keyData);
	const addConstraintStatement = assignTemplates(templates.addPkConstraint, {
		constraintStatement: constraintStatementDto.statement.trim(),
		tableName,
	});
	const commentStatement = getCommentOnConstraintStatement({
		constraintName: keyData.name,
		tableName,
		comment: keyData.comment,
	});

	return {
		statement: commentStatement ? `${addConstraintStatement}\n${commentStatement}` : addConstraintStatement,
		isActivated: constraintStatementDto.isActivated,
	};
};

/**
 * @param tableName {string}
 * @param constraintName {string}
 * */
const dropKeyConstraint = (tableName, constraintName) => {
	const templatesConfig = {
		tableName,
		constraintName,
	};
	return assignTemplates(templates.dropConstraint, templatesConfig);
};

const getConstraintsWarnings = (invalidConstraints = []) => {
	if (_.isEmpty(invalidConstraints)) {
		return '';
	}

	return (
		'\n\t' +
		invalidConstraints
			.map(keyData => {
				const constraintName = keyData.name ? ` [constraint name: ${keyData.name}]` : '';

				return `-- ${keyData.errorMessage}${constraintName}`;
			})
			.join('\n\t')
	);
};

/**
 * @param relationshipCustomProperties {{
 *     relationshipOnDelete?: string,
 *     relationshipOnUpdate?: string,
 *     relationshipMatch?: string,
 *     deferrable?: "" | "DEFERRABLE" | "NOT DEFERRABLE",
 *     deferrableConstraintCheckTime?: "" | "INITIALLY IMMEDIATE" | "INITIALLY DEFERRED",
 * }}
 * @return {{
 *     relationshipOnDelete: string,
 *     relationshipOnUpdate: string,
 *     relationshipMatch: string,
 *     deferrable: string,
 *     deferrableConstraintCheckTime: string,
 * }}
 * */
const additionalPropertiesForForeignKey = relationshipCustomProperties => {
	const foreignOnDelete = _.get(relationshipCustomProperties, 'relationshipOnDelete', '');
	const foreignOnUpdate = _.get(relationshipCustomProperties, 'relationshipOnUpdate', '');
	const foreignMatch = _.get(relationshipCustomProperties, 'relationshipMatch', '');
	const deferrable = _.get(relationshipCustomProperties, 'deferrable', '');
	const deferrableConstraintCheckTime = _.get(relationshipCustomProperties, 'deferrableConstraintCheckTime', '');
	return { foreignOnDelete, foreignOnUpdate, foreignMatch, deferrable, deferrableConstraintCheckTime };
};

module.exports = {
	generateConstraintsString,
	foreignKeysToString,
	foreignActiveKeysToString,
	getMultilineForeignKeys,
	createKeyConstraint,
	alterKeyConstraint,
	dropKeyConstraint,
	getCommentOnConstraintStatement,
	getKeyConstraintComments,
	getConstraintsWarnings,
	additionalPropertiesForForeignKey,
	cleanCheckConstraint,
	createInlineCheckConstraint,
};
