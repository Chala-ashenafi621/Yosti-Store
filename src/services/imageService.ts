import { supabase } from "@/integrations/supabase/client";

/**
 * Product and store photos live in the private "product-images" file storage bucket.
 * Records reference them as "sb:<path>"; they are shown through short-lived signed links.
 * Older "idb:" references (browser-only uploads from the demo era) can no longer be shown.
 */
const BUCKET = "product-images";
export const STORAGE_PREFIX = "sb:";
export const IDB_PREFIX = "idb:";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export async function saveImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Image must be smaller than 5 MB.");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in again to upload images.");
  const ext =
    (file.name.split(".").pop() ?? "jpg")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 5) || "jpg";
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error("Upload failed. Only merchants and administrators can upload photos.");
  return STORAGE_PREFIX + path;
}

const urlCache = new Map<string, { url: string; expires: number }>();

export async function resolveImage(ref: string): Promise<string | null> {
  if (ref.startsWith(IDB_PREFIX)) return null;
  if (!ref.startsWith(STORAGE_PREFIX)) return ref;
  const cached = urlCache.get(ref);
  if (cached && cached.expires > Date.now()) return cached.url;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(ref.slice(STORAGE_PREFIX.length), 3600);
  if (error || !data?.signedUrl) return null;
  urlCache.set(ref, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

export function isStoredImage(ref: string) {
  return ref.startsWith(STORAGE_PREFIX) || ref.startsWith(IDB_PREFIX);
}
