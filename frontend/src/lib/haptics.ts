import { useCallback, useMemo } from "react";
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { useWebHaptics } from "web-haptics/react";

export type VaultHapticType =
  | "light"
  | "medium"
  | "heavy"
  | "selection"
  | "success"
  | "warning"
  | "error";

const isNative = (): boolean => {
  try {
    return typeof window !== "undefined" && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

/**
 * Triggers native Capacitor haptics on Android/iOS when available,
 * and returns false if the caller should invoke web-haptics fallback.
 */
export async function triggerNativeHaptic(type: VaultHapticType): Promise<boolean> {
  if (!isNative()) return false;
  try {
    switch (type) {
      case "light":
        await Haptics.impact({ style: ImpactStyle.Light });
        return true;
      case "medium":
        await Haptics.impact({ style: ImpactStyle.Medium });
        return true;
      case "heavy":
        await Haptics.impact({ style: ImpactStyle.Heavy });
        return true;
      case "selection":
        await Haptics.selectionChanged();
        return true;
      case "success":
        await Haptics.notification({ type: NotificationType.Success });
        return true;
      case "warning":
        await Haptics.notification({ type: NotificationType.Warning });
        return true;
      case "error":
        await Haptics.notification({ type: NotificationType.Error });
        return true;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

export function useVaultHaptics() {
  const webHaptic = useWebHaptics();

  const trigger = useCallback(
    (type: VaultHapticType = "light") => {
      if (isNative()) {
        void triggerNativeHaptic(type);
        return;
      }
      try {
        webHaptic.trigger(type);
      } catch {
        // Ignore haptic errors on unsupported browsers
      }
    },
    [webHaptic],
  );

  return useMemo(() => ({ trigger }), [trigger]);
}
