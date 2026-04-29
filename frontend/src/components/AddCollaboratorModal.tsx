import React, { useState } from 'react';
import { X, Search, UserPlus, Users, Loader2 } from 'lucide-react';
import { UserProfile, UserRole, CollaborationReason, Task } from '../types';
import { cn } from '../lib/utils';
import { db } from '../firebase';
import { collection, addDoc, doc, updateDoc, arrayUnion, serverTimestamp } from 'firebase/firestore';

interface AddCollaboratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
  users: UserProfile[];
  currentUser: UserProfile;
}

const REASONS: CollaborationReason[] = [
  'Video editing required',
  'AI Image generation required',
  'AI Video generation required',
  'Urgent task',
  'Not capable of executing',
  'Designer absent'
];

export default function AddCollaboratorModal({ isOpen, onClose, task, users, currentUser }: AddCollaboratorModalProps) {
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [reason, setReason] = useState<CollaborationReason | ''>(task?.status === 'Continue Later' ? 'Designer absent' : '');
  const [openFileLink, setOpenFileLink] = useState(task?.openFileLink || '');
  const [loading, setLoading] = useState(false);

  React.useEffect(() => {
    if (isOpen && task) {
      setReason(task.status === 'Continue Later' ? 'Designer absent' : '');
      setOpenFileLink(task.openFileLink || '');
      setSelectedUser(null);
      setSearch('');
    }
  }, [isOpen, task]);

  if (!isOpen || !task) return null;

  const availableUsers = users.filter(u => 
    (u.role === UserRole.DESIGNER || u.role === UserRole.TEAM_LEADER || u.role === UserRole.ADMIN) && 
    u.id !== task.assigneeId && 
    !(task.collaboratorIds || []).includes(u.id) &&
    (u.fullName.toLowerCase().includes(search.toLowerCase()) || 
     u.email.toLowerCase().includes(search.toLowerCase()) ||
     users.find(tu => tu.id === u.teamId)?.fullName.toLowerCase().includes(search.toLowerCase())) // Simple team name search surrogate
  );

  const handleAdd = async () => {
    if (!selectedUser || !reason) return;
    if ((task.collaboratorIds || []).length >= 10) {
      alert('Maximum 10 collaborators allowed per task.');
      return;
    }

    setLoading(true);
    try {
      const now = serverTimestamp();
      
      // --- Notifications ---
      const notificationBase = {
        fromUserId: currentUser.id,
        fromUserName: currentUser.fullName,
        taskId: task.id,
        taskName: task.projectDescription,
        createdAt: now
      };

      // 1. Send Request to the target user
      // If I'm the assignee, I'm inviting someone else.
      // If I'm NOT the assignee (e.g. tagging along), I'm asking the assignee's permission to join.
      const targetUserId = task.assigneeId === currentUser.id ? selectedUser.id : task.assigneeId;

      const primaryNotification = {
        ...notificationBase,
        type: 'collaboration_request',
        toUserId: targetUserId,
        status: 'pending',
        message: task.assigneeId === currentUser.id 
          ? `${currentUser.fullName} has sent you a collaboration request for "${task.projectDescription}" (${reason}).`
          : `${currentUser.fullName} is requesting to collaborate on your task "${task.projectDescription}" (${reason}).`,
        collaborationReason: reason,
        openFileLink: openFileLink.trim() || undefined
      };
      console.log('Sending primary notification:', primaryNotification);
      try {
        await addDoc(collection(db, 'notifications'), primaryNotification);
      } catch (err: any) {
        console.error('Error sending notification to target user:', err);
        throw new Error(`Target user notification failed: ${err.message || 'Permissions error'}`);
      }

      // Add to pendingCollaboratorIds so the recipient can see the task in their log
      try {
        await updateDoc(doc(db, 'tasks', task.id), {
          pendingCollaboratorIds: arrayUnion(targetUserId)
        });
      } catch (err: any) {
        console.error('Error updating pendingCollaboratorIds:', err);
        // We don't want to fail the whole thing if this fails, 
        // but for Designers it's critical to see the task.
      }

      // 2. Notify TLs/Admins that a request has been sent
      const recipients = new Set<string>();
      if (selectedUser.teamId) {
        const tls = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === selectedUser.teamId);
        tls.forEach(tl => recipients.add(tl.id));
      }
      if (task.teamId) {
        const taskTls = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === task.teamId);
        taskTls.forEach(tl => recipients.add(tl.id));
      }
      const admins = users.filter(u => u.role === UserRole.ADMIN);
      admins.forEach(admin => recipients.add(admin.id));

      recipients.delete(currentUser.id);
      recipients.delete(selectedUser.id);

      for (const recipientId of recipients) {
        try {
          await addDoc(collection(db, 'notifications'), {
            ...notificationBase,
            type: 'collaboration_request',
            toUserId: recipientId,
            status: 'unread',
            message: `${currentUser.fullName} sent a collaboration request to ${selectedUser.fullName} for "${task.projectDescription}".`
          });
        } catch (err: any) {
          console.warn(`Error sending notification to recipient ${recipientId}:`, err.message);
          // Don't fail the whole operation if one auxiliary notification fails
        }
      }
      
      onClose();
    } catch (err: any) {
      console.error('Error sending collaboration request:', err);
      alert(`Permission Error: ${err.message || 'Missing or insufficient permissions.'}\n\nCheck if you have Admin or Team Leader rights.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-300">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
              <UserPlus size={20} />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white leading-tight">Add Collaborator</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Select a designer for collaboration</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors">
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {!selectedUser ? (
            <div className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="text"
                  placeholder="Search by name or email..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border-none rounded-2xl pl-11 pr-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-all dark:text-white"
                />
              </div>

              <div className="max-h-60 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                {availableUsers.length > 0 ? (
                  availableUsers.map(u => (
                    <button
                      key={u.id}
                      onClick={() => setSelectedUser(u)}
                      className="w-full flex items-center justify-between p-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-all group border border-transparent hover:border-slate-200 dark:hover:border-slate-700 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold group-hover:scale-110 transition-transform shrink-0">
                          {u.fullName.charAt(0)}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 transition-colors line-clamp-1">{u.fullName}</p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">{u.email}</p>
                        </div>
                      </div>
                      <span className={cn(
                        "text-[9px] uppercase font-bold tracking-wider px-2 py-1 rounded-full shrink-0",
                        u.role === UserRole.ADMIN ? "bg-purple-100 text-purple-600 dark:bg-purple-900/20" :
                        u.role === UserRole.TEAM_LEADER ? "bg-blue-100 text-blue-600 dark:bg-blue-900/20" :
                        "bg-slate-100 text-slate-600 dark:bg-slate-800"
                      )}>
                        {u.role.replace('_', ' ')}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="text-center py-8 text-slate-400 text-sm italic">No available collaborators found</p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6 animate-in slide-in-from-bottom-4">
              <div className="flex items-center gap-3 p-4 bg-indigo-50 dark:bg-indigo-900/20 rounded-2xl border border-indigo-100 dark:border-indigo-900/30">
                <div className="w-12 h-12 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-lg shadow-lg">
                  {selectedUser.fullName.charAt(0)}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-indigo-900 dark:text-indigo-100">Selected Designer</p>
                  <p className="font-medium text-indigo-700 dark:text-indigo-300">{selectedUser.fullName}</p>
                </div>
                <button 
                  onClick={() => { setSelectedUser(null); setReason(''); }}
                  className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Change
                </button>
              </div>

              <div className="space-y-3">
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
                  Reason for Collaboration <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {REASONS.map((r) => (
                    <button
                      key={r}
                      onClick={() => setReason(r)}
                      className={cn(
                        "text-left px-4 py-3 rounded-xl text-sm font-medium transition-all border",
                        reason === r 
                          ? "bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-500/20 translate-x-2" 
                          : "bg-slate-50 dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                      )}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
                  Open File Link <span className="text-red-500">*</span>
                </label>
                <input
                  type="url"
                  placeholder="Paste your working file link here..."
                  value={openFileLink}
                  onChange={(e) => setOpenFileLink(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-2xl px-4 py-3 text-sm transition-all dark:text-white"
                  required
                />
                <p className="text-[10px] text-slate-400 px-1 italic">This link will be shared with the collaborator upon acceptance.</p>
              </div>
            </div>
          )}
        </div>

        <div className="p-6 bg-slate-50 dark:bg-slate-800/50 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 text-sm font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl transition-colors"
          >
            Cancel
          </button>
          <button
            disabled={!selectedUser || !reason || !openFileLink.trim() || loading}
            onClick={handleAdd}
            className="flex-[2] py-3 bg-indigo-600 text-white text-sm font-bold rounded-2xl hover:bg-indigo-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
            Confirm Collaboration
          </button>
        </div>
      </div>
    </div>
  );
}
