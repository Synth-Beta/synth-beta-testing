import type { Router } from 'expo-router';
import { showToast } from './Toast';

/** Drop every screen that may still show the blocked person; the tabs refetch on focus. */
export function leaveAfterBlock(router: Router) {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(tabs)');
    showToast('You will no longer see each other.', { title: 'User blocked' });
}
