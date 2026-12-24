const _ = require('lodash');
const { clearEmptyPropertiesInObject, wrapInQuotes } = require('./common');
const { prepareStorageParameters } = require('./tableHelper');
const { TABLE_TYPE } = require('../../constants/tableType');

const VIEW_SUFFIX = ' (v)';

const isViewByTableType = table_type => [TABLE_TYPE.view, TABLE_TYPE.materializedView].includes(table_type);
const isViewByName = name => _.endsWith(name, VIEW_SUFFIX);
const removeViewNameSuffix = name => name.slice(0, -VIEW_SUFFIX.length);
const setViewSuffix = name => `${name}${VIEW_SUFFIX}`;

const getViewSelectStatement = ({ viewData, viewDefinitionFallback }) => {
	const definition = _.trim(viewData?.view_definition || viewDefinitionFallback?.definition);

	return _.trimEnd(definition, ';');
};

const generateCreateViewScript = (viewName, selectStatement) => {
	if (!selectStatement) {
		return '';
	}

	return `CREATE VIEW ${wrapInQuotes(viewName)} AS ${selectStatement};`;
};

const prepareViewData = ({ viewData, viewOptions, triggers, tableToastOptions, selectStatement }) => {
	const options = _.fromPairs(_.map(viewOptions?.view_options, splitByEqualitySymbol));
	const checkOption = viewData?.check_option ?? (options.check_option && _.toUpper(options.check_option));
	const data = {
		selectStatement,
		withCheckOption: hasCheckOption(checkOption),
		checkTestingScope: getCheckTestingScope(checkOption),
		viewOptions: _.omit(options, 'check_option'),
		temporary: viewOptions?.persistence === 't',
		recursive: isViewRecursive(selectStatement),
		description: viewOptions?.description,
		triggers,
		...prepareMaterializedViewData({ viewData, viewOptions, tableToastOptions }),
	};
	return clearEmptyPropertiesInObject(data);
};

const prepareMaterializedViewData = ({ viewData, viewOptions, tableToastOptions }) => {
	return {
		...(viewData?.table_type && { materialized: viewData.table_type === TABLE_TYPE.materializedView }),
		...(viewData?.view_tablespace_name && { view_tablespace_name: viewData.view_tablespace_name }),
		...(viewData?.is_populated && { withDataOption: viewData.is_populated }),
		...(viewOptions?.view_options && {
			storage_parameter: prepareStorageParameters(viewOptions.view_options, tableToastOptions),
		}),
	};
};

const hasCheckOption = check_option => Boolean(check_option) && check_option !== 'NONE';

const getCheckTestingScope = check_option => {
	if (check_option === 'NONE') {
		return '';
	}

	return check_option;
};

const isViewRecursive = viewDefinition => {
	return _.startsWith(_.trim(viewDefinition), 'WITH RECURSIVE');
};

const splitByEqualitySymbol = item => _.split(item, '=');

module.exports = {
	isViewByTableType,
	isViewByName,
	removeViewNameSuffix,
	getViewSelectStatement,
	generateCreateViewScript,
	setViewSuffix,
	prepareViewData,
};
