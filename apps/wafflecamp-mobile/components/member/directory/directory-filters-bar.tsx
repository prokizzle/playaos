import { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Chip } from 'react-native-paper';
import type { ShiftOption } from '@/hooks/use-directory';

interface DirectoryFiltersBarProps {
  comingThisYear: boolean;
  myCity: boolean;
  userCity: string | undefined;
  myShelter: boolean;
  hasShelter: boolean;
  selectedShiftId: string | null;
  shiftTypes: ShiftOption[];
  onToggleComingThisYear: () => void;
  onToggleMyCity: () => void;
  onToggleMyShelter: () => void;
  onSelectShift: (shiftId: string | null) => void;
}

const DirectoryFiltersBar = memo(function DirectoryFiltersBar({
  comingThisYear,
  myCity,
  userCity,
  myShelter,
  hasShelter,
  selectedShiftId,
  shiftTypes,
  onToggleComingThisYear,
  onToggleMyCity,
  onToggleMyShelter,
  onSelectShift,
}: DirectoryFiltersBarProps) {
  return (
    <View style={styles.filtersBar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <Chip selected={comingThisYear} onPress={onToggleComingThisYear}>
          Attending
        </Chip>
        {hasShelter ? (
          <Chip selected={myShelter} onPress={onToggleMyShelter}>
            My Shelter
          </Chip>
        ) : null}
        {userCity ? (
          <Chip selected={myCity} onPress={onToggleMyCity}>
            My City ({userCity})
          </Chip>
        ) : null}
        {shiftTypes.map((shift) => (
          <Chip
            key={shift.id}
            selected={selectedShiftId === shift.id}
            onPress={() => onSelectShift(selectedShiftId === shift.id ? null : shift.id)}
          >
            {shift.name}
          </Chip>
        ))}
      </ScrollView>
    </View>
  );
});

export { DirectoryFiltersBar };
export default DirectoryFiltersBar;

const styles = StyleSheet.create({
  filtersBar: {
    paddingVertical: 4,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 4,
  },
});
