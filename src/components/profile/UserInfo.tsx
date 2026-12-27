import React from 'react';
import { ProfilePicture, type ProfilePictureVariant } from './ProfilePicture';
import { ClickableImage } from '@/components/modals/FullScreenImageModal';
import './UserInfo.css';

export type UserInfoVariant = 'user' | 'artist' | 'userProfile' | 'chat';

export interface UserInfoProps {
  /**
   * Display name of the user or artist.
   */
  name: string;

  /**
   * Optional username without the leading '@'.
   */
  username?: string;

  /**
   * Initial character to use for ProfilePicture when needed.
   */
  initial?: string;

  /**
   * Variant that controls layout and ProfilePicture configuration.
   */
  variant: UserInfoVariant;

  /**
   * Optional stats for userProfile variant.
   */
  followers?: number;
  following?: number;
  events?: number;

  /**
   * Optional image URL for ProfilePicture image variant (if used in future).
   */
  imageUrl?: string | null;

  /**
   * If true, allows opening the avatar in the full-screen image modal.
   * Defaults to false (opt-in).
   */
  clickable?: boolean;

  /**
   * Optional additional classes for root container.
   */
  className?: string;

  /**
   * Optional click handlers for stats (userProfile variant).
   */
  onFollowersClick?: () => void;
  onFollowingClick?: () => void;
  onEventsClick?: () => void;

  /**
   * Optional custom content to show instead of username (e.g., activity pill).
   */
  customSubtitle?: React.ReactNode;
}

export const UserInfo: React.FC<UserInfoProps> = ({
  name,
  username,
  initial,
  variant,
  followers,
  following,
  events,
  onFollowersClick,
  onFollowingClick,
  onEventsClick,
  imageUrl,
  clickable = false,
  className,
  customSubtitle,
}) => {
  // Determine avatar configuration based on variant
  let pictureSize: 32 | 45 | 75 = 45;
  let pictureVariant: ProfilePictureVariant = 'initial';

  if (variant === 'artist') {
    pictureSize = 45;
    pictureVariant = 'musicIcon';
  } else if (variant === 'chat') {
    pictureSize = 32;
    pictureVariant = imageUrl ? 'image' : 'initial';
  } else if (variant === 'userProfile') {
    pictureSize = 75;
    pictureVariant = imageUrl ? 'image' : 'initial';
  } else {
    pictureSize = 45;
    // Use image variant if imageUrl is provided, otherwise use initial
    pictureVariant = imageUrl ? 'image' : 'initial';
  }

  const rootClasses = ['user-info', `user-info--${variant}`, className]
    .filter(Boolean)
    .join(' ');

  const showUsername =
    (variant === 'user' || variant === 'userProfile') && username;

  const showStats = variant === 'userProfile';

  const stats = [
    { key: 'followers', label: 'Friends', value: followers },
    { key: 'following', label: 'Following', value: following },
    { key: 'events', label: 'Events', value: events },
  ];

  const avatar = (
    <ProfilePicture
      size={pictureSize}
      variant={pictureVariant}
      initial={initial}
      imageUrl={imageUrl}
      alt={name}
    />
  );

  return (
    <div className={rootClasses}>
      <div className="user-info__avatar">
        {variant === 'userProfile' && pictureVariant === 'image' && imageUrl && clickable ? (
          <ClickableImage imageUrl={imageUrl} alt={name}>
            {avatar}
          </ClickableImage>
        ) : (
          avatar
        )}
      </div>

      <div className="user-info__content">
        {/* Show only the name - username is shown in header */}
        <p className="user-info__name">{name}</p>

        {/* Show custom subtitle if provided, otherwise show username */}
        {customSubtitle ? (
          <div className="user-info__subtitle">{customSubtitle}</div>
        ) : showUsername && (
          <p className="user-info__username">@{username}</p>
        )}

        {showStats && (
          <div className="user-info__stats" aria-label="User statistics">
            {stats.map((stat) => {
              const handleClick = () => {
                if (stat.key === 'followers' && onFollowersClick) {
                  onFollowersClick();
                } else if (stat.key === 'following' && onFollowingClick) {
                  onFollowingClick();
                } else if (stat.key === 'events' && onEventsClick) {
                  onEventsClick();
                }
              };
              
              return (
                <button
                  key={stat.key}
                  className="user-info__stat"
                  type="button"
                  onClick={handleClick}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: onFollowersClick || onFollowingClick || onEventsClick ? 'pointer' : 'default', textAlign: 'center' }}
                >
                  <span className="user-info__stat-value">
                    {/* A count that did not load is a dash, not zero. */}
                    {stat.value ?? '–'}
                  </span>
                  <span className="user-info__stat-label">
                    {stat.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default UserInfo;


