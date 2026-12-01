import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useVaultHaptics } from "@/lib/haptics";
import { acquireScrollLock } from "@/lib/scrollLock";

interface BaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl";
  disableClose?: boolean;
  dataAttributes?: Record<string, string>;
}

const EMPTY_DATA_ATTRIBUTES: Record<string, string> = {};

const maxWidthClasses = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
};

export default function BaseModal({
  isOpen,
  onClose,
  children,
  maxWidth = "md",
  disableClose = false,
  dataAttributes = EMPTY_DATA_ATTRIBUTES,
}: BaseModalProps) {
  const haptic = useVaultHaptics();

  useEffect(() => {
    if (!isOpen) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !disableClose) {
        onClose();
      }
    };

    haptic.trigger("medium");
    document.addEventListener("keydown", handleEscape);
    const releaseScroll = acquireScrollLock();

    return () => {
      document.removeEventListener("keydown", handleEscape);
      releaseScroll();
    };
  }, [isOpen, disableClose, onClose, haptic]);

  return (
    <>
      {createPortal(
        <AnimatePresence>
          {isOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 z-1000 bg-black/80 touch-none overscroll-none"
                onClick={disableClose ? undefined : onClose}
                {...(dataAttributes["data-modal-backdrop"] && {
                  "data-modal-backdrop": dataAttributes["data-modal-backdrop"],
                })}
              />

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 z-1000 flex items-center justify-center p-4 pointer-events-none overscroll-contain"
                {...(dataAttributes["data-modal-container"] && {
                  "data-modal-container":
                    dataAttributes["data-modal-container"],
                })}
              >
                <motion.div
                  initial={{ opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className={`relative z-10 w-full ${maxWidthClasses[maxWidth]} border border-[#292828] rounded-[34px] shadow-2xl overflow-hidden pointer-events-auto overscroll-contain gpu-accelerated`}
                  style={{
                    background:
                      "linear-gradient(0deg, #151515 0%, #1D1D1D 100%)",
                  }}
                  onClick={(e) => e.stopPropagation()}
                  {...(dataAttributes["data-modal-content"] && {
                    "data-modal-content": dataAttributes["data-modal-content"],
                  })}
                >
                  {children}
                </motion.div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
