import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import ContentModerationService from '@/services/contentModerationService';

type BlockedUser = { block_id: string; blocked_user_id: string; blocked_user_name: string | null; blocked_user_avatar_url: string | null };

export function BlockedUsersList() {
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    ContentModerationService.getBlockedUsers().then(setUsers, () => setFailed(true));
  }, []);

  const unblock = async (user: BlockedUser) => {
    setBusyId(user.blocked_user_id);
    setStatus('');
    try {
      await ContentModerationService.unblockUser(user.blocked_user_id);
      setUsers((prev) => (prev ?? []).filter((u) => u.blocked_user_id !== user.blocked_user_id));
      setStatus('User unblocked.');
    } catch {
      setStatus('Could not unblock user. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  if (failed) return <p className="text-sm text-muted-foreground">Could not load blocked users. Please try again.</p>;
  if (!users) return <p className="text-sm text-muted-foreground">Loading...</p>;

  return (
    <>
    <p role="status" className="text-sm text-muted-foreground mb-2">{status}</p>
    {!users.length ? <p className="text-sm text-muted-foreground">You have not blocked anyone.</p> : (
    <ul className="rounded-2xl overflow-hidden bg-white border border-gray-100 shadow-sm divide-y divide-gray-100">
      {users.map((u) => (
        <li key={u.block_id} className="flex items-center gap-3 px-4 py-3.5">
          <img src={u.blocked_user_avatar_url || '/placeholder.svg'} alt="" className="w-9 h-9 rounded-full object-cover" />
          <span className="flex-1 min-w-0 truncate font-medium text-sm text-gray-900">{u.blocked_user_name || 'Synth user'}</span>
          <Button variant="outline" size="sm" disabled={busyId === u.blocked_user_id} onClick={() => void unblock(u)}>
            Unblock
          </Button>
        </li>
      ))}
    </ul>
    )}
    </>
  );
}
