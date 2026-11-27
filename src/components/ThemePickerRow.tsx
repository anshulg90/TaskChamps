import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { THEME_OPTIONS, ThemeId } from '@/lib/theme';

interface ThemePickerRowProps {
  selectedTheme?: string | null;
  onSelect: (themeId: ThemeId) => void;
  disabled?: boolean;
}

/** Compact 7-color theme selector shared across Settings and member modals. */
export function ThemePickerRow({
  selectedTheme,
  onSelect,
  disabled = false,
}: ThemePickerRowProps) {
  const activeId = selectedTheme || 'lavender';

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={styles.row}>
        {THEME_OPTIONS.map((t) => {
          const isSelected = t.id === activeId;
          return (
            <Pressable
              key={t.id}
              disabled={disabled}
              onPress={() => onSelect(t.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: isSelected ? t.primary : t.primaryLight,
                  borderColor: t.primary,
                },
              ]}
            >
              <View
                style={[
                  styles.swatch,
                  {
                    backgroundColor: isSelected ? '#fff' : t.primary,
                  },
                ]}
              >
                <Text style={{ fontSize: 11 }}>{isSelected ? '✓' : t.emoji}</Text>
              </View>
              <Text
                style={[
                  styles.label,
                  { color: isSelected ? '#fff' : t.dark },
                ]}
              >
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderRadius: 99,
    paddingVertical: 7,
    paddingHorizontal: 11,
  },
  swatch: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 12, fontWeight: '800' },
});
