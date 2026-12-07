const {
  AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles, withMainActivity,
} = require('expo/config-plugins');

const nightColors = {
  splashscreen_background: '#18232E',
  system_bar_surface: '#243447',
  colorPrimary: '#A8D2FF',
  colorPrimaryDark: '#18232E',
};

function assignColors(config, mod, colors) {
  return mod(config, result => {
    for (const [name, value] of Object.entries(colors)) {
      result.modResults = AndroidConfig.Colors.assignColorValue(result.modResults, { name, value });
    }
    return result;
  });
}

// The activity handles uiMode without recreation. Refresh the navigation icons in the same window.
const systemBars = `
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    updateSystemBarAppearance(newConfig)
  }

  private fun updateSystemBarAppearance(config: Configuration) {
    val isLight = (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES
    val insets = WindowCompat.getInsetsController(window, window.decorView)
    insets.isAppearanceLightStatusBars = isLight
    insets.isAppearanceLightNavigationBars = isLight
    // Android 15+ draws the edge-to-edge app surface behind the bars.
    if (Build.VERSION.SDK_INT < 35) {
      val barSurface = getColor(R.color.system_bar_surface)
      @Suppress("DEPRECATION")
      window.statusBarColor = barSurface
      @Suppress("DEPRECATION")
      window.navigationBarColor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        barSurface
      } else {
        // Pre-O navigation buttons are always light.
        getColor(android.R.color.black)
      }
    }
  }
`;

module.exports = function withSystemBars(config) {
  config = assignColors(config, withAndroidColors, { system_bar_surface: '#FFFFFF' });
  config = assignColors(config, withAndroidColorsNight, nightColors);
  config = withAndroidStyles(config, result => {
    const parent = AndroidConfig.Styles.getAppThemeGroup();
    for (const [name, value, targetApi] of [
      ['android:statusBarColor', '@color/system_bar_surface'],
      ['android:navigationBarColor', '@color/system_bar_surface'],
      ['android:windowBackground', '@color/splashscreen_background'],
      ['android:forceDarkAllowed', 'false', '29'],
    ]) {
      result.modResults = AndroidConfig.Styles.assignStylesValue(result.modResults, { add: true, parent, name, value, targetApi });
    }
    return result;
  });
  return withMainActivity(config, result => {
    const source = result.modResults.contents;
    if (source.includes('private fun updateSystemBarAppearance')) return result;
    const onCreate = /^([ \t]+)super\.onCreate\(null\)[;]?/m;
    if (result.modResults.language !== 'kt' || !onCreate.test(source) || source.includes('override fun onConfigurationChanged')) {
      throw new Error('Review MainActivity system bar handling for the new Android template.');
    }
    result.modResults.contents = source
      .replace(/^(package [^\r\n]+)/m, '$1\n\nimport android.content.res.Configuration\nimport androidx.core.view.WindowCompat')
      .replace(onCreate, '$&\n$1updateSystemBarAppearance(resources.configuration)')
      .replace(/\}\s*$/, systemBars + '}\n');
    return result;
  });
};
