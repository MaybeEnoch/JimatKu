/**
 * Multi-file upload with per-file progress. fetch() has no upload progress, so this uses
 * XMLHttpRequest. All files go in one multipart request (field "files"); progress is split
 * across files in proportion to their size so each card can show its own ring.
 */
import { ApiError } from "./client";

export function uploadFiles<T>(
  url: string,
  files: File[],
  onProgress?: (fileIndex: number, loaded: number, total: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const f of files) form.append("files", f, f.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    const sizes = files.map((f) => Math.max(1, f.size));
    const totalSize = sizes.reduce((a, b) => a + b, 0);
    xhr.upload.onprogress = (e) => {
      if (!onProgress || !e.lengthComputable) return;
      // Map overall bytes onto files in order.
      const sent = (e.loaded / e.total) * totalSize;
      let offset = 0;
      sizes.forEach((size, i) => {
        const loaded = Math.min(size, Math.max(0, sent - offset));
        onProgress(i, loaded, size);
        offset += size;
      });
    };
    xhr.onload = () => {
      let json: unknown = null;
      try {
        json = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        json = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        files.forEach((f, i) => onProgress?.(i, sizes[i], sizes[i]));
        resolve(json as T);
      } else {
        const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
        reject(new ApiError(xhr.status, err?.code ?? "upload_failed", err?.message ?? `Upload failed (${xhr.status})`, err?.details));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error", "Upload failed: can't reach the server."));
    xhr.send(form);
  });
}

/** Fetch a public file (example receipt or demo document) and wrap it as a File. */
export async function fileFromUrl(url: string, name: string): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(res.status, "example_missing", `Could not load ${name}`);
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || (name.endsWith(".pdf") ? "application/pdf" : "image/png") });
}
