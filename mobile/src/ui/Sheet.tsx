import { forwardRef, useCallback, useImperativeHandle, useRef, type ReactNode } from "react";
import { BackHandler, View } from "react-native";
import { BottomSheetBackdrop, BottomSheetModal, BottomSheetView, type BottomSheetBackdropProps } from "@gorhom/bottom-sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "./Icon";
import { Press } from "./Press";
import { Txt } from "./Txt";
import { useColors } from "./theme";

export interface SheetRef {
  open: () => void;
  close: () => void;
}

/** Bottom sheet in Zamil's style (rounded, drag to close, back button closes it). */
export const Sheet = forwardRef<SheetRef, { children: ReactNode; onClose?: () => void; dismissable?: boolean }>(function Sheet({ children, onClose, dismissable = true }, ref) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const modal = useRef<BottomSheetModal>(null);
  const backSub = useRef<{ remove: () => void } | null>(null);
  useImperativeHandle(ref, () => ({
    open: () => modal.current?.present(),
    close: () => modal.current?.dismiss(),
  }));
  const backdrop = useCallback(
    (p: BottomSheetBackdropProps) => <BottomSheetBackdrop {...p} appearsOnIndex={0} disappearsOnIndex={-1} pressBehavior={dismissable ? "close" : "none"} opacity={0.4} />,
    [dismissable],
  );
  return (
    <BottomSheetModal
      ref={modal}
      enableDynamicSizing
      enablePanDownToClose={dismissable}
      backdropComponent={backdrop}
      backgroundStyle={{ backgroundColor: c.dark ? "#0a0a0a" : "#ffffff", borderRadius: 28 }}
      handleIndicatorStyle={{ backgroundColor: c.borderStrong, width: 40 }}
      onChange={(i) => {
        backSub.current?.remove();
        if (i >= 0 && dismissable) {
          backSub.current = BackHandler.addEventListener("hardwareBackPress", () => {
            modal.current?.dismiss();
            return true;
          });
        }
      }}
      onDismiss={() => {
        backSub.current?.remove();
        onClose?.();
      }}
    >
      <BottomSheetView style={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 16, paddingTop: 4 }}>{children}</BottomSheetView>
    </BottomSheetModal>
  );
});

export function SheetItem({ icon, label, onPress, selected, danger }: { icon: IconName; label: string; onPress: () => void; selected?: boolean; danger?: boolean }) {
  const c = useColors();
  return (
    <Press onPress={onPress} scaleTo={0.98} style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 8, borderRadius: 14, backgroundColor: selected ? c.surface2 : "transparent" }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }}>
        <Icon name={icon} size={18} color={danger ? c.danger : c.text} />
      </View>
      <Txt size={15.5} weight={500} color={danger ? c.danger : undefined}>
        {label}
      </Txt>
      {selected && (
        <View style={{ marginStart: "auto" }}>
          <Icon name="check" size={18} color={c.text} />
        </View>
      )}
    </Press>
  );
}
