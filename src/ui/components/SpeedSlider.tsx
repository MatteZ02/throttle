import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {GestureDetector} from 'react-native-gesture-handler';
import {sliderSpeed} from '../../driving/sliderSpeed';
import {strings} from '../../strings';
import {useTheme} from '../../theme';
import {useVerticalDrag} from './useVerticalDrag';

type Props = {
  value: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
};

// Tall vertical speed control, bottom = stop, top = full speed, like the Roco
// Z21 app's throttle. Touch anywhere to jump to that speed, drag to change.
// Screen readers can step it up and down by one.
export const SpeedSlider = ({
  value,
  max,
  onChange,
  disabled = false,
}: Props) => {
  const {colors, radii, minTouchTarget} = useTheme();
  const [height, setHeight] = useState(0);
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;

  const drag = useVerticalDrag((offset) => {
    if (disabled) {
      return;
    }
    const speed = sliderSpeed(offset, height, max);
    if (speed !== value) {
      onChange(speed);
    }
  }, !disabled);

  return (
    <GestureDetector gesture={drag}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={strings.drive.speed}
        accessibilityState={{disabled}}
        accessibilityValue={{min: 0, max, now: value}}
        accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
        onAccessibilityAction={(event) => {
          if (disabled) {
            return;
          }
          const step = event.nativeEvent.actionName === 'increment' ? 1 : -1;
          onChange(Math.min(max, Math.max(0, value + step)));
        }}
        onLayout={(event) => {
          setHeight(event.nativeEvent.layout.height);
        }}
        style={[
          styles.track,
          {
            minWidth: minTouchTarget * 1.5,
            borderRadius: radii.lg,
            backgroundColor: colors.throttleTrack,
            borderColor: colors.border,
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        {/* The gradient spans the whole track and the fill reveals it, so a
          speed always has the same colour: green low, red near full. */}
        <View
          pointerEvents="none"
          style={[styles.fill, {height: `${fraction * 100}%`}]}
        >
          <View
            style={[
              styles.gradient,
              {
                height,
                backgroundImage: `linear-gradient(to top, ${colors.throttleFillLow}, ${colors.throttleFillMid}, ${colors.throttleFillHigh})`,
              },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              bottom: `${fraction * 100}%`,
              backgroundColor: colors.throttleThumb,
            },
          ]}
        />
      </View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  track: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1,
  },
  fill: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  gradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 6,
    marginBottom: -3,
  },
});
