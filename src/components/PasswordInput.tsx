import React, { useState } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { COLORS } from '@/lib/theme';

interface PasswordInputProps {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  containerStyle?: StyleProp<ViewStyle>;
}

/** Reusable password field with eye show/hide toggle. */
export function PasswordInput({
  value,
  onChangeText,
  placeholder = 'Password',
  containerStyle,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={[styles.wrap, containerStyle]}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visible}
        autoCapitalize="none"
        placeholder={placeholder}
        style={styles.input}
      />
      <Pressable
        onPress={() => setVisible((v) => !v)}
        hitSlop={8}
        style={styles.eyeBtn}
      >
        <Text style={styles.eyeText}>{visible ? '🙈' : '👁️'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingLeft: 12,
    paddingRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.dark,
  },
  eyeBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeText: { fontSize: 16 },
});
