import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { UserInfo } from '@/components/profile/UserInfo';
import { SynthButton } from '@/components/Button/SynthButton';
import { MenuCategory } from '@/components/MenuCategory';
import './SideMenu.css';
import { useAuth } from '@/hooks/useAuth';
import { useAccountType } from '@/hooks/useAccountType';
import { supabase } from '@/integrations/supabase/client';
import type { User } from '@/types/database';
import { VerificationStatusCard } from '@/components/verification/VerificationStatusCard';
import { DarkModeToggle } from './DarkModeToggle';
import { trackInteraction } from '@/services/interactionTrackingService';
import {
  SECRET_ADMIN_PORTAL_URL,
  isSecretAdminMenuAllowed,
} from '@synth/shared';
import { canShowRewindMenu } from '@/features/synth-rewind/rewindAccess';

export interface SideMenuProps {
/**
   * Whether the menu is open
   */
  isOpen: boolean;

  /**
   * Callback to close the menu
   */
  onClose: () => void;

  /**
   * Callback when hamburger/X button is clicked (for swapping icon)
   */
  onToggle?: () => void;

  /**
   * Side of the screen where the drawer should appear.
   */
  anchor?: 'left' | 'right';

  /**
   * Navigation callbacks
   */
  onNavigateToNotifications?: (filter?: 'friends_only' | 'exclude_friends') => void;
  onNavigateToProfile?: (userId?: string, tab?: 'timeline' | 'interested' | 'passport') => void;
  onNavigateToSettings?: () => void;
  onNavigateToCalendar?: () => void;
  onNavigateToVerification?: () => void;
  onNavigateToStreamingStats?: () => void;

  /**
   * Optional callback for sign out action
   * If not provided, will sign out and navigate to "/"
   */
  onSignOut?: () => void;
}
/**
 * SideMenu Component
 *
 * Left-side drawer menu that slides in from the left.
 *
 * Layout:
 * - Drawer width = min(320px, 85vw)
 * - Overlay (OffBlack50) fills the right side outside of the drawer
 * - Safe area spacer + 44px header bar with X button
 * - UserInfo component at top of content
 *
 * Menu order:
 * Friends
 * Notifications
 * Streaming Stats
 * Interested
 * Settings
 *
 * Logout button is primary SynthButton
 */

