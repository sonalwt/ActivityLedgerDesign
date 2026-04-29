import React, { useState } from 'react';
import { Moon, Sun, User, Shield, Users, ArrowRight, Check, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { UserProfile, UserRole, Team } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc, addDoc, collection, getDocs, query, where } from 'firebase/firestore';

interface SettingsProps {
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  user: UserProfile | null;
  teams: Team[];
  users: UserProfile[];
}

export default function Settings({ theme, setTheme, user, teams, users }: SettingsProps) {
  const [isRequesting, setIsRequesting] = useState(false);
  const [isRequestingRole, setIsRequestingRole] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [requestedRole, setRequestedRole] = useState<UserRole | ''>('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isUpdatingTagMode, setIsUpdatingTagMode] = useState(false);

  const handleTeamChange = async () => {
    if (!user || !selectedTeamId) return;
    
    setIsRequesting(true);
    try {
      const oldTeamId = user.teamId;
      const newTeam = teams.find(t => t.id === selectedTeamId);

      // 1. Update user profile directly
      await updateDoc(doc(db, 'users', user.id), {
        teamId: selectedTeamId,
        pendingTeamId: null // Clear any old pending requests
      });

      // 2. Create notifications for Admin and Team Leaders
      const notificationData = {
        type: 'team_switched',
        fromUserId: user.id,
        fromUserName: user.fullName,
        oldTeamId: oldTeamId || null,
        newTeamId: selectedTeamId,
        status: 'unread',
        createdAt: Date.now()
      };

      // Notify all Admins - Fetching directly because they might not be in the local users list
      const adminQuery = query(collection(db, 'users'), where('role', '==', UserRole.ADMIN));
      const adminSnapshot = await getDocs(adminQuery);
      
      for (const adminDoc of adminSnapshot.docs) {
        await addDoc(collection(db, 'notifications'), {
          ...notificationData,
          toUserId: adminDoc.id
        });
      }

      // Notify New Team Leader
      if (newTeam?.leaderId) {
        await addDoc(collection(db, 'notifications'), {
          ...notificationData,
          toUserId: newTeam.leaderId
        });
      }

      // Notify Old Team Leader if exists
      const oldTeam = teams.find(t => t.id === oldTeamId);
      if (oldTeam?.leaderId && oldTeam.leaderId !== newTeam?.leaderId) {
        await addDoc(collection(db, 'notifications'), {
          ...notificationData,
          toUserId: oldTeam.leaderId
        });
      }

      setSuccessMessage(`Successfully switched to ${newTeam?.name || 'new team'}.`);
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
    } finally {
      setIsRequesting(false);
    }
  };

  const handleRoleRequest = async () => {
    if (!user || !requestedRole) return;
    
    setIsRequestingRole(true);
    try {
      // 1. Update user profile with pending role
      await updateDoc(doc(db, 'users', user.id), {
        pendingRole: requestedRole
      });

      // 2. Create notification for all Admins
      const adminQuery = query(collection(db, 'users'), where('role', '==', UserRole.ADMIN));
      const adminSnapshot = await getDocs(adminQuery);
      
      for (const adminDoc of adminSnapshot.docs) {
        await addDoc(collection(db, 'notifications'), {
          type: 'role_request',
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: adminDoc.id,
          requestedRole: requestedRole,
          status: 'pending',
          createdAt: Date.now(),
          message: `User ${user.fullName} is requesting to change their role to ${requestedRole}.`
        });
      }

      setSuccessMessage(`Role change request to ${requestedRole} sent to Admin.`);
      setTimeout(() => setSuccessMessage(''), 5000);
      setRequestedRole('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    } finally {
      setIsRequestingRole(false);
    }
  };

  const handleToggleTagMode = async () => {
    if (!user) return;
    
    setIsUpdatingTagMode(true);
    try {
      const newTagMode = !user.isTagMode;
      
      // 1. Update user profile
      await updateDoc(doc(db, 'users', user.id), {
        isTagMode: newTagMode
      });

      // 2. If activated, send notifications to all designers, Team Leaders, and Admins
      if (newTagMode) {
        const designers = users.filter(u => u.role === UserRole.DESIGNER && u.id !== user.id);
        const teamLeaders = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === user.teamId && u.id !== user.id);
        
        // Use a Set to ensure unique recipient IDs
        const recipientIds = new Set([...designers.map(d => d.id), ...teamLeaders.map(tl => tl.id)]);
        
        // Notify all Admins - Directly query to ensure universal reach since non-admins have restricted user lists
        const adminQuery = query(collection(db, 'users'), where('role', '==', UserRole.ADMIN));
        const adminSnapshot = await getDocs(adminQuery);
        adminSnapshot.docs.forEach(doc => {
          if (doc.id !== user.id) recipientIds.add(doc.id);
        });
        
        for (const recipientId of recipientIds) {
          await addDoc(collection(db, 'notifications'), {
            type: 'tag_mode_activated',
            fromUserId: user.id,
            fromUserName: user.fullName,
            toUserId: recipientId,
            status: 'unread',
            createdAt: Date.now(),
            message: `${user.fullName} is now on Tag Mode. Click to view their design log and tag along!`
          });
        }
      }

      setSuccessMessage(newTagMode ? 'Tag Mode activated. Other designers have been notified.' : 'Tag Mode deactivated.');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
    } finally {
      setIsUpdatingTagMode(false);
    }
  };

  const currentTeam = teams.find(t => t.id === user?.teamId);
  const pendingTeam = teams.find(t => t.id === user?.pendingTeamId);

  const handleCancelRoleRequest = async () => {
    if (!user) return;
    setIsRequestingRole(true);
    try {
      await updateDoc(doc(db, 'users', user.id), {
        pendingRole: null
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
    } finally {
      setIsRequestingRole(false);
    }
  };

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Settings</h1>
        <p className="text-slate-500 dark:text-slate-400">Manage your application preferences</p>
      </div>

      {user && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-700">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Your Profile</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Information about your account and role.</p>
          </div>
          
          <div className="p-6 space-y-6">
            <div className="flex items-center gap-6">
              <div className="w-20 h-20 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 text-3xl font-bold">
                {user.fullName?.charAt(0) || user.email.charAt(0)}
              </div>
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">{user.fullName || 'No Name Set'}</h3>
                <p className="text-slate-500 dark:text-slate-400">{user.email}</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                    user.role === UserRole.ADMIN ? "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400" :
                    user.role === UserRole.TEAM_LEADER ? "bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400" :
                    "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                  )}>
                    {user.role}
                  </span>
                  {user.teamId && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                      Team: {currentTeam?.name || user.teamId}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {user.role === UserRole.DESIGNER && (
              <div className="pt-6 border-t border-slate-100 dark:border-slate-700 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                      <Shield size={18} className="text-indigo-600" />
                      <h3>Tag Mode</h3>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
                      Switch to Tag Mode before going on leave. Other designers can take over your active tasks.
                    </p>
                  </div>
                  <button
                    onClick={handleToggleTagMode}
                    disabled={isUpdatingTagMode}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 mt-1",
                      user.isTagMode ? "bg-indigo-600" : "bg-slate-200 dark:bg-slate-700"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                        user.isTagMode ? "translate-x-6" : "translate-x-1"
                      )}
                    />
                  </button>
                </div>
              </div>
            )}

            {user.role !== UserRole.ADMIN && (
              <div className="pt-6 border-t border-slate-100 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                  <User size={18} className="text-indigo-600" />
                  <h3>Role Management</h3>
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Request a role change. This will be sent to the Admin for approval.
                </p>
                
                {user.pendingRole ? (
                  <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/30 rounded-xl flex items-center justify-between gap-3">
                    <p className="text-sm text-amber-800 dark:text-amber-400 flex items-center gap-2">
                      <Loader2 size={16} className="animate-spin" />
                      Pending approval to change role to <span className="font-bold">{user.pendingRole}</span>
                    </p>
                    <button
                      onClick={handleCancelRoleRequest}
                      disabled={isRequestingRole}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline disabled:opacity-50"
                    >
                      Cancel Request
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-3">
                    <select
                      value={requestedRole}
                      onChange={(e) => setRequestedRole(e.target.value as UserRole)}
                      className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">Select a role...</option>
                      {(['Designer', 'Team Leader', 'Admin'] as UserRole[])
                        .filter(r => r !== user.role)
                        .map(r => (
                          <option key={r} value={r}>{r}</option>
                        ))
                      }
                    </select>
                    <button
                      onClick={handleRoleRequest}
                      disabled={!requestedRole || isRequestingRole}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-colors flex items-center gap-2"
                    >
                      {isRequestingRole ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                      Request Change
                    </button>
                  </div>
                )}
              </div>
            )}

            {user.role === UserRole.DESIGNER && (
              <div className="pt-6 border-t border-slate-100 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                  <Users size={18} className="text-indigo-600" />
                  <h3>Team Management</h3>
                </div>
                
                {user.pendingTeamId ? (
                  <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/30 rounded-xl">
                    <p className="text-sm text-amber-800 dark:text-amber-400 flex items-center gap-2">
                      <Loader2 size={16} className="animate-spin" />
                      Pending approval to join <span className="font-bold">{pendingTeam?.name || 'Unknown Team'}</span>
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Switch to a different team. A notification will be sent to the Team Leader and Admin.
                    </p>
                    <div className="flex gap-3">
                      <select
                        value={selectedTeamId}
                        onChange={(e) => setSelectedTeamId(e.target.value)}
                        className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">Select a team...</option>
                        {teams.filter(t => t.id !== user.teamId).map(team => (
                          <option key={team.id} value={team.id}>{team.name}</option>
                        ))}
                      </select>
                      <button
                        onClick={handleTeamChange}
                        disabled={!selectedTeamId || isRequesting}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-colors flex items-center gap-2"
                      >
                        {isRequesting ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                        Switch Team
                      </button>
                    </div>
                    {successMessage && (
                      <p className="text-xs text-green-600 dark:text-green-400 font-medium flex items-center gap-1">
                        <Check size={14} /> {successMessage}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-700">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Appearance</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 text-balance">Customize how the application looks on your device.</p>
        </div>
        
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              onClick={() => setTheme('light')}
              className={cn(
                "flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-200",
                theme === 'light' 
                  ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20" 
                  : "border-slate-100 dark:border-slate-700 hover:border-slate-200 dark:hover:border-slate-600"
              )}
            >
              <div className="w-12 h-12 rounded-full bg-white shadow-sm flex items-center justify-center text-amber-500">
                <Sun size={24} />
              </div>
              <div className="text-center">
                <p className="font-semibold text-slate-900 dark:text-white text-sm">Light</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Classic bright look</p>
              </div>
            </button>

            <button
              onClick={() => setTheme('dark')}
              className={cn(
                "flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-200",
                theme === 'dark' 
                  ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20" 
                  : "border-slate-100 dark:border-slate-700 hover:border-slate-200 dark:hover:border-slate-600"
              )}
            >
              <div className="w-12 h-12 rounded-full bg-slate-900 shadow-sm flex items-center justify-center text-indigo-400">
                <Moon size={24} />
              </div>
              <div className="text-center">
                <p className="font-semibold text-slate-900 dark:text-white text-sm">Dark</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Easy on the eyes</p>
              </div>
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-6">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">About Design Log</h2>
        <div className="space-y-4 text-sm text-slate-600 dark:text-slate-400">
          <p>Version 1.2.0</p>
          <p>© 2026 Design Log. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
}
