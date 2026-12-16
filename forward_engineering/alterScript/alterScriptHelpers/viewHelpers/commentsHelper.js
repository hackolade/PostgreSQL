const { AlterScriptDto, SCRIPT_TYPE } = require('../../types/AlterScriptDto');
const { getFullViewName, wrapComment, isViewActivated, getId, isMaterializedView } = require('../../../utils/general');
const assignTemplates = require('../../../utils/assignTemplates');
const templates = require('../../../ddlProvider/templates');

const extractDescription = view => {
	return view?.role?.compMod?.description || {};
};

/**
 * @param {Object} view
 * @param {string} comment
 * @return string
 * */
const updateViewComment = (view, comment) => {
	const template = isMaterializedView(view)
		? templates.updateCommentOnMaterializedView
		: templates.updateCommentOnView;
	return assignTemplates(template, { viewName: getFullViewName(view), comment });
};

/**
 * @param {Object} view
 * @return {AlterScriptDto | undefined}
 * */
const getUpsertCommentsScriptDto = view => {
	const description = extractDescription(view);
	if (description.new && description.new !== description.old) {
		const script = updateViewComment(view, wrapComment(description.new));
		return AlterScriptDto.getInstance(script, isViewActivated(view), false, SCRIPT_TYPE.alterView, getId(view));
	}
	return undefined;
};

/**
 * @param {Object} view
 * @return {AlterScriptDto | undefined}
 * */
const getDropCommentsScriptDto = view => {
	const description = extractDescription(view);

	if (description.old && !description.new) {
		const script = updateViewComment(view, 'NULL');
		return AlterScriptDto.getInstance(script, isViewActivated(view), true, SCRIPT_TYPE.alterView, getId(view));
	}
	return undefined;
};

/**
 * @param {Object} view
 * @return {AlterScriptDto[]}
 * */
const getModifyViewCommentsScriptDtos = view => {
	const upsertCommentScript = getUpsertCommentsScriptDto(view);
	const dropCommentScript = getDropCommentsScriptDto(view);
	return [upsertCommentScript, dropCommentScript].filter(Boolean);
};

module.exports = {
	getModifyViewCommentsScriptDtos,
};
