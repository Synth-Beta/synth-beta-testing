import { supabase } from '../integrations/supabase/client';

// Same moderation_flags write as web (src/services/contentModerationService.ts), so both
// land in one admin queue. The column only takes event/review/artist/venue; web files a
// user profile under 'artist'.
const DB_CONTENT_TYPE = { event: 'event', review: 'review', user: 'artist' } as const;

/** Web's FLAG_REASONS labels, mapped to the flag_category the DB check constraint allows. */
export const REPORT_REASONS = [
    { value: 'spam', label: 'Spam', category: 'spam' },
    { value: 'inappropriate_content', label: 'Inappropriate Content', category: 'inappropriate_content' },
    { value: 'harassment', label: 'Harassment or Bullying', category: 'harassment' },
    { value: 'misinformation', label: 'False Information', category: 'misinformation' },
    { value: 'copyright_violation', label: 'Copyright Violation', category: 'copyright_violation' },
    { value: 'fake_event', label: 'Fake or Fraudulent Event', category: 'fake_content' },
    { value: 'duplicate', label: 'Duplicate Content', category: 'spam' },
    { value: 'other', label: 'Other', category: 'other' },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]['value'];

/** Throws when nothing was saved. 'already_reported' means this user's flag is already on file. */
export async function reportContent({
    contentType,
    contentId,
    reason,
    details,
}: {
    contentType: keyof typeof DB_CONTENT_TYPE;
    contentId: string;
    reason: ReportReason;
    details?: string;
}): Promise<'reported' | 'already_reported'> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error('You must be signed in to report content');

    const { error } = await supabase.from('moderation_flags').insert({
        flagged_by_user_id: user.id,
        content_type: DB_CONTENT_TYPE[contentType],
        content_id: contentId,
        flag_reason: reason,
        flag_category: REPORT_REASONS.find((r) => r.value === reason)!.category,
        additional_details: details?.trim() || null,
        status: 'pending',
    });

    if (error) {
        if (error.code === '23505') return 'already_reported';
        throw error;
    }
    return 'reported';
}
