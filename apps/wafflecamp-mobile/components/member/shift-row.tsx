import { StyleSheet, Text, View } from 'react-native';
import { useStyles } from '@/hooks/use-styles';
import type { ThemeColors } from '@/hooks/use-theme-colors';
import { S } from '@/lib/theme';
import type { ShiftItem } from '@/types/shifts';

function getShiftDurationLabel(shift: ShiftItem): string {
  const { startTime, endTime } = shift;
  if (!startTime || !endTime) return '';

  const parseTimeToMinutes = (time: string): number | null => {
    const [h, m] = time.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };

  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);

  if (startMinutes == null || endMinutes == null) {
    return `Ends ${endTime}`;
  }

  const durationMinutes = endMinutes - startMinutes;
  if (durationMinutes <= 0) {
    return `Ends ${endTime}`;
  }

  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;

  let durationText = '';
  if (hours > 0) {
    durationText += `${hours} hr${hours > 1 ? 's' : ''}`;
  }
  if (minutes > 0) {
    if (durationText) durationText += ' ';
    durationText += `${minutes} min`;
  }

  if (!durationText) {
    return `Ends ${endTime}`;
  }

  return `Ends ${endTime} · ${durationText}`;
}

export function ShiftRow({ shift, isLast }: { shift: ShiftItem; isLast?: boolean }) {
  const styles = useStyles(createStyles);
  const durationLabel = getShiftDurationLabel(shift);

  return (
    <View style={[styles.shiftRow, !isLast && styles.shiftRowDivider]}>
      <Text style={styles.headlineSm}>{shift.startTime}</Text>
      {durationLabel ? <Text style={[styles.bodySm, styles.mbXxs]}>{durationLabel}</Text> : null}
      {shift.type?.name ? <Text style={styles.bodySm}>{shift.type.name}</Text> : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    headlineSm: {
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
      color: colors.text,
    },
    bodySm: {
      fontSize: 13,
      lineHeight: 18,
      color: colors.textTertiary,
    },
    shiftRow: {
      paddingHorizontal: S.md,
      paddingVertical: S.sm,
    },
    shiftRowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderLight,
    },
    mbXxs: {
      marginBottom: 2,
    },
  });
