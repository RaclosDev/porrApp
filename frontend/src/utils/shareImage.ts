/** El lienzo como PNG; si el navegador no lo da, falla. */
export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo generar la imagen.');
  return blob;
}

function downloadBlob(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = fileName;
  link.href = objectUrl;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Comparte una imagen con el menú del sistema y, si el navegador no comparte archivos (o dice que
 * sí y luego se niega), la descarga. Dice qué ha pasado; `cancelled` es que el usuario cerró el menú.
 */
export async function shareOrDownload(
  blob: Blob,
  fileName: string,
  title?: string,
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share(title ? { files: [file], title } : { files: [file] });
      return 'shared';
    } catch (error) {
      // Cerrar el menú llega como AbortError; es un DOMException, que no siempre hereda de Error.
      // InvalidStateError: un segundo toque con el menú ya abierto.
      const reason = (error as { name?: string } | null)?.name ?? '';
      if (['AbortError', 'InvalidStateError'].includes(reason)) return 'cancelled';
    }
  }
  downloadBlob(blob, fileName);
  return 'downloaded';
}
