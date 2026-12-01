import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned || "vault-download";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () =>
      reject(reader.error || new Error("Failed to read file data"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves a Blob to local device storage:
 * - On Android/iOS Capacitor: writes to Documents/Vault/<filename> via Filesystem API.
 * - On Web: triggers a browser file download with safe ObjectURL revocation.
 */
export async function saveBlobToDevice(
  blob: Blob,
  filename: string,
): Promise<{ savedPath: string | null }> {
  const safeName = sanitizeFilename(filename);

  if (Capacitor.isNativePlatform()) {
    await Filesystem.mkdir({
      path: "Vault",
      directory: Directory.Documents,
      recursive: true,
    }).catch(() => {});

    const base64Data = await blobToBase64(blob);
    const relativePath = `Vault/${safeName}`;
    await Filesystem.writeFile({
      path: relativePath,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });
    return { savedPath: `Documents/${relativePath}` };
  }

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1500);
  return { savedPath: null };
}
