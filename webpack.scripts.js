const defaultConfig = require('@wordpress/scripts/config/webpack.config');
const DependencyExtractionWebpackPlugin = require('@wordpress/dependency-extraction-webpack-plugin');
const path = require('path');

/**
 * WordPress packages (`@wordpress/*`) to bundle rather than load from core.
 *
 * `@wordpress/media-fields` has no core script handle (core's own screens
 * bundle it, like DataViews), so externalizing it would make the audit
 * script depend on a `wp-media-fields` handle WordPress never registers —
 * and WordPress skips a script with a missing dependency.
 */
const BUNDLED = ['@wordpress/media-fields'];

module.exports = {
	...defaultConfig,
	entry: {
		...defaultConfig.entry,
		'media-library': path.resolve(__dirname, 'src/media-library/index.js'),
		editor: path.resolve(__dirname, 'src/editor.js'),
		'media-audit': path.resolve(__dirname, 'src/media-audit/index.js'),
	},
	output: {
		...defaultConfig.output,
		path: path.resolve(__dirname, 'build'),
		filename: '[name].js',
	},
	plugins: [
		...defaultConfig.plugins.filter(
			plugin => !(plugin instanceof DependencyExtractionWebpackPlugin)
		),
		new DependencyExtractionWebpackPlugin({
			requestToExternal(request) {
				if (BUNDLED.some(pkg => request === pkg || request.startsWith(`${pkg}/`))) {
					return false;
				}
				// Undefined falls through to the plugin's default mapping.
				return undefined;
			},
		}),
	],
};
