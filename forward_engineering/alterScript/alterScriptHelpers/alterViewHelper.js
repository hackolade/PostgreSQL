const _ = require('lodash');
const { getModifyViewCommentsScriptDtos } = require('./viewHelpers/commentsHelper');
const { getRenameViewScriptDtos } = require('./viewHelpers/nameHelper');
const { AlterScriptDto, SCRIPT_TYPE } = require('../types/AlterScriptDto');
const { wrapInQuotes, getId, isViewActivated, isMaterializedView } = require('../../utils/general');

const getKeys = ({ view, collectionRefsDefinitionsMap, ddlProvider, app }) => {
	const { mapProperties } = app.require('@hackolade/ddl-fe-utils');

	return mapProperties(view, (propertyName, schema) => {
		const definition = collectionRefsDefinitionsMap[schema.refId];

		if (!definition) {
			return ddlProvider.hydrateViewColumn({
				name: propertyName,
				isActivated: schema.isActivated,
			});
		}

		const entityName =
			_.get(definition.collection, '[0].code', '') ||
			_.get(definition.collection, '[0].collectionName', '') ||
			'';
		const dbName = _.get(definition.bucket, '[0].code') || _.get(definition.bucket, '[0].name', '');
		const name = definition.name;

		if (name === propertyName) {
			return ddlProvider.hydrateViewColumn({
				containerData: definition.bucket,
				entityData: definition.collection,
				definition: definition.definition,
				name,
				dbName,
				entityName,
				isActivated: schema.isActivated,
			});
		}

		return ddlProvider.hydrateViewColumn({
			containerData: definition.bucket,
			entityData: definition.collection,
			definition: definition.definition,
			name,
			dbName,
			entityName,
			alias: propertyName,
			isActivated: schema.isActivated,
		});
	});
};

/**
 * @return {(view: Object) => AlterScriptDto | undefined}
 * */
const getAddViewScriptDto = app => view => {
	const ddlProvider = require('../../ddlProvider/ddlProvider')(null, null, app);

	const viewData = {
		name: view.code || view.name,
		keys: getKeys({
			view,
			collectionRefsDefinitionsMap: view.compMod?.collectionData?.collectionRefsDefinitionsMap ?? {},
			ddlProvider,
			app,
		}),
		schemaData: { schemaName: '' },
	};
	const hydratedView = ddlProvider.hydrateView({ viewData, entityData: [view] });

	const viewActivated = isViewActivated(view);
	const script = ddlProvider.createView(hydratedView, {}, viewActivated);
	return AlterScriptDto.getInstance(script, viewActivated, false, SCRIPT_TYPE.createView, getId(view));
};

/**
 * @return {(view: Object) => AlterScriptDto | undefined}
 * */
const getDeleteViewScriptDto = app => view => {
	const ddlProvider = require('../../ddlProvider/ddlProvider')(null, null, app);
	const viewName = wrapInQuotes(view.code || view.name);

	const script = isMaterializedView(view)
		? ddlProvider.dropMaterializedView(viewName)
		: ddlProvider.dropView(viewName);
	return AlterScriptDto.getInstance(script, isViewActivated(view), true, SCRIPT_TYPE.dropView, getId(view));
};

/**
 * @param {Object} view
 * @return {AlterScriptDto[]}
 * */
const getModifyViewScriptDtos = view => {
	const renameViewScriptDtos = getRenameViewScriptDtos(view);
	const modifyCommentsScriptDtos = getModifyViewCommentsScriptDtos(view);

	return {
		renameViewScripts: renameViewScriptDtos.filter(Boolean),
		restViewScripts: modifyCommentsScriptDtos.filter(Boolean),
	};
};

module.exports = {
	getAddViewScriptDto,
	getDeleteViewScriptDto,
	getModifyViewScriptDtos,
};
