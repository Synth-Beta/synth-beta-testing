import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '../integrations/supabase/client';

const MIME_BY_EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };

export async function uploadReviewPhotoFromUri(userId: string, localUri: string): Promise<string | null> {
    try {
        // Bytes, not fetch(uri).blob(): the RN Blob reached storage as a 0-byte file.
        const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: FileSystem.EncodingType.Base64 });
        if (!base64) throw new Error('empty file read');
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

        const ext = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
        const contentType = MIME_BY_EXT[ext] ?? 'image/jpeg';
        const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext === 'jpeg' || !MIME_BY_EXT[ext] ? 'jpg' : ext}`;
        const { data, error } = await supabase.storage.from('review-photos').upload(path, bytes, {
            contentType,
            upsert: false,
        });
        if (error || !data) {
            console.warn('[reviewPhotoUpload]', error);
            return null;
        }
        const { data: pub } = supabase.storage.from('review-photos').getPublicUrl(data.path);
        return pub?.publicUrl ?? null;
    } catch (e) {
        console.warn('[reviewPhotoUpload]', e);
        return null;
    }
}
