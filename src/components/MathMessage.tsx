import { quizMath } from '../utils/quizMath';
import { memo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import EquationBody from './EquationBody';

type Props = { content: string; style: StyleProp<TextStyle>; choice?: boolean };

export const MathMessage = memo(function MathMessage({ content, style, choice }: Props) {
  content = quizMath(content);
  // Avoid a native web view for ordinary prose.
  if (!/\\[([]|\$\$/.test(content)) return <Text style={style}>{content}</Text>;
  const s = StyleSheet.flatten(style) || {};
  return (
    <View pointerEvents={choice ? 'none' : 'auto'} style={{
      minWidth: 0, flex: s.flex, flexShrink: 1, alignSelf: 'stretch',
      marginTop: s.marginTop, marginBottom: s.marginBottom,
    }}>
      <EquationBody content={content} color={String(s.color ?? '#111827')}
        size={s.fontSize ?? 15} lineHeight={s.lineHeight ?? 22}
        choice={choice} weight={String(s.fontWeight ?? '400')} centered={s.textAlign === 'center'}
        dom={{ matchContents: true, scrollEnabled: false, style: { backgroundColor: 'transparent' } }} />
    </View>
  );
});
