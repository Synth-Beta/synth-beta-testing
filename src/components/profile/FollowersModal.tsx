import React, { useEffect, useState } from 'react';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Eye, MessageCircle, UserMinus, User } from 'lucide-react';

interface Friend {
  id: string;
  user_id: string;
  name: string;
  username?: string;
  avatar_url: string | null;
  bio: string | null;
}

interface FollowersModalProps {
  isOpen: boolean;
  onClose: () => void;
  type: 'followers' | 'following' | 'friends';
  friends: Friend[];
  count: number;
  /** The list could not be loaded: offer a retry rather than "No friends yet". */
  failed?: boolean;
  onRetry?: () => void;
  onStartChat?: (friendId: string) => void;
  onViewProfile?: (friend: Friend) => void;
  onUnfriend?: (friendUserId: string) => Promise<void>;
}

export const FollowersModal = ({
  isOpen,
  onClose,
  type,
  friends,
  count,
  failed = false,
  onRetry,
  onStartChat,
  onViewProfile,
  onUnfriend
}: FollowersModalProps) => {
  const title = type === 'friends' ? 'Friends' : type === 'followers' ? 'Followers' : 'Following';
  // The person whose Unfriend button was tapped, waiting for a yes.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setConfirmId(null);
    setFailedId(null);
  }, [isOpen]);

  const confirmUnfriend = async (friendUserId: string) => {
    setBusy(true);
    setFailedId(null);
    try {
      await onUnfriend?.(friendUserId);
      setConfirmId(null);
    } catch {
      setFailedId(friendUserId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent 
        className="max-h-[80vh] flex flex-col min-h-0"
          style={{ maxWidth: 'min(480px, calc(100vw - 40px))' }}
      >
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="text-center">{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex-1 min-h-0 overscroll-contain">
          <div className="space-y-2 py-2">
            {failed ? (
              <div className="text-center py-8">
                <p role="alert" className="mb-4 text-muted-foreground">Could not load this list.</p>
                <Button variant="secondary" onClick={onRetry}>Try again</Button>
              </div>
            ) : friends.length === 0 ? (
              <div className="text-center py-8">
                <User className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <p className="text-muted-foreground">
                  {type === 'friends' ? 'No friends yet' : type === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
                </p>
              </div>
            ) : (
              friends.map((friend) => (
                <div key={friend.id} className="mx-2 rounded-lg transition-colors hover:bg-muted/40">
                <div className="flex items-center gap-3 p-3">
                  <Avatar className="w-10 h-10 flex-shrink-0">
                    <AvatarImage src={friend.avatar_url || undefined} />
                    <AvatarFallback className="text-sm">
                      {friend.name ? friend.name.split(' ').map(n => n[0]).join('') : 'U'}
                    </AvatarFallback>
                  </Avatar>
                  
                  <div 
                    className="flex-1 min-w-0 mr-2 cursor-pointer" 
                    onClick={() => onViewProfile && onViewProfile(friend)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && onViewProfile) {
                        e.preventDefault();
                        onViewProfile(friend);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`View profile: ${friend.name}`}
                  >
                    <p className="font-semibold text-sm truncate">{friend.name}</p>
                    {friend.username && (
                      <p className="text-xs text-muted-foreground truncate">@{friend.username}</p>
                    )}
                    {friend.bio && (
                      <p className="text-xs text-muted-foreground truncate mt-1">{friend.bio}</p>
                    )}
                  </div>
                  
                  <div className="flex gap-1 flex-shrink-0">
                    {onViewProfile && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 hover:bg-gray-100"
                        aria-label={`View ${friend.name}'s profile`}
                        onClick={(e) => { e.stopPropagation(); onViewProfile(friend); }}
                      >
                        <Eye className="w-4 h-4" />
                      </Button>
                    )}
                    {onStartChat && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 hover:bg-gray-100"
                        aria-label={`Message ${friend.name}`}
                        onClick={(e) => { e.stopPropagation(); onStartChat(friend.user_id); }}
                      >
                        <MessageCircle className="w-4 h-4" />
                      </Button>
                    )}
                    {onUnfriend && type === 'friends' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                        aria-label={`Unfriend ${friend.name}`}
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFailedId(null);
                          setConfirmId(friend.user_id);
                        }}
                      >
                        <UserMinus className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>
                {confirmId === friend.user_id && (
                  <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
                    <p role={failedId === friend.user_id ? 'alert' : undefined} className="min-w-0 flex-1 text-sm">
                      {failedId === friend.user_id
                        ? `Could not unfriend ${friend.name}. Try again.`
                        : `Unfriend ${friend.name}?`}
                    </p>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmId(null)}>
                      Cancel
                    </Button>
                    <Button size="sm" variant="destructive" disabled={busy} onClick={() => void confirmUnfriend(friend.user_id)}>
                      Unfriend
                    </Button>
                  </div>
                )}
                </div>
              ))
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
};
