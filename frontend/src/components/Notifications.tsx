import React from 'react';
import { Notification, Team, UserProfile } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc, deleteDoc, addDoc, collection, arrayUnion, arrayRemove, serverTimestamp, getDoc } from 'firebase/firestore';
import { Check, X, Bell, Clock, User, MessageSquare, CheckCircle2, Shield, ArrowRight, Copy } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '../lib/utils';

interface NotificationsProps {
  notifications: Notification[];
  teams: Team[];
  users: UserProfile[];
  currentUser: UserProfile;
  onNotificationClick: (notification: Notification) => void;
}

export default function Notifications({ notifications, teams, users, currentUser, onNotificationClick }: NotificationsProps) {
  const handleApprove = async (notification: Notification) => {
    try {
      if (notification.type === 'role_request') {
        // Update user's role and clear pending role
        await updateDoc(doc(db, 'users', notification.fromUserId), {
          role: notification.requestedRole,
          pendingRole: null
        });
      } else if (notification.type === 'team_change_request') {
        // Update user's team
        await updateDoc(doc(db, 'users', notification.fromUserId), {
          teamId: notification.newTeamId,
          pendingTeamId: null
        });
      } else if (notification.type === 'collaboration_request' && notification.taskId) {
        // Handle Collaboration Acceptance
        const now = serverTimestamp();
        
        // The collaborator is the one who ISN'T the assignee (usually)
        // actually, we can determine it based on who sent/received
        const taskSnap = await getDoc(doc(db, 'tasks', notification.taskId));
        const taskData = taskSnap.data();
        if (!taskData) throw new Error('Task not found');
        
        const designerId = taskData.assigneeId === currentUser.id 
          ? notification.fromUserId // Assignee is accepting a join request from fromUserId
          : currentUser.id;         // Invited user is accepting an invitation

        const designerName = taskData.assigneeId === currentUser.id
          ? notification.fromUserName // The requester
          : currentUser.fullName;

        const collaboratorData = {
          taskId: notification.taskId,
          designerId: designerId,
          reason: notification.collaborationReason || 'Urgent task',
          creativeType: taskData.creativeType,
          addedBy: notification.fromUserId,
          addedAt: now,
          totalWorkSeconds: 0,
          totalBreakSeconds: 0,
          activeEntryId: null,
          activeEntryStartTime: null
        };

        // Add to sub-collection
        await addDoc(collection(db, 'tasks', notification.taskId, 'collaborators'), collaboratorData);

        // Add summary to main task doc
        const summaryUpdate: any = {
          collaboratorIds: arrayUnion(designerId),
          pendingCollaboratorIds: arrayRemove(designerId)
        };
        
        if (notification.openFileLink) {
          summaryUpdate.openFileLink = notification.openFileLink;
        }
        
        summaryUpdate[`collaborationSummary.${designerId}`] = {
          fullName: designerName,
          reason: notification.collaborationReason || 'Urgent task',
          creativeType: taskData.creativeType,
          totalWorkSeconds: 0,
          totalBreakSeconds: 0
        };

        await updateDoc(doc(db, 'tasks', notification.taskId), summaryUpdate);

        // Notify the requester that it was accepted
        await addDoc(collection(db, 'notifications'), {
          type: 'collaboration_accepted',
          fromUserId: currentUser.id,
          fromUserName: currentUser.fullName,
          toUserId: notification.fromUserId,
          taskId: notification.taskId,
          taskName: notification.taskName,
          openFileLink: notification.openFileLink,
          status: 'unread',
          createdAt: now,
          message: `${currentUser.fullName} has accepted your collaboration request for "${notification.taskName}".`
        });
      }

      // Mark notification as approved
      await updateDoc(doc(db, 'notifications', notification.id), {
        status: 'approved'
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notification.id}`);
    }
  };

  const handleReject = async (notification: Notification) => {
    try {
      if (notification.type === 'team_change_request') {
        // Clear pending team from user
        await updateDoc(doc(db, 'users', notification.fromUserId), {
          pendingTeamId: null
        });
      } else if (notification.type === 'role_request') {
        // Clear pending role from user
        await updateDoc(doc(db, 'users', notification.fromUserId), {
          pendingRole: null
        });
      } else if (notification.type === 'collaboration_request' && notification.taskId) {
        // Remove from pending collaborators
        const designerId = notification.toUserId === currentUser.id 
          ? currentUser.id 
          : notification.fromUserId;

        await updateDoc(doc(db, 'tasks', notification.taskId), {
           pendingCollaboratorIds: arrayRemove(designerId)
        });
      }

      // Mark notification as rejected
      await updateDoc(doc(db, 'notifications', notification.id), {
        status: 'rejected'
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notification.id}`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'notifications', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    }
  };

  const handleMarkAsRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), {
        status: 'read'
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Notifications</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage team change requests and system alerts</p>
        </div>
        <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
          <Bell size={20} />
        </div>
      </div>

      <div className="space-y-4">
        {notifications.length === 0 ? (
          <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
            <Bell size={48} className="mx-auto text-slate-200 dark:text-slate-800 mb-4" />
            <p className="text-slate-500 dark:text-slate-400">No new notifications</p>
          </div>
        ) : (
          notifications.sort((a, b) => b.createdAt - a.createdAt).map((notification) => {
            const fromUser = users.find(u => u.id === notification.fromUserId);
            const oldTeam = teams.find(t => t.id === notification.oldTeamId);
            const newTeam = teams.find(t => t.id === notification.newTeamId);

            return (
              <div 
                key={notification.id} 
                onClick={() => {
                  if (notification.type !== 'team_change_request') {
                    handleMarkAsRead(notification.id);
                    onNotificationClick(notification);
                  }
                }}
                className={cn(
                  "bg-white dark:bg-slate-900 p-5 rounded-2xl border shadow-sm transition-all",
                  (notification.status === 'pending' || notification.status === 'unread') ? "border-indigo-200 dark:border-indigo-900/50 ring-1 ring-indigo-50 dark:ring-indigo-900/20" : "border-slate-200 dark:border-slate-800",
                  notification.type !== 'team_change_request' && "cursor-pointer hover:border-indigo-300 dark:hover:border-indigo-800"
                )}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className={cn(
                      "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
                      (notification.type === 'team_change_request' || notification.type === 'team_switched' || notification.type === 'role_request') ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400" :
                      notification.type === 'feedback_given' ? "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" :
                      notification.type === 'collaboration_request' ? "bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400" :
                      notification.type === 'tag_mode_activated' ? "bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400" :
                      notification.type === 'long_task_duration' ? "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400" :
                      "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400"
                    )}>
                      {(notification.type === 'team_change_request' || notification.type === 'team_switched' || notification.type === 'role_request') ? <User size={20} /> :
                       notification.type === 'feedback_given' ? <MessageSquare size={20} /> :
                       notification.type === 'collaboration_request' ? <User size={20} /> :
                       notification.type === 'tag_mode_activated' ? <Shield size={20} /> :
                       notification.type === 'long_task_duration' ? <Clock size={20} /> :
                       <CheckCircle2 size={20} />}
                    </div>
                    <div className="space-y-1">
                      {notification.type === 'team_change_request' || notification.type === 'team_switched' ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            <span className="font-bold">{notification.fromUserName}</span> {notification.type === 'team_change_request' ? 'requested to change team' : 'switched teams'}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span>{oldTeam?.name || 'No Team'}</span>
                            <ArrowRight size={12} />
                            <span className="font-bold text-indigo-600 dark:text-indigo-400">{newTeam?.name || 'Unknown Team'}</span>
                          </div>
                        </>
                      ) : notification.type === 'role_request' ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            <span className="font-bold">{notification.fromUserName}</span> requested to change role
                          </p>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-bold text-indigo-600 dark:text-indigo-400">Requested Role: {notification.requestedRole}</span>
                          </div>
                        </>
                      ) : (notification.type === 'collaboration_request' || notification.type === 'collaboration_accepted') ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            {notification.type === 'collaboration_request' ? 'Collaboration request from' : 'Collaboration accepted by'} <span className="font-bold">{notification.fromUserName}</span> on <span className="font-bold text-indigo-600 dark:text-indigo-400">{notification.taskName}</span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                            {notification.message}
                          </p>
                          {(notification.type === 'collaboration_accepted' || notification.status === 'approved') && notification.openFileLink && (
                            <div className="mt-3 p-3 bg-indigo-50 dark:bg-indigo-900/20 rounded-xl border border-indigo-100 dark:border-indigo-800 flex items-center justify-between gap-3 px-1">
                              <div className="flex-1 min-w-0">
                                <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-1">Open File Link</p>
                                <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{notification.openFileLink}</p>
                              </div>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(notification.openFileLink || '');
                                  onNotificationClick(notification);
                                  handleDelete(notification.id);
                                }}
                                className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors shrink-0"
                                title="Copy Link"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold whitespace-nowrap">Copy & Close</span>
                                  <Copy size={14} />
                                </div>
                              </button>
                            </div>
                          )}
                        </>
                      ) : notification.type === 'feedback_given' ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            New feedback from <span className="font-bold">{notification.fromUserName}</span> on <span className="font-bold text-indigo-600 dark:text-indigo-400">{notification.taskName}</span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 italic line-clamp-1">
                            "{notification.message}"
                          </p>
                        </>
                      ) : notification.type === 'tag_mode_activated' ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            <span className="font-bold">{notification.fromUserName}</span> is on <span className="font-bold text-indigo-600 dark:text-indigo-400">Tag Mode</span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 italic line-clamp-1">
                            Click to view their design log and tag along!
                          </p>
                        </>
                      ) : notification.type === 'long_task_duration' ? (
                        <>
                          <p className="text-sm text-slate-900 dark:text-white">
                            Long task duration alert for <span className="font-bold">{notification.fromUserName}</span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 italic line-clamp-1">
                            {notification.message}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-slate-900 dark:text-white">
                          <span className="font-bold">{notification.fromUserName}</span> {notification.type === 'feedback_accepted' ? 'accepted' : 'resolved'} feedback on <span className="font-bold text-indigo-600 dark:text-indigo-400">{notification.taskName}</span>
                        </p>
                      )}
                      
                      <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-2">
                        <Clock size={10} />
                        {format(notification.createdAt, 'PPp')}
                        {currentUser.role === 'Admin' && notification.toUserId && (
                           <span className="ml-2 border-l border-slate-200 dark:border-slate-800 pl-2">
                             To: {users.find(u => u.id === notification.toUserId)?.fullName || 'System'}
                           </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {(notification.type === 'team_change_request' || notification.type === 'role_request' || notification.type === 'collaboration_request') ? (
                      notification.status === 'pending' ? (
                        <>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleApprove(notification); }}
                            className="flex items-center gap-2 px-3 py-2 bg-green-100 text-green-600 hover:bg-green-200 rounded-lg transition-colors text-sm font-bold"
                          >
                            <Check size={18} />
                            {notification.type === 'collaboration_request' ? "Accept" : "Approve"}
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleReject(notification); }}
                            className="flex items-center gap-2 px-3 py-2 bg-red-100 text-red-600 hover:bg-red-200 rounded-lg transition-colors text-sm font-bold"
                          >
                            <X size={18} />
                            Reject
                          </button>
                        </>
                      ) : (
                        <div className="flex items-center gap-3">
                          <span className={cn(
                            "px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider",
                            notification.status === 'approved' ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                          )}>
                            {notification.status === 'approved' && notification.type === 'collaboration_request' ? 'Accepted' : notification.status}
                          </span>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleDelete(notification.id); }}
                            className="text-slate-400 hover:text-red-600 transition-colors"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )
                    ) : (
                      <div className="flex items-center gap-3">
                        {notification.status === 'unread' && (
                          <span className="w-2 h-2 bg-indigo-600 rounded-full" />
                        )}
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleDelete(notification.id); }}
                          className="text-slate-400 hover:text-red-600 transition-colors"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