export const SideMenu: React.FC<SideMenuProps> = ({
  isOpen,
  onClose,
  onToggle,
  onNavigateToNotifications,
  onNavigateToSettings,
  onNavigateToVerification,
  onNavigateToStreamingStats,
  onNavigateToCalendar,
  onSignOut,
  anchor = 'left',
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { accountInfo } = useAccountType();
  const [userProfile, setUserProfile] = useState<User | null>(null);
  // TOP SECRET: Lauren-only Admin tab. Default false — never flash for others.
  const [showSecretAdmin, setShowSecretAdmin] = useState(false);
  const [showRewind, setShowRewind] = useState(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState(0);

  // Fetch user profile data and notification counts when menu opens
  useEffect(() => {
    const fetchUserProfile = async () => {
      if (!isOpen) return;

      if (!user) {
        setUserProfile(null);
        setShowSecretAdmin(false);
        setShowRewind(false);
        return;
      }

      try {
        void canShowRewindMenu(supabase as any, user.id).then(setShowRewind);

        const { data, error } = await supabase
          .from('users')
          .select('name, username, avatar_url, account_type')
          .eq('user_id', user.id)
          .maybeSingle();

        if (error && error.code === 'PGRST116') {
          const { data: fallbackData } = await supabase
            .from('users')
            .select('name, username, avatar_url, account_type')
            .eq('id', user.id)
            .maybeSingle();
          setUserProfile(fallbackData || null);
          setShowSecretAdmin(
            isSecretAdminMenuAllowed({
              email: user.email,
              username: fallbackData?.username,
              accountType: (fallbackData as { account_type?: string } | null)?.account_type,
            }),
          );
        } else if (!error) {
          setUserProfile(data || null);
          setShowSecretAdmin(
            isSecretAdminMenuAllowed({
              email: user.email,
              username: data?.username,
              accountType: (data as { account_type?: string } | null)?.account_type,
            }),
          );
        } else {
          setUserProfile(null);
          setShowSecretAdmin(false);
        }
      } catch (error) {
        console.error('SideMenu: Error fetching user profile', error);
        setUserProfile(null);
        setShowSecretAdmin(false);
      }
    };

    const fetchNotificationCounts = async () => {
      if (!isOpen || !user) return;

      try {
        // Fetch unread notifications count (excluding friend_request and friend_accepted - those go to Friends)
        const { count: notifCount } = await supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('is_read', false)
          .not('type', 'in', '(friend_request,friend_accepted)');
        
        setUnreadNotificationsCount(notifCount || 0);

        // Friends count: pending requests (from user_relationships; the database writes two
        // notifications per request) + unread "You're now friends!" notifications.
        const [{ count: pendingCount }, { count: acceptedCount }] = await Promise.all([
          supabase
            .from('user_relationships')
            .select('id', { count: 'exact', head: true })
            .eq('related_user_id', user.id)
            .eq('relationship_type', 'friend')
            .eq('status', 'pending'),
          supabase
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('is_read', false)
            .eq('type', 'friend_accepted'),
        ]);

        setPendingFriendRequestsCount((pendingCount || 0) + (acceptedCount || 0));
      } catch (error) {
        console.error('SideMenu: Error fetching notification counts', error);
      }
    };

    fetchUserProfile();
    fetchNotificationCounts();
  }, [isOpen, user]);

  const getInitial = (name: string | null | undefined): string => {
    if (!name) return '?';
    const trimmed = name.trim();
    if (!trimmed) return '?';
    return trimmed[0].toUpperCase();
  };

  // Close when clicking overlay
  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  // Close via X button
  const handleCloseClick = () => {
    onClose();
    if (onToggle) {
      onToggle();
    }
  };

  // Logout handler
  const handleLogout = async () => {
    onClose();

    if (onSignOut) {
      await onSignOut();
    } else {
      try {
        await supabase.auth.signOut();
      } catch (error) {
        console.error('Error signing out:', error);
      }
      navigate('/');
    }
  };

  // Hard unmount when closed
  if (!isOpen) {
    return null;
  }

  const overlayClassName = `side-menu__overlay${anchor === 'right' ? ' side-menu__overlay--right' : ''}`;
  const drawerClassName = `side-menu__drawer${anchor === 'right' ? ' side-menu__drawer--right' : ''}`;

  return (
    <div className="side-menu">
      {/* Overlay (right side, outside of drawer) */}
      <div
        className={overlayClassName}
        onClick={handleOverlayClick}
        aria-hidden="true"
      />

      {/* Drawer (min(320px, 85vw)) */}
      <aside
        className={drawerClassName}
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
      >
        {/* Safe area spacer */}
        <div className="side-menu__safe-area-spacer" />

        {/* Header bar */}
        <div className="side-menu__header-bar">
          <button
            className="side-menu__close-button"
            onClick={handleCloseClick}
            aria-label="Close menu"
            type="button"
          >
            <Icon name="x" size={24} alt="" />
          </button>
        </div>

        {/* Content */}
        <div className="side-menu__content">
          {/* User Info */}
          <div className="side-menu__user-info-section">
            <UserInfo
              variant="user"
              name={userProfile?.name || user?.email?.split('@')[0] || 'User'}
              username={userProfile?.username || undefined}
              initial={getInitial(userProfile?.name || user?.email)}
              imageUrl={userProfile?.avatar_url || undefined}
            />
          </div>

          {/* Navigation */}
          <div className="side-menu__list">
            <MenuCategory
              label="Friend Requests"
              icon="twoUsers"
              badgeCount={pendingFriendRequestsCount}
              onPress={() => {
                try {
                  trackInteraction.click('view', 'side_menu_friends', { source: 'side_menu' });
                } catch (error) {
                  console.error('Error tracking menu click:', error);
                }
                // Navigate to notifications showing ONLY friend requests
                onNavigateToNotifications?.('friends_only');
                onClose();
              }}
            />

            <MenuCategory
              label="Notifications"
              icon="bell"
              badgeCount={unreadNotificationsCount}
              onPress={() => {
                try {
                  trackInteraction.click('view', 'side_menu_notifications', { source: 'side_menu' });
                } catch (error) {
                  console.error('Error tracking menu click:', error);
                }
                // Navigate to notifications EXCLUDING friend requests
                onNavigateToNotifications?.('exclude_friends');
                onClose();
              }}
            />

            <MenuCategory
              label="Calendar"
              icon="calendar"
              onPress={() => {
                try {
                  trackInteraction.click('view', 'side_menu_calendar', { source: 'side_menu' });
                } catch (error) {
                  console.error('Error tracking menu click:', error);
                }
                onNavigateToCalendar?.();
                onClose();
              }}
            />

            <MenuCategory
              label="Streaming Stats"
              icon="music"
              onPress={() => {
                try {
                  trackInteraction.click('view', 'side_menu_streaming_stats', { source: 'side_menu' });
                } catch (error) {
                  console.error('Error tracking menu click:', error);
                }
                onNavigateToStreamingStats?.();
                onClose();
              }}
            />

            {showRewind ? (
              <MenuCategory
                label="Synth Rewind 2026"
                icon="star"
                onPress={() => {
                  try {
                    trackInteraction.click('view', 'side_menu_rewind', { source: 'side_menu' });
                  } catch (error) {
                    console.error('Error tracking menu click:', error);
                  }
                  onClose();
                  window.location.assign('/rewind/2026');
                }}
              />
            ) : null}

            {/*
              TOP SECRET — Admin tab for pesceelauren@gmail.com / @lauren ONLY.
              Do not show for other admins or users. See secretAdminAccess.ts.
            */}
            {showSecretAdmin ? (
              <MenuCategory
                label="Admin"
                icon="shield"
                onPress={() => {
                  try {
                    trackInteraction.click('view', 'side_menu_admin', { source: 'side_menu' });
                  } catch (error) {
                    console.error('Error tracking menu click:', error);
                  }
                  onClose();
                  window.location.assign(SECRET_ADMIN_PORTAL_URL);
                }}
              />
            ) : null}

            <MenuCategory
              label="Settings"
              icon="settings"
              onPress={() => {
                try {
                  trackInteraction.click('view', 'side_menu_settings', { source: 'side_menu' });
                } catch (error) {
                  console.error('Error tracking menu click:', error);
                }
                onNavigateToSettings?.();
                onClose();
              }}
            />
          </div>

          {/* Verification */}
          {user && accountInfo?.verified && (
            <>
              <div className="side-menu__verification-section" style={{ marginTop: 12 }}>
                <VerificationStatusCard
                  userId={user.id}
                  accountType={accountInfo.account_type || 'user'}
                  verified={accountInfo.verified || false}
                  compact
                />
              </div>
              <div className="side-menu__verification-divider" aria-hidden="true" />
            </>
          )}

          <DarkModeToggle />

          {/* Logout */}
          <div className="side-menu__logout-section">
            <SynthButton
              variant="primary"
              size="standard"
              fullWidth
              onClick={handleLogout}
            >
              Log out
            </SynthButton>
          </div>
        </div>
      </aside>
    </div>
  );
};

export default SideMenu;
