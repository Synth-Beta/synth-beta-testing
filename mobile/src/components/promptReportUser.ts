import { Alert } from 'react-native';
import { reportContent, type ReportReason } from '../services/reportContentService';

export function promptReportUser(userId: string) {
    const submit = async (reason: ReportReason) => {
        try {
            const outcome = await reportContent({ contentType: 'user', contentId: userId, reason });
            Alert.alert(
                outcome === 'already_reported' ? 'Already reported' : 'Reported',
                outcome === 'already_reported'
                    ? 'You have already reported this user.'
                    : 'Thank you. We will review this user shortly.'
            );
        } catch (err) {
            console.warn('Report user failed:', err);
            Alert.alert('Could not report', 'Please check your connection and try again.');
        }
    };
    // Android shows only three buttons, so Cancel is dropped there: keep it cancelable.
    Alert.alert('Report user', 'Why are you reporting this?', [
        { text: 'Spam', onPress: () => void submit('spam') },
        { text: 'Harassment', onPress: () => void submit('harassment') },
        { text: 'Inappropriate', onPress: () => void submit('inappropriate_content') },
        { text: 'Cancel', style: 'cancel' },
    ], { cancelable: true });
}
