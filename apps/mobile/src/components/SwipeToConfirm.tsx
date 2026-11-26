import { useRef, useState } from "react";
import { Animated, PanResponder, View } from "react-native";
import { C } from "@/lib/theme";
import { T } from "./ui";

/**
 * "← بکشید برای ثبت شرط": drag the knob from the right edge to the left to confirm.
 * Prevents accidental bets. Accessibility: screen readers get a plain button action.
 */
export function SwipeToConfirm({ label, onConfirm, disabled }: { label: string; onConfirm: () => void; disabled?: boolean }) {
  const [width, setWidth] = useState(0);
  const KNOB = 52;
  const max = Math.max(0, width - KNOB - 8);
  const x = useRef(new Animated.Value(0)).current;
  const done = useRef(false);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onMoveShouldSetPanResponder: () => !disabled,
      onPanResponderGrant: () => {
        done.current = false;
      },
      // dragging leftwards (negative dx) moves the knob from right to left
      onPanResponderMove: (_, g) => x.setValue(Math.min(max, Math.max(0, -g.dx))),
      onPanResponderRelease: (_, g) => {
        if (-g.dx >= max * 0.85 && !done.current) {
          done.current = true;
          Animated.timing(x, { toValue: max, duration: 80, useNativeDriver: false }).start(() => {
            onConfirm();
            x.setValue(0);
          });
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
        }
      },
    }),
  ).current;

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => !disabled && onConfirm()}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: 60, borderRadius: 30, backgroundColor: disabled ? C.surface2 : `${C.primary}22`, borderWidth: 1, borderColor: disabled ? C.border : C.primary, justifyContent: "center", opacity: disabled ? 0.6 : 1 }}
    >
      <T bold center color={disabled ? C.muted : C.primary}>← {label}</T>
      <Animated.View
        {...pan.panHandlers}
        style={{ position: "absolute", right: 4, top: 3, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: disabled ? C.border : C.primary, alignItems: "center", justifyContent: "center", transform: [{ translateX: Animated.multiply(x, -1) }] }}
      >
        <T bold size={20} color={C.primaryInk} center>🎟</T>
      </Animated.View>
    </View>
  );
}
