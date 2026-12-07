import { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { useAppTheme } from '../constants';

export const ThemedTextInput = forwardRef<TextInput, TextInputProps>(function ThemedTextInput(
  { style, placeholderTextColor, keyboardAppearance, ...props }, ref,
) {
  const theme = useAppTheme();
  return (
    <TextInput
      {...props}
      ref={ref}
      keyboardAppearance={keyboardAppearance ?? (theme.isDark ? 'dark' : undefined)}
      placeholderTextColor={placeholderTextColor ?? (theme.isDark ? theme.textSecondary : undefined)}
      style={[theme.isDark && { color: props.editable === false ? theme.disabledText : theme.text }, style]}
    />
  );
});
